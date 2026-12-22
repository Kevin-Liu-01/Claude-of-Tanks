// src/world/maps/structureKit.ts — thirty-five additional battlefield
// structures. Fifteen heavyweight landmarks merge into the existing textured
// building buckets; twenty light buildings use one vertex-painted geometry
// per family and have persistent broken-state debris for the destructible
// instance system in props.ts.

import * as THREE from 'three';
import { createOrbitalStructures } from './orbitalStructures.ts';
import { autoCraftPieces, craftAnatomy, piece } from './craftAnatomy.ts'; // props #1: a light build's pieces
import { HUT_DIALECTS, HUT_KITS_PENDING, REGIONAL_HUTS, buildRegionalHut, type HutTools } from './hutKit.ts'; // props #1: the kits' huts
import { SPACE_FOOTPRINT, SPACE_KINDS, buildSpaceKind, type SpaceWorld } from './spaceKit.ts'; // props #12: the stations, member by member
import type { FractureMaterial } from '../destructionKit.ts';
import type { FractureRole } from '../fractureAnatomy.ts';
import { bar, buildFallenMast, buildLatticeMast, corrugatedFace } from './mastKit.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { spentDraws } from './brokenDraws.ts'; // the r2 sweep: a rebuilt craft spends its old build's draws
import { INDUSTRIAL_CLADDING, addConnectedExterior, structureBuildContext } from './exteriorDetailKit.ts';
import { buildMangroveFishShed } from './mangroveFishShed.ts'; // props #25: the Mangrove wharf's fish shed
import type { GeometryBuckets, StructureBuilder, StructureDimensions } from './exteriorDetailKit.ts';
import { ensureWorldNightEmissionMask, markWorldAperture, markWorldBeacon, markWorldWindowPane } from '../worldNightEmissionGeometry.ts';
import {
  certifyGroundedStructureParts,
  certifyStructureAttachments,
} from '../structureConnectivity.ts';
import {
  auditRoofPlanePitch, gableAttic, gableSlabSeat, pitchRoofPlane, pitchSkillionRoof,
} from '../propGeometry.ts';
import { registerBuildScope } from './buildScopes.ts';
import { WORLD_FLAG_LIFT, noteWorldCloth, worldFlagPanels, type WorldFlagId } from '../worldFlags.ts';

type Rng = () => number;
type Palette = readonly [number, number, number];

interface StructureParts extends GeometryBuckets {
  [name: string]: THREE.BufferGeometry[];
  plaster2: THREE.BufferGeometry[];
  plaster3: THREE.BufferGeometry[];
  glass: THREE.BufferGeometry[];
  curtain: THREE.BufferGeometry[];
  straw: THREE.BufferGeometry[];
  baked: THREE.BufferGeometry[];
  steel: THREE.BufferGeometry[];
  structureMetal: THREE.BufferGeometry[];
}

type FacadeFace = 'front' | 'back' | 'right' | 'left';

interface TowerFacadeOptions {
  x?: number;
  z?: number;
  w: number;
  d: number;
  y0: number;
  y1: number;
  step?: number;
  bays?: number;
  sideBays?: number;
  frameBucket?: string;
  alternateLit?: boolean;
}

interface ConnectedCrownOptions {
  x?: number;
  z?: number;
  roofY: number;
  baseW?: number;
  style?: 'needle' | 'forked' | 'broadcast';
  yaw?: number;
}

interface GableLightOptions {
  w: number;
  d: number;
  wallH: number;
  roofH: number;
  pal: Palette;
  porch?: number;
  raised?: number;
  chimney?: boolean;
  windows?: number;
}

interface StructureSpirePart {
  style: 'needle' | 'forked' | 'broadcast';
  role: 'leg' | 'blade' | 'finial' | 'needle';
  centerX: number;
  centerZ: number;
  sideX?: number;
  sideZ?: number;
}

interface RuinedConcreteCrownOptions {
  id: string;
  supportId: string;
  support: THREE.BufferGeometry;
  baseY: number;
  x: number;
  z: number;
  widths: readonly number[];
  depths: readonly number[];
  floorStep: number;
}

interface RuinedConcretePart {
  id: string;
  role: 'transfer-beam' | 'floor' | 'column' | 'steel-brace';
  level: number;
  support: string;
}

type LightStructureBuilder = (rng: Rng) => THREE.BufferGeometry;
type DebrisMaterial = 'wood' | 'canvas' | 'metal';

interface DestructibleBuildingType {
  id: string;
  family: string;
  cls: 'break';
  mat: 'structureCanvas' | 'structureMetal' | 'structureWood';
  surfaceMaterial: 'structureCanvas' | 'structureMetal' | 'structureWood';
  contact: 'ob';
  collider: true;
  hw: number;
  hl: number;
  r: number;
  h: number;
  keep: number;
  crushMin: number;
  build: LightStructureBuilder;
  instanceTintStrength: number;
  broken: LightStructureBuilder;
  /** (E1) its broken builder is its own (lightMeta's brokenBuild): props never replace it with a fracture */
  ownBroken?: true;
}

const _color = new THREE.Color();
const _detailRng = () => 0.5;

function scaleUV<T extends THREE.BufferGeometry>(geo: T, su = 1, sv = 1): T {
  const uv = geo.attributes.uv;
  if (!uv) return geo;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return geo;
}

function box(w: number, h: number, d: number, uv = 0.55): THREE.BoxGeometry {
  return scaleUV(new THREE.BoxGeometry(w, h, d), Math.max(w, d) * uv, h * uv);
}

/**
 * A member (props #1, the huts' r2 round, 2026-10-14; the r2 standard: "chamfered and bevelled members", the light
 * crafts read 63-99 % box-only): a w x h x d box with its long edges chamfered by `chamfer` (at most 30 % of its
 * section) — a post's or a beam's four arrises (an octagonal section), a board's or a sheet's one on its face (a
 * pentagonal section: the eased edge that reads, at 16 triangles not 28). Non-indexed; its UVs run the grain along the
 * length (the timber tile's v) at `uv` repeats a metre.
 */
function mbox(w: number, h: number, d: number, chamfer = 0.02, uv = 0.55, symmetric = false): THREE.BufferGeometry {
  const dims = [w, h, d];
  // (a part under 35 cm every way — a cleat, a bolt head, a block — stays a box: its arrises read at no range and the
  // kind keeps within its 2.5k triangles)
  if (Math.max(w, h, d) < 0.35) return box(w, h, d, uv);
  const L = dims[0] >= dims[1] && dims[0] >= dims[2] ? 0 : dims[1] >= dims[2] ? 1 : 2;
  const cross = [0, 1, 2].filter((k) => k !== L);
  // B the thinner of the section's two sides (a board's face is +B)
  const [A, B] = dims[cross[0]] >= dims[cross[1]] ? [cross[0], cross[1]] : [cross[1], cross[0]];
  const ha = dims[A] / 2, hb = dims[B] / 2, hl = dims[L] / 2;
  // (a sheet laid as a roof plane keeps a symmetric section: its pitch receipt regresses its vertices)
  const thin = dims[B] <= 0.06 && !symmetric;
  // (a batten, a rib or a lath, under 9 cm every way across, stays a box: its area is small and a kind keeps its 2.5k
  // triangles)
  if (dims[A] < 0.09 && !symmetric) return box(w, h, d, uv);
  // (a tent's cloth panel, no more than three times as long as it is wide, is a sheet, not a member: it stays a box, and
  // the tents' collision bands certify on their plain panels; the r2 round rebuilds them as sagging cloth)
  if (!symmetric && craftCapture?.material === 'canvas' && dims[L] < 3 * dims[A]) return box(w, h, d, uv);
  const c = Math.max(0.002, Math.min(chamfer, 0.3 * Math.min(dims[A], dims[B])));
  // the section, counter-clockwise in (A, B); reversed when (A, B, L) is left-handed, so it runs counter-clockwise seen
  // from +L in the world either way (the sides' and caps' windings below assume it)
  let ring: Array<[number, number]> = thin
    ? [[ha, -hb], [ha, hb - c], [ha - c, hb], [-ha, hb], [-ha, -hb]]
    : [[ha, hb - c], [ha - c, hb], [-ha + c, hb], [-ha, hb - c], [-ha, -hb + c], [-ha + c, -hb], [ha - c, -hb], [ha, -hb + c]];
  const handed = (A === 0 && B === 1) || (A === 1 && B === 2) || (A === 2 && B === 0);
  if (!handed) ring = ring.reverse();
  const n = ring.length;
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [];
  const put = (a: number, b: number, t: number, na: number, nb: number, nt: number, u: number, v: number): void => {
    const p = [0, 0, 0], q = [0, 0, 0];
    p[A] = a; p[B] = b; p[L] = t; q[A] = na; q[B] = nb; q[L] = nt;
    pos.push(p[0], p[1], p[2]); nor.push(q[0], q[1], q[2]); uvs.push(u, v);
  };
  let s = 0;
  for (let i = 0; i < n; i++) {
    const [a0, b0] = ring[i], [a1, b1] = ring[(i + 1) % n];
    const ea = a1 - a0, eb = b1 - b0, len = Math.hypot(ea, eb) || 1;
    // the edge's normal in the (A, B) plane, turned away from the axis
    let na = eb / len, nb = -ea / len;
    if (na * (a0 + a1) + nb * (b0 + b1) < 0) { na = -na; nb = -nb; }
    const u0 = s * uv, u1 = (s + len) * uv, v1 = 2 * hl * uv;
    put(a0, b0, -hl, na, nb, 0, u0, 0); put(a1, b1, -hl, na, nb, 0, u1, 0); put(a1, b1, hl, na, nb, 0, u1, v1);
    put(a0, b0, -hl, na, nb, 0, u0, 0); put(a1, b1, hl, na, nb, 0, u1, v1); put(a0, b0, hl, na, nb, 0, u0, v1);
    s += len;
  }
  for (const side of [1, -1]) {
    if (symmetric) {
      // (a sheet's ends fanned from their middles: every corner of the section weighs alike, so a regression over the
      // vertices — the roof receipts' pitch — reads the sheet's own plane)
      for (let k = 0; k < n; k++) {
        const p0 = ring[k], p1 = ring[(k + 1) % n];
        const tri: Array<[number, number]> = side > 0 ? [[0, 0], p0, p1] : [[0, 0], p1, p0];
        for (const [a, b] of tri) put(a, b, side * hl, 0, 0, side, (a + ha) * uv, (b + hb) * uv);
      }
      continue;
    }
    for (let k = 1; k < n - 1; k++) {
      const tri = side > 0 ? [ring[0], ring[k], ring[k + 1]] : [ring[0], ring[k + 1], ring[k]];
      for (const [a, b] of tri) put(a, b, side * hl, 0, 0, side, (a + ha) * uv, (b + hb) * uv);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

/** A chamfered member from a to b (beam()'s mbox): `w` across, `d` deep, its length along a-b. */
function mbeam(a: readonly [number, number, number], b: readonly [number, number, number], w: number, d: number, chamfer = 0.02): THREE.BufferGeometry {
  _beamDir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = _beamDir.length();
  // (its length up its own y before it is turned, as beam's box: a short stub keeps y the length all the same)
  const g = mbox(w, len, d, chamfer);
  _beamQ.setFromUnitVectors(_beamUp, _beamDir.normalize());
  g.applyQuaternion(_beamQ);
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g;
}

/**
 * A roof sheet pitched into its plane (pitchRoofPlane / pitchSkillionRoof): its long edges eased by 6 mm, its end caps
 * fanned from the section's middle (mbox's symmetric section), so the structure receipts' regression of its vertices
 * reads its pitch within 0.004 rad (0.0011 at the worst, the security office's skillion; a 15 mm chamfer fanned from a
 * corner moved a shallow skillion's reading by 0.0067).
 */
function mroof(w: number, h: number, d: number): THREE.BufferGeometry {
  // (the 226 roofs, 2026-10-15) a sheet over 8 m long eases its edges by a thousandth of its length and more: a 6 mm
  // chamfer strip down a 16 m eave is a sliver to the building-integrity gate (a face longer than 0.5 m narrower than a
  // thousandth of its length), so the catalog's long roofs had gone back to plain slabs
  const length = Math.max(w, h, d);
  return mbox(w, h, d, length > 8 ? 0.00106 * length : 0.006, 0.45, true);
}

/**
 * Canvas held taut (props #1, the huts' r2 round, 2026-10-14; the r2 standard read the tents' wall cloth as plain
 * boxes; the desert tent's clothPanel is a roof's sagging sheet, drawn both sides): a panel of cloth `span` metres
 * across (local x), `t` thick (local z), standing from `bottom(s)` to `top(s)` at each of its `k + 1` stations along the
 * span — a wall's bay between two uprights, a gable's triangle under the ridge. Held at its two ends, it bellies
 * `belly` metres out of either face at mid-span, a lens and not a bow, so its hull is its own (the tents' collision
 * bands certify on it as on the plain panel it replaces). Non-indexed, flat-shaded, wound outward.
 */
function canvasPanel(span: number, t: number, belly: number, top: (s: number) => number,
  bottom: (s: number) => number = () => 0, k = 3, uv = 0.5): THREE.BufferGeometry {
  const st: Array<{ s: number; e: number; y0: number; y1: number }> = [];
  for (let i = 0; i <= k; i++) {
    const s = -span / 2 + i * span / k, f = 1 - (2 * s / span) ** 2;
    st.push({ s, e: t / 2 + belly * f, y0: bottom(s), y1: top(s) });
  }
  const mid = st[Math.floor(k / 2)];
  const inside = [0, (mid.y0 + mid.y1) / 2, 0];
  const pos: number[] = [], uvs: number[] = [];
  const tri = (a: number[], b: number[], c: number[], plane: 'xy' | 'xz' | 'zy'): void => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (Math.hypot(nx, ny, nz) < 1e-9) return;
    const cx = (a[0] + b[0] + c[0]) / 3 - inside[0], cy = (a[1] + b[1] + c[1]) / 3 - inside[1], cz = (a[2] + b[2] + c[2]) / 3 - inside[2];
    const order = nx * cx + ny * cy + nz * cz >= 0 ? [a, b, c] : [a, c, b];
    for (const q of order) {
      pos.push(q[0], q[1], q[2]);
      uvs.push((plane === 'zy' ? q[2] : q[0]) * uv, (plane === 'xz' ? q[2] : q[1]) * uv);
    }
  };
  const quad = (a: number[], b: number[], c: number[], d: number[], plane: 'xy' | 'xz' | 'zy'): void => {
    tri(a, b, c, plane); tri(a, c, d, plane);
  };
  for (let i = 0; i < k; i++) {
    const p = st[i], q = st[i + 1];
    for (const z of [1, -1]) {
      quad([p.s, p.y0, z * p.e], [q.s, q.y0, z * q.e], [q.s, q.y1, z * q.e], [p.s, p.y1, z * p.e], 'xy');
    }
    quad([p.s, p.y1, p.e], [q.s, q.y1, q.e], [q.s, q.y1, -q.e], [p.s, p.y1, -p.e], 'xz');
    quad([p.s, p.y0, p.e], [q.s, q.y0, q.e], [q.s, q.y0, -q.e], [p.s, p.y0, -p.e], 'xz');
  }
  for (const end of [st[0], st[k]]) quad([end.s, end.y0, -end.e], [end.s, end.y0, end.e], [end.s, end.y1, end.e], [end.s, end.y1, -end.e], 'zy');
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

/**
 * A canvas wall's bay: `span` along local x, `t` thick along z, `h` up from y = 0, its hem flared out `flare` either side
 * over its foot's `skirt` metres where it is pegged and weighted (the sod cloth). One straight section along the bay, so its
 * collision bands keep it as one part (a bellied bay's facets each counted, and the field hospital's lowest band went
 * past its 64 parts into the raster).
 */
function canvasBay(span: number, h: number, t = 0.04, flare = 0.05, skirt = 0.22): THREE.BufferGeometry {
  const shape = new THREE.Shape([
    new THREE.Vector2(-t / 2 - flare, 0), new THREE.Vector2(t / 2 + flare, 0), new THREE.Vector2(t / 2, skirt),
    new THREE.Vector2(t / 2, h), new THREE.Vector2(-t / 2, h), new THREE.Vector2(-t / 2, skirt),
  ]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false });
  // built across x (its thickness), up y, along z (its span): turned so the span runs along x and the cloth faces z
  g.translate(0, 0, -span / 2).rotateY(Math.PI / 2);
  return scaleUV(g.index ? g.toNonIndexed() : g, 0.5, 0.5);
}

/** A canvas gable (canvasPanel): `w` across under a ridge `rise` high, its foot at y = 0. */
function canvasGable(w: number, rise: number, t = 0.04, belly = 0.03): THREE.BufferGeometry {
  return canvasPanel(w, t, belly, (s) => rise * (1 - Math.abs(2 * s / w)), () => 0, 4);
}

/** A chamfered sheet or deck (mbox at the slab's UV density): a roof sheet's, a floor's eased long edges. */
function mslab(w: number, h: number, d: number): THREE.BufferGeometry {
  return mbox(w, h, d, 0.015, 0.45, true);
}

function detailUv<T extends THREE.BufferGeometry>(geo: T): T {
  geo.userData.detailUv = true;
  return geo;
}

function tagSpirePart<T extends THREE.BufferGeometry>(
  geo: T,
  receipt: StructureSpirePart,
): T {
  geo.userData.structureSpire = receipt;
  return geo;
}

function slab(w: number, h: number, d: number, uv = 0.45): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const attr = geo.attributes.uv;
  const su = [d, d, w, w, w, w], sv = [h, h, d, d, h, h];
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    attr.setXY(i, attr.getX(i) * su[f] * uv, attr.getY(i) * sv[f] * uv);
  }
  return geo;
}

function facadePanel(w: number, h: number, face: FacadeFace = 'front', bucket = 'glass'): THREE.PlaneGeometry {
  // Window bays only need a camera-facing skin: the surrounding mullions and
  // transfer ledges provide the physical reveal. Two-triangle panels preserve
  // the richer facade at one sixth the raster/merge cost of tiny boxes.
  const geo = scaleUV(new THREE.PlaneGeometry(w, h), w * 0.88, h * 0.88);
  markWorldWindowPane(geo, bucket, [0, 0, 1]);
  if (face === 'back') geo.rotateY(Math.PI);
  else if (face === 'right') geo.rotateY(Math.PI / 2);
  else if (face === 'left') geo.rotateY(-Math.PI / 2);
  return geo;
}

function cylinder(rt: number, rb: number, h: number, segments = 10): THREE.CylinderGeometry {
  return scaleUV(new THREE.CylinderGeometry(rt, rb, h, segments, 1), 1.5, 1.2);
}

function gable(w: number, h: number, d: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0);
  shape.lineTo(w / 2, 0);
  shape.lineTo(0, h);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  geo.translate(0, 0, -d / 2);
  return scaleUV(geo, 0.5, 0.5);
}

/** A true one-way sawtooth bay: low at -Z, high at +Z, extruded across X. */
function sawtoothBay(w: number, rise: number, d: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0);
  shape.lineTo(d / 2, 0);
  shape.lineTo(-d / 2, rise);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  geo.translate(0, 0, -w / 2);
  geo.rotateY(Math.PI / 2);
  return scaleUV(geo, 0.5, 0.5);
}

function archShell(w: number, h: number, d: number): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const r = w / 2;
  shape.moveTo(-r, 0);
  for (let i = 0; i <= 10; i++) {
    const a = Math.PI - i * Math.PI / 10;
    shape.lineTo(Math.cos(a) * r, Math.sin(a) * (h - 0.12));
  }
  shape.lineTo(r, 0);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false });
  geo.translate(0, 0, -d / 2);
  return scaleUV(geo, 0.55, 0.55);
}

function paint<T extends THREE.BufferGeometry>(geo: T, hex: number, rng: Rng, jitter = 0.075): T {
  const n = geo.attributes.position.count;
  const colors = new Float32Array(n * 3);
  // THREE.Color.set(hex) already converts authored sRGB hex values into the
  // renderer's linear working space. Converting again crushes midtones and
  // makes these baked structures read almost black under low winter/industrial
  // sun rigs.
  _color.set(hex);
  for (let i = 0; i < n; i++) {
    const v = 1 + (rng() - 0.5) * jitter * 2;
    colors[i * 3] = Math.min(1, _color.r * v);
    colors[i * 3 + 1] = Math.min(1, _color.g * v);
    colors[i * 3 + 2] = Math.min(1, _color.b * v);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

/** A world flag (worldFlags.ts) as one part, both faces, its colours as paint() sets them; `cloth` as drawWorldFlag's. */
function worldFlagGeometry(id: WorldFlagId, cloth: (u: number, v: number, lift: number) => [number, number, number], aspect: number, site: string): THREE.BufferGeometry {
  noteWorldCloth(id, site);
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [], col: number[] = [];
  const n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (const p of worldFlagPanels(id, { aspect })) {
    _color.set(p.hex);
    for (const side of [1, -1]) {
      const pts = p.poly.map(([u, v]) => cloth(u, v, side * p.layer * WORLD_FLAG_LIFT)), uv = side > 0 ? p.poly : [...p.poly].reverse();
      if (side < 0) pts.reverse();
      a.set(...pts[0]); b.set(...pts[1]); c.set(...pts[2]);
      n.subVectors(b, a).cross(c.sub(a)).normalize();
      for (let k = 1; k + 1 < pts.length; k++) for (const i of [0, k, k + 1]) {
        pos.push(...pts[i]); nor.push(n.x, n.y, n.z); uvs.push(uv[i][0], uv[i][1]); col.push(_color.r, _color.g, _color.b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((geo) => (geo.index ? geo.toNonIndexed() : geo));
  const geometry = mergeGeometries(flat, false);
  if (!geometry) throw new Error('structure geometry merge produced no result');
  // (physics, 2026-10-16) a part its kit marks as dressing (userData.noCollision: a solar panel's rims and mullions, a
  // cable) is drawn and no collision part: its vertices flagged on the merge (structureCollision.ts withoutDressing), as
  // the map vehicles' trim is
  // the parts it marks userData.collisionHull (a rover's wheel, a tapered post) each stand as their hull: their vertex
  // ranges kept on the merge (collisionHullRanges)
  if (parts.some((geo) => geo.userData?.noCollision || geo.userData?.collisionHull)) {
    const flags = new Uint8Array(geometry.getAttribute('position').count), ranges: number[] = [];
    let at = 0;
    flat.forEach((geo, i) => {
      const n = geo.getAttribute('position').count;
      if (parts[i].userData?.noCollision) flags.fill(1, at, at + n);
      else if (parts[i].userData?.collisionHull) ranges.push(at, at + n);
      at += n;
    });
    if (flags.includes(1)) geometry.userData.noCollisionVertices = flags;
    if (ranges.length) geometry.userData.collisionHullRanges = Uint32Array.from(ranges);
  }
  return geometry;
}

/**
 * Prove a lightweight building is one supported assembly before its authored
 * parts are flattened into a single instanced geometry. After merge there is
 * no reliable way to distinguish an intentional window surround from a
 * floating porch, ladder, service box or roof sheet, so the receipt belongs
 * at this boundary rather than in the renderer or destruction path.
 */
/**
 * (props #1, the huts' r2 round) While a light kind builds (lightMeta's build), its merge reads the parts into pieces and
 * leaves their anatomy on the build (userData.fracture, craftAnatomy.ts), so the kind breaks into its settled wreck
 * (props.ts, lightWreck.ts) and the live break can take it apart. Null outside a light kind's build.
 */
let craftCapture: { bucket: string; material: FractureMaterial } | null = null;
registerBuildScope('structureKit.craftCapture', () => craftCapture !== null); // (2026-11-02 audit R1: buildScopes.ts)
function withCraftCapture<T>(capture: { bucket: string; material: FractureMaterial }, build: () => T): T {
  const prior = craftCapture;
  craftCapture = capture;
  try { return withPartTagScope(build); } finally { craftCapture = prior; }
}

function mergeConnectedStructure(id: string, given: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // (the 225 determinism fix: a build's part tag ends with it — the field hospital's leaked into every build after it in
  // the process, so a world's light kinds read their pieces by the maps built before it)
  partTag = null;
  const capture = craftCapture;
  const parts = capture ? autoCraftPieces(given, capture.material) : given;
  const connectivity = certifyGroundedStructureParts(id, parts);
  const roofPlanePitches = [];
  for (const part of parts) {
    if (part.userData.roofPlanePitch) roofPlanePitches.push(auditRoofPlanePitch(part));
  }
  const geometry = merge(parts.map(ensureWorldNightEmissionMask));
  geometry.userData.structureConnectivity = connectivity;
  geometry.userData.roofPlanePitches = roofPlanePitches;
  geometry.userData.skillionRoofPitches = roofPlanePitches
    .filter((pitch) => pitch.kind === 'skillion')
    .map(({ kind: _kind, ...pitch }) => pitch);
  if (capture) geometry.userData.fracture = craftAnatomy(id, parts, capture.bucket);
  return geometry;
}

function push(parts: StructureParts, bucket: string, geo: THREE.BufferGeometry): void {
  (parts[bucket] || parts.dark).push(geo);
}

function finish(buckets: GeometryBuckets, parts: StructureParts): void {
  for (const [bucket, geos] of Object.entries(parts)) {
    const target = buckets[bucket];
    if (!target) continue;
    for (const geo of geos) target.push(geo);
  }
}

function parts(): StructureParts {
  return {
    plaster: [], plaster2: [], plaster3: [], stone: [], roof: [], wood: [],
    dark: [], glass: [], curtain: [], straw: [], baked: [], steel: [], structureMetal: [],
  };
}

/**
 * Round 75 follow-up 3: on a map that authors industrialCladding 'steel' (StructureBuildContext.cladding), an
 * industrial hall's walls are the light kit's corrugated sheet (structureMetal) under a vertex livery — frosted pale
 * grey with oxide trims on a snow map, weathered grey-green with dark trims elsewhere (INDUSTRIAL_CLADDING) — the
 * way the rail kit's warehouse is clad. The moved walls keep their four seeded UV draws (consume) and every new part
 * takes none, so the plan's later placements keep their seats; the livery paints from a stream forked off the map
 * seed and the hall's place in the bucket. Returns false (walls pushed to wallBucket) on a brick map.
 */
function cladIndustrialWalls(
  buckets: GeometryBuckets, out: StructureParts, walls: THREE.BufferGeometry[], wallBucket: string,
  w: number, d: number, wallH: number,
): boolean {
  const context = structureBuildContext(buckets);
  if (context?.cladding !== 'steel' || !buckets.structureMetal) {
    for (const wall of walls) out[wallBucket].push(wall);
    return false;
  }
  const snow = context.snowCap;
  const local = forkedRng(((context.seed % 1009) / 1009 + buckets.structureMetal.length * 0.0137 + w * 0.011) % 1);
  for (const wall of walls) {
    paint(wall, snow ? INDUSTRIAL_CLADDING.sheetSnow : INDUSTRIAL_CLADDING.sheet, local, 0.03);
    wall.userData.uvJitter = 'consume';
    out.structureMetal.push(wall);
  }
  // corner trims and a girt line read the sheet hall as a framed building
  const trim = (geo: THREE.BufferGeometry): void => {
    geo.userData.uvJitter = 'none';
    if (snow) out.baked.push(paint(geo, INDUSTRIAL_CLADDING.trimSnow, local, 0.04));
    else out.dark.push(geo);
  };
  for (const [cx, cz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    trim(box(0.12, wallH - 0.1, 0.12, 1.0).translate(cx * (w / 2 - 0.01), wallH / 2, cz * (d / 2 - 0.01)));
  }
  for (const side of [-1, 1]) trim(box(0.06, 0.08, d - 0.2, 1.0).translate(side * (w / 2 + 0.02), wallH * 0.52, 0));
  return true;
}

function tagRuinedConcretePart<T extends THREE.BufferGeometry>(
  geometry: T,
  receipt: RuinedConcretePart,
): T {
  geometry.userData.ruinedConcretePart = receipt;
  return geometry;
}

function diagonalBrace(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  z: number,
  thickness = 0.13,
): THREE.BoxGeometry {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const length = Math.hypot(dx, dy);
  const brace = box(thickness, length, thickness, 1.2);
  brace.rotateZ(-Math.atan2(dx, dy));
  brace.translate((x0 + x1) / 2, (y0 + y1) / 2, z);
  return brace;
}

/**
 * Build an exposed bomb-damaged concrete frame with a visible load path.
 *
 * The previous tower crown used broad slabs connected to the surviving core
 * only by one near-black bar. Its AABBs passed the general connectivity gate,
 * but that bar vanished against the facade and the random full-height posts
 * read as unrelated sticks. Keep the torn silhouette while making every floor
 * visibly land on concrete transfer beams and aligned storey-height columns.
 */
function addRuinedConcreteCrown(
  out: StructureParts,
  {
    id, supportId, support, baseY, x, z, widths, depths, floorStep,
  }: RuinedConcreteCrownOptions,
): void {
  if (widths.length !== depths.length || widths.length < 2) {
    throw new TypeError(`${id}: invalid ruined concrete floor schedule`);
  }
  support.computeBoundingBox();
  if (!support.boundingBox) throw new Error(`${id}: support bounds unavailable`);
  const supportBounds = support.boundingBox;
  const floorYs = widths.map((_, level) => baseY + floorStep * (level + 1));
  const attachments: Array<{ id: string; geometry: THREE.BufferGeometry; support: string }> = [];

  const add = (
    bucket: string,
    partId: string,
    role: RuinedConcretePart['role'],
    level: number,
    geometry: THREE.BufferGeometry,
    supportPart: string,
  ): THREE.BufferGeometry => {
    tagRuinedConcretePart(geometry, {
      id: partId, role, level, support: supportPart,
    });
    push(out, bucket, geometry);
    attachments.push({ id: partId, geometry, support: supportPart });
    return geometry;
  };

  for (let level = 0; level < floorYs.length; level++) {
    const floorY = floorYs[level];
    const width = widths[level];
    const depth = depths[level];
    const minX = x - width / 2;
    const coreWidth = width * 0.70;
    const wingWidth = width - coreWidth;
    const coreX = minX + coreWidth / 2;
    const wingX = minX + coreWidth + wingWidth / 2;
    const wingDepth = depth * (level % 2 === 0 ? 0.62 : 0.72);
    const wingZ = z + (level % 2 === 0 ? -1 : 1) * (depth - wingDepth) / 2;
    const beamCenterX = (supportBounds.max.x + minX) / 2;
    const beamWidth = minX - supportBounds.max.x + 0.72;
    const beamZs = [z - depth * 0.24, z + depth * 0.24];

    for (let beam = 0; beam < beamZs.length; beam++) {
      add('stone', `${id}-transfer-${level}-${beam}`, 'transfer-beam', level,
        box(beamWidth, 0.52, 0.58, 0.8)
          .translate(beamCenterX, floorY - 0.34, beamZs[beam]),
        supportId);
    }
    add('stone', `${id}-floor-core-${level}`, 'floor', level,
      slab(coreWidth, 0.36, depth)
        .translate(coreX, floorY, z),
      `${id}-transfer-${level}-0`);
    add('stone', `${id}-floor-wing-${level}`, 'floor', level,
      slab(wingWidth, 0.32, wingDepth)
        .translate(wingX, floorY - 0.02, wingZ),
      `${id}-floor-core-${level}`);
  }

  // Three aligned bays carry the lower storeys. The outer rear bay is lost at
  // the top, leaving a believable cantilevered break rather than random posts.
  for (let level = 0; level < floorYs.length; level++) {
    const lowerY = level === 0 ? baseY : floorYs[level - 1] + 0.16;
    const upperY = floorYs[level] - 0.16;
    const height = upperY - lowerY;
    const columnX = [x - 2.0, x + 1.0];
    const columnZ = [z - 1.25, z + 1.25];
    const columns = level === floorYs.length - 1
      ? [[columnX[0], columnZ[0]], [columnX[0], columnZ[1]], [columnX[1], columnZ[0]]]
      : [[columnX[0], columnZ[0]], [columnX[0], columnZ[1]],
        [columnX[1], columnZ[0]], [columnX[1], columnZ[1]]];
    for (let column = 0; column < columns.length; column++) {
      const [columnPosX, columnPosZ] = columns[column];
      add('stone', `${id}-column-${level}-${column}`, 'column', level,
        box(0.58, height, 0.58, 0.9)
          .translate(columnPosX, lowerY + height / 2, columnPosZ),
        `${id}-floor-core-${Math.max(0, level - 1)}`);
    }

    if (level === 0) continue;
    const scaffoldZ = columnZ[1] + 0.28;
    const leftX = columnX[0] - 0.05;
    const rightX = columnX[1] + 0.05;
    add('dark', `${id}-brace-${level}`, 'steel-brace', level,
      diagonalBrace(leftX, lowerY + 0.12, rightX, upperY - 0.12, scaffoldZ),
      `${id}-column-${level}-1`);
    add('dark', `${id}-rail-${level}`, 'steel-brace', level,
      box(rightX - leftX, 0.13, 0.13, 1.2)
        .translate((leftX + rightX) / 2, lowerY + height * 0.52, scaffoldZ),
      `${id}-brace-${level}`);
  }

  const receipt = certifyStructureAttachments(id, {
    id: supportId,
    geometry: support,
  }, attachments, 0.04);
  support.userData.ruinedConcreteCrown = receipt;
}

function addGableRoof(
  out: StructureParts,
  w: number,
  d: number,
  wallH: number,
  roofH: number,
  over = 0.4,
): void {
  // (the buildings stream, 2026-10-13, the building integrity check: the slabs ran shallower than the gables and stood
  // 15-25 cm over the wall tops along both eaves, a dark slot into the roof space) each slab's underside on the gable's
  // own slope, the roof space closed under them
  const seat = gableSlabSeat(w / 2, roofH, over, 0.13, 0.14, 0.08);
  out.wood.push(gableAttic(w, roofH, d).translate(0, wallH, 0));
  for (const side of [-1, 1]) {
    const roof = slab(seat.length, 0.13, d + over * 2);
    pitchRoofPlane(roof, 'x', -side as -1 | 1, seat.pitch, 'gable');
    roof.translate(-side * seat.out, wallH + seat.up, 0);
    out.roof.push(roof);
  }
  out.roof.push(slab(0.34, 0.14, d + over * 2).translate(0, wallH + roofH + 0.04, 0));
}

/**
 * (the garage critic, 2026-10-15) Parts a builder adds inside `body` are dressing new to the building: no uv jitter (the
 * placement stream's draws stay the building's) and no collision part (its footprint, its decks and every placement
 * that reads them stay what they were).
 */
function freshParts(out: StructureParts, body: () => void): void {
  const before = new Map(Object.entries(out).map(([k, v]) => [k, v.length]));
  body();
  for (const [k, list] of Object.entries(out)) {
    for (let i = before.get(k) ?? 0; i < list.length; i++) { list[i].userData.uvJitter = 'none'; list[i].userData.noCollision = true; }
  }
}

function addWindow(
  out: StructureParts,
  x: number,
  y: number,
  z: number,
  face: 'x' | 'z' = 'z',
  wide = 0.9,
  tall = 1.15,
  frameBucket: 'stone' | 'wood' = 'stone',
): void {
  const pane = face === 'z' ? box(wide, tall, 0.06) : box(0.06, tall, wide);
  const sill = face === 'z' ? box(wide + 0.18, 0.10, 0.16) : box(0.16, 0.10, wide + 0.18);
  const lit = Math.abs(Math.round(x * 17 + y * 11 + z * 7)) % 5 === 0;
  const bucket = lit ? 'curtain' : 'glass';
  markWorldWindowPane(pane, bucket, face === 'z' ? [0, 0, Math.sign(z)] : [Math.sign(x), 0, 0]);
  out[bucket].push(pane.translate(x, y, z));
  out[frameBucket].push(sill.translate(x, y - tall / 2 - 0.08, z));
  // Full recessed surround: the former pane+sill treatment read as a flat
  // dark sticker at street distance. Jambs, lintel and divided glazing reuse
  // the already-required stone bucket, so every facade gains real silhouette
  // depth without activating another material or texture family.
  const jambH = tall + 0.22;
  if (face === 'z') {
    out[frameBucket].push(detailUv(box(0.11, jambH, 0.13).translate(x - wide / 2 - 0.07, y, z + 0.01)));
    out[frameBucket].push(detailUv(box(0.11, jambH, 0.13).translate(x + wide / 2 + 0.07, y, z + 0.01)));
    out[frameBucket].push(detailUv(box(wide + 0.32, 0.12, 0.15).translate(x, y + tall / 2 + 0.08, z + 0.01)));
    out[frameBucket].push(detailUv(box(0.055, tall - 0.08, 0.09).translate(x, y, z + 0.055)));
    out[frameBucket].push(detailUv(box(wide - 0.06, 0.055, 0.09).translate(x, y, z + 0.055)));
  } else {
    out[frameBucket].push(detailUv(box(0.13, jambH, 0.11).translate(x + 0.01, y, z - wide / 2 - 0.07)));
    out[frameBucket].push(detailUv(box(0.13, jambH, 0.11).translate(x + 0.01, y, z + wide / 2 + 0.07)));
    out[frameBucket].push(detailUv(box(0.15, 0.12, wide + 0.32).translate(x + 0.01, y + tall / 2 + 0.08, z)));
    out[frameBucket].push(detailUv(box(0.09, tall - 0.08, 0.055).translate(x + 0.055, y, z)));
    out[frameBucket].push(detailUv(box(0.09, 0.055, wide - 0.06).translate(x + 0.055, y, z)));
  }
}

// -------------------------------------------------------------------------
// Heavy structures — merged into the established building material buckets.
// -------------------------------------------------------------------------

export function makeTavern(_rng: Rng, buckets: GeometryBuckets, wallBucket = 'plaster'): StructureDimensions {
  const out = parts(), w = 9.2, d = 12.4, wallH = 4.7, roofH = 2.7;
  out.stone.push(box(w + 0.5, 1.0, d + 0.5).translate(0, 0.05, 0));
  out[wallBucket].push(box(w, wallH, d).translate(0, wallH / 2, 0));
  out[wallBucket].push(gable(w, roofH, 0.3).translate(0, wallH, d / 2 - 0.15));
  out[wallBucket].push(gable(w, roofH, 0.3).translate(0, wallH, -d / 2 + 0.15));
  addGableRoof(out, w, d, wallH, roofH, 0.55);
  // Deep street balcony, carved braces, hanging inn sign and rear chimney.
  out.wood.push(box(w * 0.78, 0.20, 1.55).translate(0, 3.05, d / 2 + 0.7));
  for (let x = -3; x <= 3; x += 1.5) {
    out.wood.push(box(0.10, 1.05, 0.10).translate(x, 3.6, d / 2 + 1.25));
    // Posts reach the balcony bearer instead of stopping 30 cm below it.
    out.wood.push(box(0.10, 3.05, 0.10).translate(x, 1.525, d / 2 + 1.25));
  }
  out.roof.push(pitchSkillionRoof(mroof(w * 0.88, 0.11, 2.1), 'z', 1, 0.15)
    .translate(0, 5.05, d / 2 + 0.72));
  out.dark.push(box(1.6, 0.95, 0.10).translate(-w / 2 - 0.08, 3.1, d * 0.2));
  out.stone.push(box(0.72, 2.5, 0.72).translate(2.6, wallH + roofH - 0.3, -2.7));
  for (const x of [-2.5, 0, 2.5]) addWindow(out, x, 2.0, d / 2 + 0.04);
  addConnectedExterior(out, { id: 'tavern', w, d, wallH, profile: 'rural', variant: 1 });
  finish(buckets, out);
  return { w: w + 0.5, d: d + 2.5, h: wallH + roofH + 1.0 };
}

export function makeSchoolhouse(_rng: Rng, buckets: GeometryBuckets, wallBucket = 'plaster2'): StructureDimensions {
  const out = parts(), w = 8.6, d = 13.6, wallH = 4.3, roofH = 3.0;
  out.stone.push(box(w + 0.45, 1.1, d + 0.45).translate(0, 0, 0));
  out[wallBucket].push(box(w, wallH, d).translate(0, wallH / 2, 0));
  out[wallBucket].push(gable(w, roofH, 0.3).translate(0, wallH, d / 2 - 0.15));
  out[wallBucket].push(gable(w, roofH, 0.3).translate(0, wallH, -d / 2 + 0.15));
  addGableRoof(out, w, d, wallH, roofH, 0.45);
  // Bell cupola and twin entrance porch make it unmistakable at range.
  // (the buildings stream, 2026-10-13) the cupola's walls run down to both slopes (they stood 0.5 m over them)
  const cupBase = roofH - 1.3 * roofH / (w / 2) - 0.05, cupTop = roofH + 1.4;
  out.wood.push(box(2.6, cupTop - cupBase, 2.6).translate(0, wallH + (cupBase + cupTop) / 2, 1.0));
  for (const side of [-1, 1]) out.dark.push(box(0.62, 0.85, 0.08).translate(side * 0.65, wallH + roofH + 0.6, 2.34));
  const cap = new THREE.ConeGeometry(2.0, 2.4, 4, 1);
  cap.rotateY(Math.PI / 4); cap.translate(0, wallH + roofH + 2.6, 1.0); out.roof.push(cap);
  out.wood.push(box(3.5, 0.18, 2.0).translate(0, 0.18, d / 2 + 1.0));
  for (const x of [-1.35, 1.35]) out.wood.push(box(0.13, 2.7, 0.13).translate(x, 1.5, d / 2 + 1.65));
  out.roof.push(pitchSkillionRoof(mroof(4.1, 0.12, 2.4), 'z', 1, 0.14)
    .translate(0, 3.0, d / 2 + 0.95));
  for (const z of [-4.4, -1.5, 1.4]) for (const side of [-1, 1]) addWindow(out, side * (w / 2 + 0.04), 2.35, z, 'x', 1.25, 1.55);
  addConnectedExterior(out, { id: 'schoolhouse', w, d, wallH, profile: 'civic', variant: 2 });
  finish(buckets, out);
  return { w: w + 0.5, d: d + 2.5, h: wallH + roofH + 4.0 };
}

export function makeFireStation(_rng: Rng, buckets: GeometryBuckets, wallBucket = 'stone'): StructureDimensions {
  const out = parts(), w = 11.4, d = 15.0, wallH = 5.4;
  cladIndustrialWalls(buckets, out, [box(w, wallH, d).translate(0, wallH / 2, 0)], wallBucket, w, d, wallH);
  out.roof.push(slab(w + 0.5, 0.28, d + 0.5).translate(0, wallH + 0.12, 0));
  // Twin deep appliance doors with lintels and a square hose-drying tower.
  for (const x of [-3.0, 1.1]) {
    out.dark.push(box(3.35, 3.7, 0.12).translate(x, 1.85, d / 2 + 0.08));
    for (let y = 0.5; y < 3.6; y += 0.62) out.wood.push(box(3.15, 0.06, 0.08).translate(x, y, d / 2 + 0.16));
  }
  const tx = 4.0, towerH = 11.8;
  out.stone.push(box(3.0, towerH, 3.0).translate(tx, towerH / 2, -3.7));
  for (const face of [-1, 1]) out.dark.push(box(1.65, 2.1, 0.08).translate(tx, towerH - 2.1, -3.7 + face * 1.52));
  // (the garage critic, 2026-10-15, Steinburg: "an untextured grey box tower") the hose tower's drying loft opened on all
  // four faces in louvred openings — a frame, the dark of the loft (the two openings it had keep their panels: their
  // draws), the louvre boards — under a cornice; a slit window lights the stair above the station's roof; the station's
  // flanks and back lit by windows
  freshParts(out, () => {
    for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
      const cx = tx + nx * 1.52, cz = -3.7 + nz * 1.52, alongX = nz !== 0, y = towerH - 2.1;
      const frameBox = (fw: number, fh: number, oy: number, ox: number): THREE.BufferGeometry =>
        (alongX ? box(fw, fh, 0.14) : box(0.14, fh, fw)).translate(cx + (alongX ? ox : 0), y + oy, cz + (alongX ? 0 : ox));
      out.stone.push(frameBox(1.95, 0.16, 1.13, 0), frameBox(1.95, 0.16, -1.13, 0), frameBox(0.16, 2.1, 0, -0.9), frameBox(0.16, 2.1, 0, 0.9));
      if (!alongX) out.dark.push(box(0.06, 2.1, 1.65).translate(cx - nx * 0.06, y, cz));
      for (let k = 0; k < 6; k++) {
        const louvre = alongX ? box(1.62, 0.05, 0.22) : box(0.22, 0.05, 1.62);
        if (alongX) louvre.rotateX(nz * 0.6); else louvre.rotateZ(-nx * 0.6);
        out.wood.push(louvre.translate(cx - nx * 0.02, y - 0.85 + k * 0.33, cz - nz * 0.02));
      }
      for (const sy of [7.0]) { // (the storeys below stand inside the station: the stair's light above its roof)
        out.dark.push((alongX ? box(0.32, 1.0, 0.06) : box(0.06, 1.0, 0.32)).translate(cx + nx * 0.01, sy, cz + nz * 0.01));
      }
    }
    out.stone.push(detailUv(box(3.4, 0.24, 3.4).translate(tx, towerH - 0.2, -3.7)));
    for (const sx of [-1, 1]) for (const z of [-5.0, -1.8, 1.6, 4.6]) {
      if (sx > 0 && z < -2) continue; // (the tower stands at that corner)
      addWindow(out, sx * (w / 2 + 0.04), 3.0, z, 'x', 1.0, 1.4);
    }
    for (const x of [-3.6, -0.6]) addWindow(out, x, 3.0, -d / 2 - 0.04, 'z', 1.0, 1.4);
  });
  const towerCap = new THREE.ConeGeometry(2.25, 2.2, 4, 1);
  towerCap.rotateY(Math.PI / 4); towerCap.translate(tx, towerH + 1.1, -3.7); out.roof.push(towerCap);
  out.plaster3.push(box(4.8, 0.85, 0.12).translate(-1.0, 4.7, d / 2 + 0.1));
  addConnectedExterior(out, { id: 'firestation', w, d, wallH, profile: 'industrial', variant: 0 });
  finish(buckets, out);
  return { w: w + 0.4, d: d + 0.4, h: towerH + 2.3 };
}

export function makeFishery(_rng: Rng, buckets: GeometryBuckets): StructureDimensions {
  // (props census #25) Mangrove's wharf fishery is a Cà Mau fish shed of its own (mangroveFishShed.ts: the same stream
  // draws, reach and wharf members)
  if (structureBuildContext(buckets)?.mapId === 'mangrove') return buildMangroveFishShed(buckets);
  const out = parts(), w = 10.2, d = 15.5, wallH = 4.4, roofH = 1.8;
  out.wood.push(box(w, wallH, d).translate(0, wallH / 2 + 0.35, 0));
  out.wood.push(gable(w, roofH, 0.3).translate(0, wallH + 0.35, d / 2 - 0.15));
  out.wood.push(gable(w, roofH, 0.3).translate(0, wallH + 0.35, -d / 2 + 0.15));
  addGableRoof(out, w, d, wallH + 0.35, roofH, 0.7);
  // Wet working dock, hoist boom, ice-house annex and net loft openings.
  out.wood.push(box(w + 6.2, 0.3, 4.0).translate(0, 0.3, d / 2 + 2.0));
  for (const x of [-7.1, -4.8, 4.8, 7.1]) out.wood.push(box(0.25, 2.2, 0.25).translate(x, -0.6, d / 2 + 2.0));
  out.dark.push(box(0.22, 6.2, 0.22).rotateZ(-0.38).translate(5.6, 3.35, d / 2 + 1.0));
  out.dark.push(box(0.06, 3.0, 0.06).translate(6.75, 1.5, d / 2 + 1.0));
  out.stone.push(box(4.2, 3.4, 5.0).translate(-w / 2 - 1.5, 1.7, -2.4));
  out.roof.push(pitchRoofPlane(mroof(4.6, 0.16, 5.4), 'x', -1, 0.12, 'skillion')
    .translate(-w / 2 - 1.5, 3.75, -2.4));
  for (const x of [-2.8, 0, 2.8]) addWindow(out, x, 2.4, d / 2 + 0.04, 'z', 1.1, 1.1);
  // (the garage critic, 2026-10-15, Saltmere: "a plain box: no eaves, gutters, doors or windows legible") the shed's long
  // sides lit and opened — a row of windows down each, the sliding door to the quay on its rail — its eaves boarded with
  // a fascia under a gutter, downpipes at the corners, the ridge capped
  freshParts(out, () => {
    for (const sx of [-1, 1]) for (const z of [-5.2, -1.7, 1.8, 5.3]) {
      if (sx > 0 && Math.abs(z - 1.8) < 0.1) continue;
      addWindow(out, sx * (w / 2 + 0.04), 2.6, z, 'x', 1.0, 1.0, 'wood');
    }
    out.dark.push(box(0.1, 3.0, 3.0).translate(w / 2 + 0.03, 0.35 + 1.5, 1.8));
    out.wood.push(box(0.08, 2.9, 1.6).translate(w / 2 + 0.12, 0.35 + 1.5, 2.6));
    out.dark.push(box(0.1, 0.1, 6.6).translate(w / 2 + 0.04, 0.35 + 3.08, 1.8)); // (the door's rail on the wall)
    const eaveY = wallH + 0.35 - 0.06, eaveX = w / 2 + 0.55;
    for (const sx of [-1, 1]) {
      out.wood.push(box(0.05, 0.24, d + 1.4).translate(sx * eaveX, eaveY - 0.02, 0));
      out.dark.push(box(0.16, 0.12, d + 1.4).translate(sx * (eaveX + 0.08), eaveY - 0.16, 0));
      for (const sz of [-1, 1]) out.dark.push(box(0.09, eaveY - 0.15, 0.09).translate(sx * (eaveX + 0.08), (eaveY - 0.15) / 2, sz * (d / 2 + 0.55)));
    }
    out.roof.push(box(0.44, 0.12, d + 1.44).translate(0, wallH + 0.35 + roofH + 0.1, 0));
  });
  addConnectedExterior(out, { id: 'fishery', w, d, wallH: wallH + 0.35, profile: 'timber', variant: 1 });
  finish(buckets, out);
  return { w: w + 8.0, d: d + 4.5, h: wallH + roofH + 1.0 };
}

function bathhouseRoofPanel(
  width: number, depth: number, heightAt: (x: number) => number,
): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(width, 0.14, depth, 2, 1, 1);
  const position = geometry.attributes.position, normal = geometry.attributes.normal, uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), z = position.getZ(i), y = position.getY(i) + heightAt(x);
    position.setY(i, y);
    // Project actual deformed faces at the existing tiled-roof density.
    if (Math.abs(normal.getY(i)) > 0.5) uv.setXY(i, x * 0.45, z * 0.45);
    else if (Math.abs(normal.getX(i)) > 0.5) uv.setXY(i, z * 0.45, y * 0.45);
    else uv.setXY(i, x * 0.45, y * 0.45);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function bathhouseTimberGable(w: number, span: number, wallH: number, z: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0);
  shape.lineTo(-span / 2, 0.855);
  shape.lineTo(0, 1.625);
  shape.lineTo(span / 2, 0.855);
  shape.lineTo(w / 2, 0);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: false });
  geometry.translate(0, wallH, z - 0.07);
  geometry.name = 'orchard-bathhouse-timber-gable';
  return scaleUV(geometry, 0.5, 0.5);
}

function addTimberBathhouseRoof(out: StructureParts, w: number, d: number, wallH: number): void {
  const span = w / 2 + 0.1;
  const ridge = slab(0.28, 0.16, d + 0.2).translate(0, wallH + 1.705, 0);
  ridge.name = 'orchard-bathhouse-ridge';
  out.roof.push(ridge);
  for (const side of [1, -1]) {
    const roof = bathhouseRoofPanel(span, d + 0.2, x => {
      const t = (x + span / 2) / span;
      return wallH + 0.025 + 1.6 * (1 - t) + 0.12 * t * (1 - t);
    });
    roof.translate(span / 2, 0, 0);
    if (side < 0) roof.rotateY(Math.PI);
    roof.name = 'orchard-bathhouse-swept-roof';
    out.roof.push(roof);
  }
  const canopy = bathhouseRoofPanel(4.2, 2.12, x => 3.78 + 0.58 * (1 - Math.abs(x) / 2.1));
  canopy.translate(0, 0, d / 2 + 0.86);
  canopy.name = 'orchard-bathhouse-entry-roof';
  out.roof.push(canopy);
  out.wood.push(bathhouseTimberGable(w, span, wallH, d / 2),
    bathhouseTimberGable(w, span, wallH, -d / 2));
  // The existing grounded vestibule carries two short exposed canopy braces.
  // Keep them above the tank-contact band; its original footprint is intact.
  const braces = [-1, 1].map(side => box(0.22, 1.14, 0.18).translate(side * 1.82, 3.27, d / 2 + 1.87));
  const entry = mergeGeometries(braces, false);
  if (!entry) throw new Error('Orchard bathhouse entry could not be merged');
  for (const brace of braces) brace.dispose();
  entry.name = 'orchard-bathhouse-entry-braces';
  out.wood.push(entry);
}

export function makeBathhouse(
  _rng: Rng, buckets: GeometryBuckets, wallBucket = 'plaster3', style: 'domed' | 'timber' = 'domed',
): StructureDimensions {
  const out = parts(), w = 12.4, d = 11.0, wallH = 4.5;
  const walls = style === 'timber' ? 'plaster' : wallBucket;
  out.stone.push(box(w + 0.5, 1.0, d + 0.5).translate(0, 0.05, 0));
  out[walls].push(box(w, wallH, d).translate(0, wallH / 2, 0));
  if (style === 'timber') addTimberBathhouseRoof(out, w, d, wallH);
  else {
    out.roof.push(slab(w + 0.2, 0.15, d + 0.2).translate(0, wallH + 0.08, 0));
    // Three low domes, lantern vents and an arched entry vestibule.
    for (const [x, z, r] of [[-3.2, -2.0, 2.8], [2.8, -2.1, 2.5], [0, 2.6, 2.35]]) {
      const dome = new THREE.SphereGeometry(r, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2);
      dome.scale(1, 0.58, 1); dome.translate(x, wallH + 0.55, z); out.roof.push(dome);
      out.dark.push(cylinder(0.22, 0.28, 0.65, 8).translate(x, wallH + 0.55 + r * 0.58 + 0.25, z));
    }
  }
  const vestibule = box(4.0, 3.8, 2.0).translate(0, 1.9, d / 2 + 0.9);
  out[walls].push(vestibule);
  out.dark.push(box(1.6, 2.7, 0.10).translate(0, 1.35, d / 2 + 1.92));
  for (const x of [-4.0, 4.0]) addWindow(out, x, 2.25, d / 2 + 0.04, 'z', 0.7, 1.25,
    style === 'timber' ? 'wood' : 'stone');
  // (the garage critic, 2026-10-15, Monsoon: "a long blank white wall with two domes on top, a billboard") the domed hall
  // lit down both flanks (its back has the civic pass's windows; the timber hall's flanks its catalog openings), a cornice
  // under the roof's edge, a parapet with its coping and the domes raised on the roof's fill
  if (style !== 'timber') freshParts(out, () => {
    for (const sx of [-1, 1]) for (const z of [-3.6, 0, 3.6]) addWindow(out, sx * (w / 2 + 0.04), 2.25, z, 'x', 0.7, 1.25, 'stone');
    out.stone.push(detailUv(box(w + 0.3, 0.22, d + 0.3).translate(0, wallH - 0.2, 0)));
    {
      for (const [sx, sz, len, alongX] of [[0, 1, w + 0.3, true], [0, -1, w + 0.3, true], [1, 0, d + 0.3, false], [-1, 0, d + 0.3, false]] as const) {
        const wall = alongX ? box(len, 0.55, 0.22) : box(0.22, 0.55, len);
        out[walls].push(wall.translate(sx * (w / 2 + 0.04), wallH + 0.15 + 0.275, sz * (d / 2 + 0.04)));
        const coping = alongX ? box(len + 0.1, 0.08, 0.32) : box(0.32, 0.08, len + 0.1);
        out.stone.push(coping.translate(sx * (w / 2 + 0.04), wallH + 0.15 + 0.59, sz * (d / 2 + 0.04)));
      }
      // (the building-integrity ledger, 226) the roof filled up inside the parapet to a terrace 3 cm under its top, as a
      // hammam's roof is, the domes' feet 12 cm in it: a drum under each dome left 2 to 73 cm slots against
      // its neighbours and the parapet, 0.45-0.63 m deep, whose bare deck read from above as the hall's inside (1.3 m2;
      // the drums stood behind the parapet from the street). The fill's edges stand in the parapet; the street sees
      // what it saw.
      const deck = wallH + 0.15, terrace = deck + 0.52;
      out.roof.push(slab(w + 0.08, terrace - deck, d + 0.08).translate(0, (deck + terrace) / 2, 0));
    }
  });
  addConnectedExterior(out, { id: 'bathhouse', w, d, wallH, profile: 'civic', variant: 3,
    bathhouseStyle: style === 'timber' ? 'timber' : undefined,
    timberBathhouseEntry: style === 'timber' ? vestibule : undefined });
  finish(buckets, out);
  return { w: w + 0.5, d: d + 2.2, h: wallH + 3.75 };
}

/** Explicit map variant, not an extra catalog family or a material-name signal. */
export function makeTimberBathhouse(rng: Rng, buckets: GeometryBuckets, wallBucket = 'plaster3'): StructureDimensions {
  return makeBathhouse(rng, buckets, wallBucket, 'timber');
}

export function makeCaravanserai(_rng: Rng, buckets: GeometryBuckets, wallBucket = 'plaster'): StructureDimensions {
  const out = parts(), w = 21.0, d = 19.0, wallH = 5.2;
  // Courtyard plan: four occupied perimeter wings, fortified gate towers.
  out[wallBucket].push(box(w, wallH, 4.0).translate(0, wallH / 2, -d / 2 + 2.0));
  out[wallBucket].push(box(w, wallH, 4.0).translate(0, wallH / 2, d / 2 - 2.0));
  out[wallBucket].push(box(4.0, wallH, d - 8.0).translate(-w / 2 + 2.0, wallH / 2, 0));
  out[wallBucket].push(box(4.0, wallH, d - 8.0).translate(w / 2 - 2.0, wallH / 2, 0));
  for (const x of [-6.4, 6.4]) out.stone.push(box(3.5, 7.2, 4.2).translate(x, 3.6, d / 2 - 1.2));
  out.dark.push(box(4.6, 4.4, 0.14).translate(0, 2.2, d / 2 + 0.08));
  out.roof.push(slab(w + 0.4, 0.18, 4.4).translate(0, wallH + 0.1, -d / 2 + 2.0));
  out.roof.push(slab(w + 0.4, 0.18, 4.4).translate(0, wallH + 0.1, d / 2 - 2.0));
  for (let x = -7; x <= 7; x += 3.5) {
    out.dark.push(box(1.8, 2.2, 0.08).translate(x, 1.4, -d / 2 + 4.04));
    out.wood.push(box(0.16, 2.8, 0.16).translate(x, 1.4, -d / 2 + 5.0));
  }
  // The courtyard posts carry a continuous shade arcade back into the north
  // wing. Besides giving the 21 m facade a readable rhythm, this closes the
  // former one-metre air gap between every post and the actual structure.
  out.wood.push(pitchSkillionRoof(mroof(16.4, 0.18, 1.25), 'z', 1, 0.045)
    .translate(0, 2.86, -d / 2 + 4.48));
  for (const x of [-8.2, -4.1, 0, 4.1, 8.2]) {
    out.stone.push(box(0.42, wallH - 0.25, 0.38)
      .translate(x, (wallH - 0.25) / 2, d / 2 + 0.08));
  }
  addConnectedExterior(out, { id: 'caravanserai', w, d, wallH, profile: 'desert', variant: 0 });
  finish(buckets, out);
  return { w: w + 0.4, d: d + 0.4, h: 7.4 };
}

export function makeFoundryOffice(_rng: Rng, buckets: GeometryBuckets, wallBucket = 'stone'): StructureDimensions {
  const out = parts(), w = 13.0, d = 14.0, wallH = 5.8, roofRise = 1.65;
  const walls: THREE.BufferGeometry[] = [box(w, wallH, d).translate(0, wallH / 2, 0)];
  // Three connected one-way bays replace the former gable/no-op rotation and
  // oversized cross-pitched sheet. Every sheet now drains along the bay run,
  // lands on its triangular end walls, and terminates at a framed clerestory.
  const bayDepth = d / 3;
  const roofAngle = Math.atan2(roofRise, bayDepth + 0.10);
  const roofSlope = Math.hypot(bayDepth + 0.10, roofRise);
  for (let i = 0; i < 3; i++) {
    const z = -d / 2 + (i + 0.5) * bayDepth;
    walls.push(sawtoothBay(w, roofRise, bayDepth - 0.04).translate(0, wallH, z));
    out.roof.push(pitchRoofPlane(
      slab(w + 0.50, 0.14, roofSlope + 0.10), 'z', -1, roofAngle, 'sawtooth',
    ).translate(0, wallH + roofRise / 2 + 0.07, z));

    const clerestoryZ = -d / 2 + (i + 1) * bayDepth - 0.035;
    out.glass.push(box(w - 0.55, roofRise - 0.30, 0.07)
      .translate(0, wallH + roofRise / 2, clerestoryZ));
    out.dark.push(box(w + 0.10, 0.13, 0.16)
      .translate(0, wallH + roofRise - 0.04, clerestoryZ));
    for (let x = -w / 2 + 0.4; x <= w / 2 - 0.4; x += 2.05) {
      out.dark.push(box(0.11, roofRise, 0.14)
        .translate(x, wallH + roofRise / 2, clerestoryZ));
    }
  }
  // the walls and the three bays: the wall bucket, or corrugated sheet on a map that authors steel cladding
  // (follow-up 3) — pushed here, after the roof and clerestory parts, in the order the wall bucket had them
  cladIndustrialWalls(buckets, out, walls, wallBucket, w, d, wallH);
  for (const x of [-3.7, -1.2, 1.3, 3.8]) addWindow(out, x, 2.9, d / 2 + 0.05, 'z', 1.25, 1.8);
  out.dark.push(box(3.2, 3.5, 0.12).translate(0, 1.75, -d / 2 - 0.05));
  out.stone.push(box(1.0, 4.5, 1.0).translate(4.6, wallH + 1.7, -4.0));
  addConnectedExterior(out, { id: 'foundryoffice', w, d, wallH, profile: 'industrial', variant: 2 });
  finish(buckets, out);
  return { w: w + 0.5, d: d + 0.4, h: wallH + 4.0 };
}

export function makeRangerLodge(_rng: Rng, buckets: GeometryBuckets, wallBucket = 'wood'): StructureDimensions {
  const out = parts(), w = 10.8, d = 13.4, wallH = 4.0, roofH = 3.5;
  out.stone.push(box(w + 0.5, 1.2, d + 0.5).translate(0, 0, 0));
  out[wallBucket].push(box(w, wallH, d).translate(0, wallH / 2, 0));
  out[wallBucket].push(gable(w, roofH, 0.3).translate(0, wallH, d / 2 - 0.15));
  out[wallBucket].push(gable(w, roofH, 0.3).translate(0, wallH, -d / 2 + 0.15));
  addGableRoof(out, w, d, wallH, roofH, 0.75);
  // Full porch, stone fireplace and observation cupola.
  out.wood.push(box(w + 1.8, 0.18, 2.6).translate(0, 0.24, d / 2 + 1.3));
  for (const x of [-5.2, -2.6, 0, 2.6, 5.2]) out.wood.push(box(0.16, 2.8, 0.16).translate(x, 1.55, d / 2 + 2.25));
  out.roof.push(pitchSkillionRoof(mroof(w + 2.0, 0.13, 3.1), 'z', 1, 0.17)
    .translate(0, 3.25, d / 2 + 1.25));
  out.stone.push(box(1.35, 5.8, 1.35).translate(-3.4, wallH + 0.9, -2.2));
  // (the buildings stream, 2026-10-13) the cupola's walls run down to the slope (they stood 1.8 m over it on the downhill
  // side, the roof seen under them)
  const cupBase = roofH - 3.5 * roofH / (w / 2) - 0.05, cupTop = roofH + 1.2;
  out.wood.push(box(3.0, cupTop - cupBase, 3.0).translate(2.0, wallH + (cupBase + cupTop) / 2, -1.0));
  const cap = new THREE.ConeGeometry(2.15, 1.9, 4, 1);
  cap.rotateY(Math.PI / 4); cap.translate(2.0, wallH + roofH + 2.15, -1.0); out.roof.push(cap);
  for (const x of [-3.2, 0, 3.2]) addWindow(out, x, 2.1, d / 2 + 0.04);
  addConnectedExterior(out, { id: 'rangerlodge', w, d, wallH, profile: 'timber', variant: 2 });
  finish(buckets, out);
  return { w: w + 2.0, d: d + 3.0, h: wallH + roofH + 3.2 };
}

// -------------------------------------------------------------------------
// Megacity landmarks. These remain ordinary material-bucket geometry: an
// entire skyline still resolves to the same handful of merged draw calls as
// a village. Damage is authored into the silhouette (missing corners,
// exposed slabs and bridge stumps) instead of adding transparent shell meshes.
// -------------------------------------------------------------------------

function addTowerFacadeGrid(out: StructureParts, {
  x = 0, z = 0, w, d, y0, y1, step = 3.1, bays = 4, sideBays = 5,
  frameBucket = 'stone', alternateLit = true,
}: TowerFacadeOptions): void {
  const bayW = w / bays;
  const sideBayW = d / sideBays;
  let floor = 0;
  for (let y = y0; y < y1; y += step, floor++) {
    for (let bay = 0; bay < bays; bay++) {
      const bx = x - w / 2 + bayW * (bay + 0.5);
      const bucket = alternateLit && (floor * 3 + bay * 5) % 13 === 0 ? 'curtain' : 'glass';
      // (the connectivity sweep: at 5.5 cm the panes stood off the wall; 4 cm keeps them mounted and clear of it in the
      // depth buffer, as the facade craft's 2 cm bands are)
      out[bucket].push(facadePanel(bayW * 0.72, 1.18, 'front', bucket)
        .translate(bx, y, z + d / 2 + 0.04));
      out.glass.push(facadePanel(bayW * 0.72, 1.18, 'back')
        .translate(bx, y, z - d / 2 - 0.04));
    }
    for (let bay = 0; bay < sideBays; bay++) {
      const bz = z - d / 2 + sideBayW * (bay + 0.5);
      const bucket = alternateLit && (floor * 7 + bay * 3) % 17 === 0 ? 'curtain' : 'glass';
      out[bucket].push(facadePanel(sideBayW * 0.70, 1.18, 'right', bucket)
        .translate(x + w / 2 + 0.04, y, bz));
      out.glass.push(facadePanel(sideBayW * 0.70, 1.18, 'left')
        .translate(x - w / 2 - 0.04, y, bz));
    }
  }

  // Deep vertical mullions and transfer-floor ledges turn the texture into a
  // readable facade at both street and skyline distances. They stay in the
  // existing material buckets, so the whole city still merges to the same
  // handful of draw calls.
  const facadeH = Math.max(1, y1 - y0 + step * 0.45);
  const facadeY = (y0 + y1) / 2 - step * 0.14;
  for (let bay = 1; bay < bays; bay++) {
    const bx = x - w / 2 + bayW * bay;
    out[frameBucket].push(detailUv(box(0.18, facadeH, 0.22)
      .translate(bx, facadeY, z + d / 2 + 0.055)));
    out[frameBucket].push(detailUv(box(0.18, facadeH, 0.22)
      .translate(bx, facadeY, z - d / 2 - 0.055)));
  }
  for (let bay = 1; bay < sideBays; bay++) {
    const bz = z - d / 2 + sideBayW * bay;
    out[frameBucket].push(detailUv(box(0.22, facadeH, 0.18)
      .translate(x + w / 2 + 0.055, facadeY, bz)));
    out[frameBucket].push(detailUv(box(0.22, facadeH, 0.18)
      .translate(x - w / 2 - 0.055, facadeY, bz)));
  }
  for (let y = y0 - step * 0.48; y < y1; y += step * 3) {
    out[frameBucket].push(detailUv(slab(w + 0.28, 0.20, d + 0.28, 0.7)
      .translate(x, y, z)));
  }
}

function addConnectedCrown(out: StructureParts, {
  x = 0, z = 0, roofY, baseW = 4.8, style = 'needle', yaw = 0,
}: ConnectedCrownOptions): number {
  const baseD = style === 'forked' ? baseW * 0.72 : baseW;
  out.roof.push(slab(baseW, 0.46, baseD).translate(x, roofY + 0.23, z));

  if (style === 'broadcast') {
    const pedestalH = 1.35;
    out.dark.push(box(baseW * 0.62, pedestalH, baseD * 0.62)
      .translate(x, roofY + 0.46 + pedestalH / 2 - 0.03, z));
    const mastBase = roofY + 0.46 + pedestalH - 0.06;
    const mastH = 8.4;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = box(0.16, mastH, 0.16);
      // A communications mast must taper upward. The previous signs spread
      // all four legs toward the sky even though the brace widths narrow with
      // height, making every broadcast crown read upside down.
      leg.rotateZ(sx * 0.075);
      leg.rotateX(sz * -0.075);
      out.dark.push(tagSpirePart(
        leg.translate(x + sx * 0.48, mastBase + mastH / 2, z + sz * 0.48),
        { style: 'broadcast', role: 'leg', centerX: x, centerZ: z, sideX: sx, sideZ: sz },
      ));
    }
    for (let i = 0; i <= 4; i++) {
      const y = mastBase + i * mastH / 4;
      out.dark.push(box(1.12 - i * 0.13, 0.14, 1.12 - i * 0.13).translate(x, y, z));
    }
    out.dark.push(cylinder(0.10, 0.13, 4.6, 8)
      .translate(x, mastBase + mastH + 2.25, z));
    out.curtain.push(markWorldBeacon(cylinder(0.24, 0.24, 0.26, 10))
      .translate(x, mastBase + mastH + 4.5, z));
    return mastBase + mastH + 4.65;
  }

  if (style === 'forked') {
    const shoulderH = 1.1;
    out.stone.push(box(baseW * 0.68, shoulderH, baseD * 0.70)
      .translate(x, roofY + 0.46 + shoulderH / 2 - 0.03, z));
    const y0 = roofY + 0.46 + shoulderH - 0.06;
    for (const side of [-1, 1]) {
      const sx = x + side * baseW * 0.21;
      const blade = box(0.34, 6.8, 0.42);
      // Lean toward the centre as the crown rises. Besides restoring the
      // supported silhouette, this seats the blade tips under the already
      // authored inward finial coordinates below.
      blade.rotateZ(side * 0.08);
      out.dark.push(tagSpirePart(
        blade.translate(sx, y0 + 3.4, z),
        { style: 'forked', role: 'blade', centerX: x, centerZ: z, sideX: side },
      ));
      const finial = new THREE.ConeGeometry(0.34, 2.3, 6, 1);
      finial.rotateY(yaw + Math.PI / 6);
      finial.translate(sx - side * 0.27, y0 + 7.62, z);
      out.roof.push(tagSpirePart(
        finial,
        { style: 'forked', role: 'finial', centerX: x, centerZ: z, sideX: side },
      ));
    }
    out.dark.push(box(baseW * 0.56, 0.24, 0.30).translate(x, y0 + 4.4, z));
    return y0 + 8.8;
  }

  const tiers = [
    [baseW * 0.72, 1.10], [baseW * 0.50, 1.18], [baseW * 0.31, 1.05],
  ];
  let cursor = roofY + 0.42;
  for (let i = 0; i < tiers.length; i++) {
    const [tw, th] = tiers[i];
    out[i === 1 ? 'stone' : 'roof'].push(box(tw, th, tw * 0.86)
      .translate(x, cursor + th / 2, z));
    cursor += th - 0.04;
  }
  const needle = new THREE.ConeGeometry(baseW * 0.18, 7.6, 8, 1);
  needle.rotateY(yaw + Math.PI / 8);
  needle.translate(x, cursor + 3.72, z);
  out.roof.push(tagSpirePart(
    needle,
    { style: 'needle', role: 'needle', centerX: x, centerZ: z },
  ));
  out.dark.push(cylinder(0.085, 0.12, 4.0, 8).translate(x, cursor + 9.38, z));
  out.curtain.push(markWorldBeacon(cylinder(0.22, 0.22, 0.22, 10)).translate(x, cursor + 11.28, z));
  return cursor + 11.4;
}

/** Bombed 55 m office tower with an asymmetrical collapsed crown. */
export function makeMegatower(_rng: Rng, buckets: GeometryBuckets, wallBucket = 'plaster3'): StructureDimensions {
  const out = parts(), w = 18.5, d = 20.5, podiumH = 6.0;
  out.stone.push(box(w + 5.0, podiumH, d + 4.0).translate(0, podiumH / 2, 0));
  out.dark.push(box(w * 0.55, 3.5, 0.16).translate(0, 1.75, d / 2 + 2.08));
  for (const x of [-8.0, -4.0, 4.0, 8.0]) {
    out.stone.push(box(0.8, podiumH + 0.4, 1.2).translate(x, podiumH / 2, d / 2 + 2.25));
  }
  const lowerH = 28, upperH = 18;
  out[wallBucket].push(box(w, lowerH, d).translate(0, podiumH + lowerH / 2, 0));
  const upperBase = podiumH + lowerH;
  // The crown is genuinely missing a quadrant: a short surviving transfer
  // floor, a tall west spine and a torn rear core replace the old solid box.
  // This reads as structural destruction in silhouette instead of a dark
  // decal painted onto an otherwise pristine tower.
  out.plaster2.push(box(w * 0.72, 5.8, d * 0.78)
    .translate(-w * 0.08, upperBase + 2.9, -d * 0.04));
  const survivingSpine = box(w * 0.34, upperH - 2.0, d * 0.70)
    .translate(-w * 0.25, upperBase + (upperH - 2.0) / 2, -d * 0.06);
  out.plaster2.push(survivingSpine);
  out.stone.push(box(w * 0.25, upperH - 7.0, d * 0.28)
    .translate(w * 0.11, upperBase + (upperH - 7.0) / 2, -d * 0.25));
  addTowerFacadeGrid(out, {
    w, d, y0: podiumH + 3.0, y1: podiumH + lowerH - 1.0,
    step: 3.0, bays: 5, sideBays: 6,
  });
  for (let y = upperBase + 3.0; y < upperBase + upperH - 2.0; y += 3.0) {
    out.dark.push(box(w * 0.27, 0.9, 0.10).translate(-w * 0.25, y, d * 0.29));
    out.glass.push(box(0.10, 0.9, d * 0.48).translate(-w * 0.08, y, -d * 0.06));
  }
  // Torn-away southeast crown: an exposed reinforced-concrete skeleton with
  // staggered blast bites, visible transfer beams and steel emergency bracing.
  // It deliberately keeps the skyline damage without relying on invisible
  // dark bars or long random posts to explain why the floors stay aloft.
  addRuinedConcreteCrown(out, {
    id: 'megatower-crown',
    supportId: 'surviving-west-spine',
    support: survivingSpine,
    baseY: upperBase,
    x: w * 0.24,
    z: d * 0.18,
    widths: [7.6, 7.1, 6.5, 5.9],
    depths: [6.6, 6.25, 5.85, 5.45],
    floorStep: 3.58,
  });
  // The surviving west spine carries a complete stepped communications crown.
  // Its broad base overlaps the roof slab before narrowing to the needle, so
  // even the damaged variant has no hovering antenna or unsupported finial.
  const spireTop = addConnectedCrown(out, {
    x: -w * 0.25, z: -d * 0.06,
    roofY: upperBase + upperH - 2.0, baseW: 4.6, style: 'broadcast', yaw: -0.18,
  });
  finish(buckets, out);
  return { w: w + 5.2, d: d + 4.2, h: spireTop };
}

/** Twin stepped arcology slabs joined by a damaged high skybridge. */
function makeArcology(_rng: Rng, buckets: GeometryBuckets, wallBucket = 'stone'): StructureDimensions {
  const out = parts(), towerW = 12.0, d = 22.0, hA = 39.0, hB = 33.0;
  const towers: Array<readonly [number, number, string]> = [
    [-9.0, hA, wallBucket],
    [9.0, hB, 'plaster3'],
  ];
  for (let towerIndex = 0; towerIndex < towers.length; towerIndex++) {
    const [x, h, bucket] = towers[towerIndex];
    const intactH = h - 8.0;
    out[bucket].push(box(towerW, intactH, d).translate(x, intactH / 2, 0));
    // Unequal surviving roof lobes leave a deep shell-bite through the crown.
    const survivingLobe = box(towerW * 0.46, 8.0, d * 0.82)
      .translate(x - towerW * 0.25, intactH + 4.0, -d * 0.04);
    out[bucket].push(survivingLobe);
    out.stone.push(box(towerW * 0.28, 4.2, d * 0.34)
      .translate(x + towerW * 0.26, intactH + 2.1, -d * 0.23));
    // The exposed crown bays use the same visible concrete load path as the
    // megatower repair. The old single dark service post disappeared against
    // the facade and made all three decks look suspended in mid-air.
    addRuinedConcreteCrown(out, {
      id: `arcology-${towerIndex === 0 ? 'west' : 'east'}-crown`,
      supportId: `arcology-${towerIndex === 0 ? 'west' : 'east'}-surviving-lobe`,
      support: survivingLobe,
      baseY: intactH,
      x: x + towerW * 0.22,
      z: d * 0.20,
      widths: [4.2, 3.8, 3.4],
      depths: [9.4, 8.7, 8.0],
      floorStep: 2.2,
    });
  }
  // Explicit facade grids preserve the gap between both towers while giving
  // each slab its own bay cadence and weather-catching frame depth.
  for (const [x, h] of [[-9.0, hA], [9.0, hB]]) {
    addTowerFacadeGrid(out, {
      x, w: towerW, d, y0: 3.2, y1: h - 8.5, step: 3.2,
      bays: 3, sideBays: 5, frameBucket: x < 0 ? 'stone' : 'dark',
    });
  }
  out.stone.push(box(30.5, 3.4, 5.2).translate(0, 22.0, -1.2));
  out.dark.push(box(8.0, 2.7, 5.35).translate(2.5, 22.0, -1.2)); // blown bridge bay
  for (const x of [-13.0, -5.0, 5.0, 13.0]) {
    const brace = box(0.42, 13.0, 0.42); brace.rotateZ(x < 0 ? -0.18 : 0.18);
    out.stone.push(brace.translate(x, 6.3, d / 2 + 0.4));
  }
  out.roof.push(slab(6.0, 0.4, d * 0.84).translate(-12.0, hA + 0.2, -d * 0.04));
  out.roof.push(slab(6.0, 0.4, d * 0.84).translate(6.0, hB + 0.2, -d * 0.04));
  const leftTop = addConnectedCrown(out, {
    x: -12.0, z: -d * 0.04, roofY: hA + 0.40, baseW: 4.2, style: 'forked', yaw: 0.08,
  });
  addConnectedCrown(out, {
    x: 6.0, z: -d * 0.04, roofY: hB + 0.40, baseW: 3.8, style: 'needle', yaw: -0.12,
  });
  finish(buckets, out);
  return { w: 31.0, d: d + 1.2, h: leftTop };
}

/** Slender setback tower with a polished civic needle and deep stone fins. */
function makeNeedleTower(rng: Rng, buckets: GeometryBuckets, wallBucket = 'plaster2'): StructureDimensions {
  const out = parts(), w = 14.0, d = 16.0, podiumH = 5.4;
  out.stone.push(box(w + 4.8, podiumH, d + 4.8).translate(0, podiumH / 2, 0));
  out.dark.push(box(5.2, 3.1, 0.16).translate(0, 1.55, d / 2 + 2.47));
  const stages = [
    { w, d, h: 24, y: podiumH, bucket: wallBucket },
    { w: w * 0.80, d: d * 0.84, h: 12, y: podiumH + 23.8, bucket: 'plaster3' },
    { w: w * 0.58, d: d * 0.62, h: 8.6, y: podiumH + 35.6, bucket: 'stone' },
  ];
  for (let i = 0; i < stages.length; i++) {
    const stage = stages[i];
    out[stage.bucket].push(box(stage.w, stage.h, stage.d)
      .translate(0, stage.y + stage.h / 2, 0));
    out.roof.push(slab(stage.w + 0.42, 0.24, stage.d + 0.42)
      .translate(0, stage.y + stage.h + 0.10, 0));
    addTowerFacadeGrid(out, {
      w: stage.w, d: stage.d, y0: stage.y + 2.6,
      y1: stage.y + stage.h - 1.1, step: i === 0 ? 3.0 : 2.8,
      bays: i === 0 ? 4 : 3, sideBays: i === 0 ? 5 : 3,
      frameBucket: i === 2 ? 'dark' : 'stone',
    });
  }
  const finalStage = stages[stages.length - 1];
  const roofY = finalStage.y + finalStage.h + 0.22;
  const spireTop = addConnectedCrown(out, {
    roofY, baseW: 5.0, style: 'needle', yaw: (rng() - 0.5) * 0.18,
  });
  finish(buckets, out);
  return { w: w + 5.0, d: d + 5.0, h: spireTop };
}

/** Offset broadcast headquarters with stacked terraces and a lattice mast. */
function makeBroadcastTower(rng: Rng, buckets: GeometryBuckets, wallBucket = 'plaster3'): StructureDimensions {
  const out = parts(), w = 19.0, d = 15.0, podiumH = 6.2;
  out.stone.push(box(w + 5.0, podiumH, d + 5.0).translate(0, podiumH / 2, 0));
  const coreH = 29.0;
  out[wallBucket].push(box(w, coreH, d).translate(0, podiumH + coreH / 2, 0));
  out.plaster2.push(box(w * 0.62, 9.5, d * 0.78)
    .translate(-w * 0.17, podiumH + coreH + 4.7, -d * 0.04));
  out.stone.push(box(w * 0.34, 6.0, d * 0.55)
    .translate(w * 0.25, podiumH + coreH + 3.0, d * 0.14));
  addTowerFacadeGrid(out, {
    w, d, y0: podiumH + 3.0, y1: podiumH + coreH - 1.0,
    step: 3.15, bays: 5, sideBays: 4, frameBucket: 'dark',
  });
  addTowerFacadeGrid(out, {
    x: -w * 0.17, z: -d * 0.04, w: w * 0.62, d: d * 0.78,
    y0: podiumH + coreH + 2.5, y1: podiumH + coreH + 8.5,
    step: 2.8, bays: 3, sideBays: 3,
  });
  const terraceBase = podiumH + coreH + 9.5;
  let terraceTop = terraceBase;
  for (let i = 0; i < 3; i++) {
    const terraceY = terraceBase + i * 0.22;
    out.roof.push(slab(w * (0.88 - i * 0.15), 0.26, d * (0.88 - i * 0.12))
      .translate(-w * 0.08, terraceY, -d * 0.02));
    terraceTop = terraceY + 0.13;
  }
  const spireTop = addConnectedCrown(out, {
    x: -w * 0.17, z: -d * 0.04, roofY: terraceTop,
    baseW: 5.1, style: 'broadcast', yaw: (rng() - 0.5) * 0.12,
  });
  finish(buckets, out);
  return { w: w + 5.2, d: d + 5.2, h: spireTop };
}

/** Broad terraced financial tower with an asymmetric split-blade crown. */
function makeTerraceTower(rng: Rng, buckets: GeometryBuckets, wallBucket = 'stone'): StructureDimensions {
  const out = parts(), w = 21.0, d = 18.0, podiumH = 5.8;
  out.plaster3.push(box(w + 4.0, podiumH, d + 4.0).translate(0, podiumH / 2, 0));
  const lowerH = 22.0;
  out[wallBucket].push(box(w, lowerH, d).translate(0, podiumH + lowerH / 2, 0));
  const shoulderY = podiumH + lowerH;
  out.plaster2.push(box(w * 0.76, 10.0, d * 0.82)
    .translate(w * 0.06, shoulderY + 5.0, -d * 0.03));
  out[wallBucket].push(box(w * 0.48, 8.0, d * 0.60)
    .translate(-w * 0.08, shoulderY + 13.9, d * 0.04));
  addTowerFacadeGrid(out, {
    w, d, y0: podiumH + 2.8, y1: shoulderY - 1.0,
    step: 3.0, bays: 6, sideBays: 5,
  });
  addTowerFacadeGrid(out, {
    x: w * 0.06, z: -d * 0.03, w: w * 0.76, d: d * 0.82,
    y0: shoulderY + 2.7, y1: shoulderY + 9.1,
    step: 2.8, bays: 4, sideBays: 4, frameBucket: 'dark',
  });
  for (let i = 0; i < 4; i++) {
    out.roof.push(slab(w + 1.4 - i * 2.6, 0.30, d + 1.4 - i * 2.0)
      .translate(i * 0.35, shoulderY + i * 2.7, -i * 0.20));
  }
  const upperRoofY = shoulderY + 17.9;
  out.roof.push(slab(w * 0.50, 0.34, d * 0.62)
    .translate(-w * 0.08, upperRoofY + 0.17, d * 0.04));
  const spireTop = addConnectedCrown(out, {
    x: -w * 0.08, z: d * 0.04, roofY: upperRoofY + 0.34,
    baseW: 5.7, style: 'forked', yaw: (rng() - 0.5) * 0.12,
  });
  finish(buckets, out);
  return { w: w + 4.4, d: d + 4.4, h: spireTop };
}

/** Open-sided concrete parking deck: a broad, tank-scale urban landmark. */
export function makeParkingDeck(_rng: Rng, buckets: GeometryBuckets): StructureDimensions {
  const out = parts(), w = 27.0, d = 22.0, floors = 5, floorH = 2.65;
  for (let i = 0; i <= floors; i++) {
    out.stone.push(slab(w, 0.32, d).translate(0, i * floorH + 0.16, 0));
  }
  for (const x of [-w / 2 + 1.2, -4.2, 4.2, w / 2 - 1.2]) {
    for (const z of [-d / 2 + 1.1, d / 2 - 1.1]) {
      out.stone.push(box(0.62, floors * floorH, 0.62)
        .translate(x, floors * floorH / 2, z));
    }
  }
  for (let i = 0; i < floors; i++) {
    out.dark.push(box(w - 3.0, 1.15, 0.08).translate(0, i * floorH + 1.4, d / 2 + 0.05));
    // Guard rails are carried by visible posts into the deck beneath; the old
    // rails floated half a metre above every storey edge.
    for (const x of [-10.8, -5.4, 0, 5.4, 10.8]) {
      out.dark.push(box(0.10, 0.92, 0.10)
        .translate(x, i * floorH + 0.72, d / 2 + 0.02));
    }
  }
  const ramp = slab(7.0, 0.28, d * 0.68); ramp.rotateX(-0.24);
  out.plaster3.push(ramp.translate(-5.0, 5.8, 0));
  // Collapsed outer bay.
  for (let i = 1; i <= 3; i++) {
    const deck = slab(6.5, 0.30, 8.0); deck.rotateZ(0.08 * i);
    out.stone.push(deck.translate(w / 2 - 2.6, i * floorH - 0.4, -3.0));
  }
  finish(buckets, out);
  return { w: w + 0.4, d: d + 0.4, h: floors * floorH + 0.4 };
}

/** Monumental civic hall with bombed rotunda and deep colonnade. */
export function makeCivicHall(_rng: Rng, buckets: GeometryBuckets, wallBucket = 'plaster2'): StructureDimensions {
  const out = parts(), w = 31.0, d = 18.0, h = 10.5;
  out[wallBucket].push(box(w, h, d).translate(0, h / 2, 0));
  out.stone.push(slab(w + 2.0, 0.55, d + 2.0).translate(0, 0.28, 0));
  out.stone.push(slab(w + 1.2, 0.42, d + 1.2).translate(0, h + 0.21, 0));
  for (let x = -12.5; x <= 12.5; x += 3.1) {
    out.stone.push(cylinder(0.34, 0.42, 8.2, 10).translate(x, 4.1, d / 2 + 2.2));
  }
  out.roof.push(slab(w - 1.0, 0.45, 4.8).translate(0, 8.5, d / 2 + 1.2));
  const dome = new THREE.SphereGeometry(6.8, 18, 9, 0, Math.PI * 1.55, 0, Math.PI / 2);
  dome.scale(1, 0.52, 1); dome.translate(-3.0, h, -1.0); out.roof.push(dome);
  // (the buildings stream, 2026-10-12, the integrity check: through the missing quarter the dome's inside was its culled
  // back, so the far half vanished) the shell's inner face, 10 cm in
  const shell = new THREE.SphereGeometry(6.7, 18, 9, 0, Math.PI * 1.55, 0, Math.PI / 2);
  const index = shell.index!;
  for (let i = 0; i < index.count; i += 3) { const b = index.getX(i + 1); index.setX(i + 1, index.getX(i + 2)); index.setX(i + 2, b); }
  const normal = shell.getAttribute('normal');
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  // (new to the placement stream: it takes none of its UV draws, props.ts jitterBuildingUvs)
  shell.userData.uvJitter = 'none';
  shell.scale(1, 0.51, 1); shell.translate(-3.0, h, -1.0); out.roof.push(shell);
  // Missing dome quarter and exposed ribs are suggested with black blast
  // panels and leaning steel members rather than overlapping alpha geometry.
  out.dark.push(box(5.2, 3.2, 0.18).rotateZ(-0.22).translate(1.8, h + 2.0, 4.1));
  for (let i = 0; i < 6; i++) {
    const rib = box(0.18, 7.0, 0.18); rib.rotateZ(-0.42 + i * 0.16);
    out.dark.push(rib.translate(-3.0 + (i - 2.5) * 0.7, h + 2.1, -1.0));
  }
  // (the garage critic, 2026-10-15, Steinburg: blank flanks seen from the yard) two storeys of windows down both flanks
  freshParts(out, () => {
    for (const sx of [-1, 1]) for (const z of [-5.6, -1.9, 1.9, 5.6]) for (const y of [3.0, 7.0]) addWindow(out, sx * (w / 2 + 0.04), y, z, 'x', 1.2, 1.9);
  });
  addConnectedExterior(out, { id: 'civichall', w, d, wallH: h, profile: 'civic', variant: 4 });
  finish(buckets, out);
  return { w: w + 2.2, d: d + 4.8, h: h + 4.2 };
}

export const STRUCTURE_BUILDERS: Record<string, StructureBuilder> = {
  tavern: makeTavern,
  schoolhouse: makeSchoolhouse,
  firestation: makeFireStation,
  fishery: makeFishery,
  bathhouse: makeBathhouse,
  caravanserai: makeCaravanserai,
  foundryoffice: makeFoundryOffice,
  rangerlodge: makeRangerLodge,
  megatower: makeMegatower,
  arcology: makeArcology,
  needletower: makeNeedleTower,
  broadcasttower: makeBroadcastTower,
  terracetower: makeTerraceTower,
  parkingdeck: makeParkingDeck,
  civichall: makeCivicHall,
};

// -------------------------------------------------------------------------
// Light destructible structures. Every type is authored as a single baked
// vertex-color mesh so a whole family remains one draw call on a live map.
// -------------------------------------------------------------------------

const PAL = {
  // Weathered bare timber, not charred wood. These are authored sRGB values;
  // the former roof/side palette had only ~2–4% linear reflectance and lost
  // its panel detail in shade even with correctly bounded normal maps.
  timber: [0x806550, 0xa48a68, 0x514b43],
  paleWood: [0x76634b, 0x9a8768, 0x3a332b],
  canvas: [0x95866a, 0xb7ab8d, 0x605b4d],
  khaki: [0x596044, 0x78805c, 0x2e3529],
  steel: [0x51575b, 0x747b7c, 0x272d31],
  urbanSteel: [0x596065, 0x8b9293, 0x242a2e],
  desert: [0xa18a67, 0xc0ad83, 0x655845],
  nordic: [0x4b382c, 0x8b765e, 0x242b2c],
  // Mars bases (round 23, 2026-09-18): white composite panels, bright roof shells, dark seams
  orbital: [0xd4d9de, 0xeef1f3, 0x4c545b],
} as const satisfies Record<string, Palette>;

/** A stream forked from one already-drawn value (round 75): new parts paint from it, the kit's stream keeps its seat. */
function forkedRng(u: number): Rng {
  let a = (u * 4294967296) | 0;
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function colored<T extends THREE.BufferGeometry>(
  partsOut: THREE.BufferGeometry[],
  geo: T,
  color: number,
  rng: Rng,
  jitter = 0.08,
): T {
  partsOut.push(paint(geo, color, rng, jitter));
  if (partTag) piece(geo, { role: partTag.role, material: partTag.material }, partTag.group);
  return geo;
}

/**
 * (props #1) While set, every coloured part is named for the wreck (craftAnatomy piece()): a craft that names its own
 * pieces (the tents: their cloth by its side, their poles, their kit) instead of the merge reading them by their shapes.
 * Cleared with null; a craft that sets it clears it before it merges.
 */
let partTag: { role: FractureRole; group: string | null; material: FractureMaterial } | null = null;
registerBuildScope('structureKit.partTag', () => partTag !== null);
function tagParts(role: FractureRole | null, group: string | null = null, material: FractureMaterial = 'canvas'): void {
  partTag = role ? { role, group, material } : null;
}
/**
 * (2026-11-02 audit R1) Every light kind's build runs in a part-tag scope: it starts untagged and leaves the tag as it
 * found it, a throw included (the 225 fix cleared it at the capture's ends and the merge's start; the orbital family's
 * builds ran outside any capture, so a tag left set there reached whatever built next in the process).
 */
function withPartTagScope<T>(build: () => T): T {
  const prior = partTag;
  partTag = null;
  try { return build(); } finally { partTag = prior; }
}

function addRaisedGableSupports(
  out: THREE.BufferGeometry[],
  w: number,
  d: number,
  raised: number,
  dark: number,
  rng: Rng,
): void {
  if (raised <= 0) return;
  for (const x of [-w * 0.38, w * 0.38]) for (const z of [-d * 0.38, d * 0.38]) {
    colored(out, mbox(0.16, raised, 0.16).translate(x, raised / 2, z), dark, rng);
  }
}

function addLightGableRoof(
  out: THREE.BufferGeometry[],
  w: number,
  d: number,
  wallH: number,
  roofH: number,
  y0: number,
  dark: number,
  rng: Rng,
): void {
  const slope = Math.hypot(w / 2 + 0.28, roofH + 0.05);
  const angle = Math.atan2(roofH + 0.05, w / 2 + 0.28);
  for (const side of [-1, 1]) {
    const roof = mroof(slope + 0.12, 0.10, d + 0.6);
    pitchRoofPlane(roof, 'x', -side as -1 | 1, angle, 'gable');
    roof.translate(-side * (w / 4 + 0.14), y0 + wallH + roofH / 2 + 0.04, 0);
    colored(out, roof, dark, rng);
  }
}

function addGableWindows(
  out: THREE.BufferGeometry[],
  w: number,
  d: number,
  wallH: number,
  y0: number,
  windows: number,
  trim: number,
  dark: number,
  rng: Rng,
): void {
  for (let index = 0; index < windows; index++) {
    const x = windows === 1 ? -w * 0.25 : -w * 0.3 + index * (w * 0.6 / Math.max(1, windows - 1));
    if (Math.abs(x) < w * 0.16) continue;
    const width = w * 0.17;
    const height = wallH * 0.34;
    const y = y0 + wallH * 0.58;
    colored(out, markWorldAperture(box(width, height, 0.06), [0, 0, 1])
      .translate(x, y, d / 2 + 0.05), 0x52656a, rng, 0.04);
    for (const side of [-1, 1]) colored(out,
      box(0.065, height + 0.16, 0.09).translate(x + side * (width / 2 + 0.045), y, d / 2 + 0.09), trim, _detailRng);
    for (const side of [-1, 1]) colored(out,
      box(width + 0.19, 0.065, 0.09).translate(x, y + side * (height / 2 + 0.045), d / 2 + 0.09), trim, _detailRng);
    colored(out, mbox(0.045, height - 0.05, 0.08).translate(x, y, d / 2 + 0.12), dark, rng);
    colored(out, mbox(width - 0.04, 0.045, 0.08).translate(x, y, d / 2 + 0.12), dark, _detailRng);
  }
}

function addGablePorch(
  out: THREE.BufferGeometry[],
  w: number,
  d: number,
  wallH: number,
  y0: number,
  porch: number,
  trim: number,
  dark: number,
  rng: Rng,
): void {
  if (porch <= 0) return;
  colored(out, mbox(w * 0.9, 0.12, porch).translate(0, y0 + 0.08, d / 2 + porch / 2), trim, rng);
  for (const x of [-w * 0.38, w * 0.38]) {
    colored(out, mbox(0.10, wallH * 0.68, 0.10).translate(x, y0 + wallH * 0.35, d / 2 + porch * 0.82), dark, rng);
  }
  const awning = pitchSkillionRoof(mroof(w, 0.08, porch + 0.35), 'z', 1, 0.16);
  colored(out, awning.translate(0, y0 + wallH * 0.73, d / 2 + porch * 0.42), trim, rng);
}

function addGableServiceDetails(
  out: THREE.BufferGeometry[],
  w: number,
  d: number,
  wallH: number,
  y0: number,
  trim: number,
  dark: number,
): void {
  for (const xSide of [-1, 1]) for (const zSide of [-1, 1]) {
    colored(out, mbox(0.14, wallH, 0.14).translate(
      xSide * (w / 2 + 0.025), y0 + wallH / 2, zSide * (d / 2 + 0.025),
    ), trim, _detailRng);
  }
  for (const z of [-d / 2 - 0.03, d / 2 + 0.03]) {
    colored(out, mbox(w + 0.18, 0.14, 0.14).translate(0, y0 + wallH - 0.08, z), trim, _detailRng);
  }
  const serviceY = y0 + Math.min(1.65, wallH * 0.58);
  colored(out, mbox(0.24, 0.62, 0.82).translate(w / 2 + 0.08, serviceY, -d * 0.12), dark, _detailRng);
  const conduitHeight = Math.max(0.45, serviceY - y0 - 0.20);
  colored(out, mbox(0.10, conduitHeight, 0.10).translate(
    w / 2 + 0.035, y0 + conduitHeight / 2 + 0.08, -d * 0.12,
  ), dark, _detailRng);
}

/**
 * (the looks lane, 2026-10-13; LOOKS-BRIEF section 7) the gabled light huts' members over their shell: the field hut,
 * the fisher's shack, the sauna, the refuge, the stilt house and the long house were one painted box under a slab roof.
 * Corner posts standing proud, the sill and top plates, board-and-batten walls (a batten every 45 cm on every face), the
 * door's frame, the barge boards up both gables' rakes and the ridge cap, the roof's courses in strips; all on the
 * family's palette. Painted without a draw (_detailRng): the hut's stream draws exactly as before.
 */
function addGableCraft(out: THREE.BufferGeometry[], w: number, d: number, wallH: number, roofH: number, y0: number, pal: Palette): void {
  const [, trim, dark] = pal, r = _detailRng;
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
    colored(out, mbox(0.16, wallH + 0.06, 0.16).translate(x * (w / 2 - 0.04), y0 + wallH / 2, z * (d / 2 - 0.04)), dark, r, 0);
  }
  for (const y of [y0 + 0.08, y0 + wallH - 0.08]) {
    for (const sgn of [-1, 1]) {
      colored(out, mbox(0.08, 0.14, d + 0.08).translate(sgn * (w / 2 + 0.01), y, 0), trim, r, 0);
      colored(out, mbox(w + 0.08, 0.14, 0.08).translate(0, y, sgn * (d / 2 + 0.01)), trim, r, 0);
    }
  }
  // the battens: down the long walls and the end walls (the door's middle left clear)
  for (const sgn of [-1, 1]) {
    for (let z = -d / 2 + 0.45; z < d / 2 - 0.2; z += 0.45) {
      colored(out, mbox(0.035, wallH - 0.3, 0.06).translate(sgn * (w / 2 + 0.012), y0 + wallH / 2, z), trim, r, 0);
    }
    for (let x = -w / 2 + 0.45; x < w / 2 - 0.2; x += 0.45) {
      if (sgn > 0 && Math.abs(x) < w * 0.14) continue;
      colored(out, mbox(0.06, wallH - 0.3, 0.035).translate(x, y0 + wallH / 2, sgn * (d / 2 + 0.012)), trim, r, 0);
    }
  }
  // the door's frame: two jambs and the head round the leaf
  for (const sgn of [-1, 1]) colored(out, mbox(0.09, wallH * 0.7, 0.07).translate(sgn * (w * 0.12 + 0.05), y0 + wallH * 0.35, d / 2 + 0.05), trim, r, 0);
  colored(out, mbox(w * 0.24 + 0.28, 0.1, 0.07).translate(0, y0 + wallH * 0.7 + 0.04, d / 2 + 0.05), trim, r, 0);
  // the barge boards up each gable's two rakes, the ridge cap along the apex
  const slope = Math.hypot(w / 2 + 0.28, roofH + 0.05), ang = Math.atan2(roofH + 0.05, w / 2 + 0.28);
  for (const zs of [-1, 1]) for (const side of [-1, 1]) {
    const board = mbox(slope + 0.1, 0.2, 0.05);
    board.rotateZ(-side * ang);
    colored(out, board.translate(side * (w / 4 + 0.14), y0 + wallH + roofH / 2 - 0.02, zs * (d / 2 + 0.33)), trim, r, 0);
  }
  colored(out, mbox(0.2, 0.14, d + 0.62).translate(0, y0 + wallH + roofH + 0.06, 0), dark, r, 0);
  // the roof's courses: strips across each slope every 0.5 m down the slant
  for (const side of [-1, 1]) {
    for (let k = 1; k < Math.floor(slope / 0.5); k++) {
      const t = k / Math.floor(slope / 0.5), x = side * (w / 2 + 0.28) * (1 - t), y = y0 + wallH + (roofH + 0.05) * t + 0.08;
      const strip = mbox(0.05, 0.035, d + 0.56);
      strip.rotateZ(-side * ang);
      colored(out, strip.translate(x, y, 0), dark, r, 0);
    }
  }
}

function gableLight({
  w, d, wallH, roofH, pal, porch = 0, raised = 0, chimney = false, windows = 2,
}: GableLightOptions, rng: Rng): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const [wall, trim, dark] = pal;
  addRaisedGableSupports(out, w, d, raised, dark, rng);
  const y0 = raised;
  colored(out, mbox(w, wallH, d).translate(0, y0 + wallH / 2, 0), wall, rng);
  colored(out, gable(w, roofH, 0.14).translate(0, y0 + wallH, d / 2 - 0.07), wall, rng);
  colored(out, gable(w, roofH, 0.14).translate(0, y0 + wallH, -d / 2 + 0.07), wall, rng);
  addLightGableRoof(out, w, d, wallH, roofH, y0, dark, rng);
  colored(out, mbox(w * 0.24, wallH * 0.68, 0.07).translate(0, y0 + wallH * 0.34, d / 2 + 0.04), dark, rng);
  addGableWindows(out, w, d, wallH, y0, windows, trim, dark, rng);
  addGablePorch(out, w, d, wallH, y0, porch, trim, dark, rng);
  if (chimney) colored(out, mbox(0.42, 1.8, 0.42).translate(-w * 0.28, y0 + wallH + roofH * 0.78, -d * 0.2), dark, rng);
  // Connected exterior service language shared by the lightweight family.
  // Battens overlap the wall shell, the fascia overlaps the gable caps, and
  // the utility box/conduit both penetrate the side wall: no decorative part
  // can hover beside the building after instancing on uneven terrain.
  addGableServiceDetails(out, w, d, wallH, y0, trim, dark);
  addGableCraft(out, w, d, wallH, roofH, y0, pal);
  return out;
}

/**
 * Seat a wreck piece on the ground (the buildings and landmarks lane, 2026-10-10; the owner's "monstrosity" sweep found
 * every light kit's debris hovering up to a third of a metre in the air): its lowest point `sink` metres into it.
 */
function groundOn<T extends THREE.BufferGeometry>(geo: T, sink: number): T {
  geo.computeBoundingBox();
  return geo.translate(0, -(geo.boundingBox?.min.y ?? 0) - sink, 0);
}

function debris(
  meta: Pick<DestructibleBuildingType, 'hw' | 'hl' | 'h'>,
  pal: Palette,
  rng: Rng,
  material: DebrisMaterial = 'wood',
): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  const [base, trim, dark] = pal;
  const count = material === 'canvas' ? 11 : 15;
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2, radius = Math.sqrt(rng()) * Math.max(meta.hw, meta.hl) * 0.82;
    const long = 0.55 + rng() * (material === 'canvas' ? 1.8 : 2.6);
    const piece = material === 'canvas'
      ? slab(long, 0.045, 0.45 + rng() * 0.8)
      : box(0.16 + rng() * 0.22, 0.08 + rng() * 0.10, long);
    // (lying nearly flat on the ground, not hovering: the tilt and the height draws keep their seats in the stream)
    piece.rotateY(a + rng()); piece.rotateX((rng() - 0.5) * 0.08);
    const lift = rng();
    groundOn(piece.translate(Math.cos(a) * radius, 0, Math.sin(a) * radius), 0.01 + lift * 0.025);
    colored(out, piece, i % 4 === 0 ? trim : base, rng, 0.14);
  }
  // Recognizable collapsed roof sheet and surviving stove/utility block.
  const roof = slab(meta.hw * 1.35, 0.08, meta.hl * 0.95);
  roof.rotateY((rng() - 0.5) * 0.8); roof.rotateX(0.12 + rng() * 0.18);
  colored(out, groundOn(roof.translate(meta.hw * 0.18, 0, -meta.hl * 0.08), 0.02), dark, rng, 0.12);
  // Building-scale persistent wreckage: collapsed wall leaves, a snapped
  // frame and a buckled service panel keep the broken state recognizable as
  // the exact structure that stood here instead of a generic debris sprinkle.
  const panelColor = material === 'metal' ? trim : base;
  for (const side of [-1, 1]) {
    const panel = slab(meta.hw * 1.15, 0.09, Math.min(meta.h * 0.46, meta.hl * 1.20));
    panel.rotateY(side * (0.34 + rng() * 0.18));
    panel.rotateX(0.08 + rng() * 0.14);
    colored(out, groundOn(panel.translate(side * meta.hw * 0.28, 0, side * meta.hl * 0.22), 0.02),
      panelColor, rng, 0.11);
  }
  const frameH = Math.min(1.55, meta.h * 0.30);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const post = box(0.16, frameH * (0.65 + rng() * 0.35), 0.16);
    post.rotateZ((rng() - 0.5) * 0.22);
    colored(out, groundOn(post.translate(sx * meta.hw * 0.64, 0, sz * meta.hl * 0.58), 0.06),
      dark, rng, 0.10);
  }
  const service = box(0.12, 0.62, 0.86);
  service.rotateZ(Math.PI / 2 - 0.16);
  colored(out, groundOn(service.translate(-meta.hw * 0.42, 0, meta.hl * 0.28), 0.02), dark, rng, 0.08);
  return merge(out.map(ensureWorldNightEmissionMask));
}

function makeFieldHut(rng: Rng): THREE.BufferGeometry {
  const out = gableLight({ w: 4.2, d: 5.6, wallH: 2.45, roofH: 1.35, pal: PAL.timber, porch: 1.1, chimney: true }, rng);
  colored(out, mbox(1.4, 0.75, 0.55).translate(-1.15, 0.4, 3.15), PAL.paleWood[1], rng);
  return mergeConnectedStructure('fieldhut', out);
}

function makeLeanTo(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.paleWood;
  const roofAngle = 0.18;
  const roofCenterY = 2.75;
  const roofBottomOffset = 0.07;
  for (const x of [-2.4, 2.4]) for (const z of [-2.0, 2.0]) {
    // The roof falls toward +Z. Cut each upright to its local underside so
    // the back posts carry the high edge and the front posts do not pierce it.
    const postH = roofCenterY - Math.tan(roofAngle) * z - roofBottomOffset;
    colored(out, mbox(0.16, postH, 0.16).translate(x, postH / 2, z), p[2], rng);
  }
  colored(out, mbox(5.2, 2.3, 0.18).translate(0, 1.15, -2.05), p[0], rng);
  const roof = pitchSkillionRoof(mroof(5.8, 0.12, 5.0), 'z', 1, roofAngle);
  colored(out, roof.translate(0, roofCenterY, 0), p[1], rng);
  for (let i = 0; i < 3; i++) colored(out, mbox(1.1, 0.85, 0.8).translate(-1.5 + i * 1.45, 0.43, -1.45), p[0], rng);
  return mergeConnectedStructure('leanto', out);
}

function makeHuntingBlind(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.timber, y = 3.1;
  for (const x of [-1.15, 1.15]) for (const z of [-1.15, 1.15]) colored(out, mbox(0.16, y, 0.16).translate(x, y / 2, z), p[2], rng);
  colored(out, mbox(2.8, 2.2, 2.8).translate(0, y + 1.1, 0), p[0], rng);
  colored(out, pitchRoofPlane(mroof(3.2, 0.12, 3.3), 'x', -1, 0.10, 'skillion')
    .translate(0, y + 2.3, 0), p[1], rng);
  for (const side of [-1, 1]) colored(out, mbox(0.08, 0.45, 1.5).translate(side * 1.43, y + 1.35, 0), p[2], rng);
  for (let i = 0; i < 6; i++) colored(out, mbox(0.75, 0.08, 0.12).translate(1.7, 0.35 + i * 0.45, 1.15), p[1], rng);
  return mergeConnectedStructure('huntingblind', out);
}

function makeFisherShack(rng: Rng): THREE.BufferGeometry {
  const out = gableLight({ w: 4.8, d: 6.2, wallH: 2.7, roofH: 1.45, pal: PAL.nordic, porch: 1.5, raised: 0.45 }, rng);
  for (const x of [-1.8, 0, 1.8]) {
    colored(out, mbox(0.10, 2.2, 0.10).translate(x, 1.1, -3.65), PAL.nordic[2], rng);
    // The drying rack used to stand half a metre behind the shack with no
    // join. Tie every upright back into the rear wall with a real bearer.
    colored(out, mbox(0.10, 0.10, 0.66).translate(x, 1.1, -3.34), PAL.nordic[2], _detailRng);
  }
  colored(out, mbox(4.0, 0.08, 0.08).translate(0, 2.15, -3.65), PAL.nordic[1], rng);
  return mergeConnectedStructure('fishershack', out);
}

function makeSaunaHut(rng: Rng): THREE.BufferGeometry {
  const out = gableLight({ w: 4.6, d: 5.0, wallH: 2.5, roofH: 1.65, pal: PAL.nordic, chimney: true, windows: 1 }, rng);
  for (let y = 0.45; y < 2.4; y += 0.38) colored(out, mbox(4.75, 0.10, 0.12).translate(0, y, 2.56), PAL.nordic[1], rng);
  colored(out, mbox(1.2, 0.28, 1.2).translate(1.3, 0.14, 3.1), PAL.nordic[2], rng);
  return mergeConnectedStructure('saunahut', out);
}

function makeAlpineRefuge(rng: Rng): THREE.BufferGeometry {
  const out = gableLight({ w: 6.0, d: 7.0, wallH: 2.8, roofH: 2.7, pal: PAL.nordic, porch: 1.0, chimney: true }, rng);
  for (const x of [-2.3, -0.8, 0.8, 2.3]) colored(out, mbox(0.12, 0.9, 0.12).translate(x, 3.25, 3.85), PAL.nordic[1], rng);
  colored(out, mbox(5.4, 0.12, 0.15).translate(0, 3.7, 3.85), PAL.nordic[2], rng);
  return mergeConnectedStructure('alpinerefuge', out);
}

function makeStiltHouse(rng: Rng): THREE.BufferGeometry {
  const out = gableLight({ w: 5.6, d: 7.2, wallH: 2.7, roofH: 1.8, pal: PAL.paleWood, porch: 1.3, raised: 2.0 }, rng);
  for (let i = 0; i < 6; i++) colored(out, mbox(1.0, 0.10, 0.18).translate(3.0, 0.35 + i * 0.34, 2.6 + i * 0.22), PAL.paleWood[1], rng);
  // (the stringer rises with the treads to the porch: it was tilted the other way, crossing them)
  colored(out, mbox(0.12, 2.6, 0.12).rotateX(0.58).translate(3.0, 1.16, 3.15), PAL.paleWood[2], rng);
  return mergeConnectedStructure('stilthouse', out);
}

function makeLonghouse(rng: Rng): THREE.BufferGeometry {
  const out = gableLight({ w: 6.8, d: 12.8, wallH: 2.8, roofH: 3.7, pal: PAL.timber, windows: 3 }, rng);
  for (const z of [-4.3, -1.4, 1.4, 4.3]) for (const side of [-1, 1]) colored(out, mbox(0.12, 2.2, 0.12).translate(side * 3.46, 1.1, z), PAL.timber[1], rng);
  const ridge = cylinder(0.18, 0.18, 13.6, 7); ridge.rotateX(Math.PI / 2); colored(out, ridge.translate(0, 6.55, 0), PAL.timber[2], rng);
  return mergeConnectedStructure('longhouse', out);
}

function makeDesertTent(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.desert, w = 5.2, d = 7.6, h = 2.8;
  const shape = new THREE.Shape(); shape.moveTo(-w / 2, 0); shape.lineTo(0, h); shape.lineTo(w / 2, 0); shape.closePath();
  const tent = new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false }); tent.translate(0, 0, -d / 2);
  colored(out, tent, p[0], rng, 0.12);
  for (const z of [-d / 2 - 0.15, d / 2 + 0.15]) colored(out, mbox(0.12, h + 0.6, 0.12).translate(0, (h + 0.6) / 2, z), p[2], rng);
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) {
    const rope = mbox(0.035, 0.035, 2.0); rope.rotateX(0.72); rope.rotateY(x > 0 ? 0.25 : -0.25);
    colored(out, rope.translate(x * 1.1, 0.65, z * 1.08), p[2], rng);
  }
  colored(out, mslab(3.8, 0.05, 2.2).translate(0, 0.06, d / 2 + 1.2), p[1], rng);
  return mergeConnectedStructure('deserttent', out);
}

function makeCommandTent(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.khaki, w = 6.2, d = 8.2, wall = 1.15, roof = 2.35;
  colored(out, mbox(w, wall, d).translate(0, wall / 2, 0), p[0], rng);
  colored(out, gable(w, roof, d).translate(0, wall, 0), p[1], rng);
  for (const z of [-3.0, 0, 3.0]) colored(out, mbox(0.10, wall + roof + 0.3, 0.10).translate(0, (wall + roof) / 2, z), p[2], rng);
  colored(out, mbox(2.4, 0.9, 0.9).translate(-1.55, 0.45, 4.25), PAL.timber[0], rng);
  colored(out, mbox(0.10, 5.2, 0.10).translate(2.8, 2.6, -3.6), p[2], rng);
  colored(out, mbox(1.8, 0.06, 0.06).rotateZ(-0.22).translate(3.0, 5.0, -3.6), p[2], rng);
  return mergeConnectedStructure('commandtent', out);
}

function makeFieldHospital(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.canvas;
  for (const x of [-2.7, 2.7]) {
    colored(out, mbox(4.5, 1.05, 8.8).translate(x, 0.53, 0), p[0], rng);
    colored(out, gable(4.5, 2.0, 8.8).translate(x, 1.05, 0), p[1], rng);
    colored(out, mbox(0.10, 3.3, 0.10).translate(x, 1.65, 0), p[2], rng);
  }
  // the red-cross board on its pole at the wards' entrance (the looks lane, 2026-10-13: it hung in the air between the
  // wards; the same parts and draws, stood up, the pole painted without a draw)
  colored(out, mslab(1.1, 0.06, 1.1).rotateX(Math.PI / 2).translate(0.75, 2.0, 4.55), 0xd8d0ba, rng);
  colored(out, mbox(0.22, 0.05, 0.82).rotateX(Math.PI / 2).translate(0.75, 2.0, 4.59), 0x7b2c28, rng, 0.02);
  colored(out, mbox(0.82, 0.05, 0.22).rotateX(Math.PI / 2).translate(0.75, 2.0, 4.6), 0x7b2c28, rng, 0.02);
  colored(out, mbox(0.08, 2.5, 0.08).translate(0.75, 1.25, 4.49), PAL.timber[2], _detailRng, 0);
  for (let i = 0; i < 4; i++) colored(out, mbox(1.65, 0.14, 0.62).translate(-2.7 + (i % 2) * 5.4, 0.48, -2.8 + ((i / 2) | 0) * 5.6), PAL.steel[1], rng);
  // (the looks lane, 2026-10-13: the wards' members, painted without a draw) the uprights between the canvas bays, the
  // eave lines, the guy ropes to their pegs, the duckboard walk between the wards, the stretchers on their trestles
  const r = _detailRng;
  for (const x of [-2.7, 2.7]) {
    for (const z of [-4.4, -2.2, 0, 2.2, 4.4]) for (const sgn of [-1, 1]) {
      colored(out, mbox(0.07, 1.1, 0.07).translate(x + sgn * 2.27, 0.55, z), p[2], r, 0);
      colored(out, mbeam([x + sgn * 2.3, 1.05, z], [x + sgn * 2.95, 0.04, z], 0.02, 0.02), 0xb0a68a, r, 0);
    }
    for (const sgn of [-1, 1]) colored(out, mbox(0.04, 0.05, 8.8).translate(x + sgn * 2.27, 1.07, 0), p[2], r, 0);
    // the ridge's guys from the gable ends out to their pegs
    for (const zs of [-1, 1]) {
      colored(out, mbeam([x, 2.85, zs * 4.4], [x, 0.04, zs * 5.6], 0.02, 0.02), 0xb0a68a, r, 0);
      colored(out, mbox(0.05, 0.22, 0.05).translate(x, 0.1, zs * 5.6), p[2], r, 0);
    }
  }
  for (let z = -4.0; z <= 4.0; z += 0.4) colored(out, mbox(0.85, 0.04, 0.3).translate(0, 0.02, z), PAL.timber[1], r, 0);
  for (const [x, z] of [[-3.6, 3.4], [3.6, -3.4]] as const) {
    colored(out, mbox(0.6, 0.05, 1.9).translate(x, 0.62, z), 0x5c6348, r, 0);
    for (const dz of [-0.75, 0.75]) colored(out, mbox(0.55, 0.6, 0.06).translate(x, 0.3, z + dz), PAL.timber[2], r, 0);
  }
  tagParts(null);
  return mergeConnectedStructure('fieldhospital', out);
}

/**
 * The field hospital (props #1, the huts' r2 round, 2026-10-14; the r2 standard read its wards as two canvas blocks under
 * two prisms, 98 % box-only): two ward tents either side of a duckboard walk, each a frame tent — its wall cloth a bay
 * between each pair of uprights, its hem flared over the pegs; its gables in cloth, the back
 * one closed and the front one parted at the door with its flaps rolled up, a white field and a red cross over the door;
 * the roof's cloth on the ridge pole and its two poles, sagging a bay at a time; the guys from the ridge to their
 * pegs, the cots inside, the stretchers on their trestles, and the red-cross board on its pole at the walk's head.
 */
function makeFieldHospitalCraft(rng: Rng, style?: TentStyle): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = style?.canvas ?? PAL.canvas, t = PAL.timber, r = rng;
  const un = style?.mark === 'un';
  const w = 4.5, d = 8.8, wall = 1.05, rise = 2.0, bays = 4, bay = d / bays, rope = 0xb0a68a, red = 0x7b2c28, white = 0xd8d0ba;
  const dark = 0x2c2a24;
  // (dome-detail-275) the roof's tapes and valances are drawn and no collision part
  const uncollided = <T extends THREE.BufferGeometry>(geo: T): T => { geo.userData.noCollision = true; return geo; };
  for (const X of [-2.7, 2.7]) {
    const so = Math.sign(X);
    // the wall cloth, a length over two bays, the uprights outside it at every bay line
    for (const side of [-1, 1]) {
      tagParts('wall', `wall|${X}|${side}`);
      for (let k = 0; k < 2; k++) {
        const z = -d / 2 + (k + 0.5) * d / 2;
        colored(out, canvasBay(d / 2 - 0.03, wall).rotateY(Math.PI / 2).translate(X + side * (w / 2 - 0.02), 0, z), k % 2 ? p[0] : p[1], r, 0.04);
      }
      for (let k = 0; k <= bays; k++) colored(out, box(0.07, wall + 0.05, 0.07).translate(X + side * (w / 2 + 0.02), (wall + 0.05) / 2, -d / 2 + k * bay), p[2], r, 0.03);
    }
    // the gables: the back closed to the ground, the front parted at the door, its flaps rolled up beside it
    // (each end its own piece of the wreck: one body over the ward's length lay down on its side with its gables up)
    for (const zs of [-1, 1]) {
      tagParts('wall', `end|${X}|${zs}`);
      colored(out, canvasGable(w, rise).translate(X, wall, zs * (d / 2 - 0.02)), p[1], r, 0.04);
    }
    tagParts('wall', `end|${X}|-1`);
    colored(out, canvasBay(w, wall).translate(X, 0, -d / 2 + 0.02), p[0], r, 0.04);
    tagParts('wall', `end|${X}|1`);
    for (const sgn of [-1, 1]) colored(out, canvasBay(w / 2 - 0.6, wall).translate(X + sgn * (w / 4 + 0.3), 0, d / 2 - 0.02), p[0], r, 0.04);
    colored(out, box(1.1, wall + rise * 0.5, 0.02).translate(X, (wall + rise * 0.5) / 2, d / 2 - 0.06), dark, r, 0.02);
    for (const sgn of [-1, 1]) colored(out, cylinder(0.09, 0.09, wall + rise * 0.4, 6).translate(X + sgn * 0.62, (wall + rise * 0.4) / 2 + 0.05, d / 2 + 0.03), p[0], r, 0.04);
    // the roof: the cloth over the ridge pole and its two poles, a sheet a slope, sagging between the bay lines the
    // uprights pull taut (the desert tent's clothPanel); the white field and the red cross on the front gable
    const ridgeY = wall + rise + 0.05, eaveX = w / 2 + 0.15, eaveY = wall - 0.13, z0 = -d / 2 - 0.1, z1 = d / 2 + 0.1;
    for (const side of [-1, 1]) {
      tagParts('roof', `roof|${X}|${side}`);
      colored(out, clothPanel([X + side * eaveX, eaveY, z0], [X, ridgeY, z0], [X, ridgeY, z1], [X + side * eaveX, eaveY, z1], 2, 3 * bays, 0.09, [0, -1, 0], bays),
        side > 0 ? p[1] : p[0], r, 0.012);
    }
    if (un) {
      // (the r2 sweep, 2026-10-16: the letters on the gable read as dark plates) the UN's letters in black on the ward's
      // outer roof slope, where UNPROFOR painted them for the air: the U's stems and foot, the N's stems and diagonal, each
      // stroke laid on the cloth in short lengths that follow its sag
      tagParts('roof', `roof|${X}|${so}`);
      const a0 = [X + so * eaveX, eaveY, z0], a1 = [X, ridgeY, z0], b1 = [X, ridgeY, z1], b0 = [X + so * eaveX, eaveY, z1];
      const slope = Math.atan2(ridgeY - eaveY, eaveX), nrm = new THREE.Vector3(so * Math.sin(slope), Math.cos(slope), 0);
      const onCloth = (u: number, v: number): THREE.Vector3 => {
        const sag = 0.09 * Math.sin(Math.PI * u) * (0.35 + 0.65 * Math.abs(Math.sin(Math.PI * v * bays)));
        const q = (k: number) => (1 - v) * ((1 - u) * a0[k] + u * a1[k]) + v * ((1 - u) * b0[k] + u * b1[k]);
        return new THREE.Vector3(q(0), q(1) - sag, q(2)).addScaledVector(nrm, 0.012);
      };
      // a stroke from (u0, s0) to (u1, s1) on the slope (u up it, s along the ward to the right of one who faces the
      // slope, so the letters read UN from either side), `n` lengths, 0.15 m wide
      const span = z1 - z0, ink = 0x1e1e1e;
      const stroke = (u0: number, sa: number, u1: number, sb: number, n: number): void => {
        const za = -so * sa, zb = -so * sb;
        for (let k = 0; k < n; k++) {
          const p0 = onCloth(u0 + (u1 - u0) * k / n, (za + (zb - za) * k / n - z0) / span);
          const p1 = onCloth(u0 + (u1 - u0) * (k + 1) / n, (za + (zb - za) * (k + 1) / n - z0) / span);
          const dir = p1.clone().sub(p0), len = dir.length();
          dir.normalize();
          const across = new THREE.Vector3().crossVectors(dir, nrm).normalize(), up = new THREE.Vector3().crossVectors(across, dir);
          const seg = box(len + 0.02, 0.012, 0.15).applyMatrix4(new THREE.Matrix4().makeBasis(dir, up, across));
          colored(out, seg.translate((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, (p0.z + p1.z) / 2), ink, r, 0.02);
        }
      };
      const ua = 0.3, ub = 0.68;
      stroke(ua, -1.0, ub, -1.0, 2); stroke(ua, -0.35, ub, -0.35, 2); stroke(ua, -0.98, ua, -0.37, 2);
      stroke(ua, 0.35, ub, 0.35, 2); stroke(ua, 1.0, ub, 1.0, 2); stroke(ub, 0.37, ua, 0.98, 3);
    }
    // (dome-detail-275) the roof's own make: the webbing tapes over each slope at the inner bay lines, where the uprights
    // pull the cloth taut, and the valance hanging along each eave; on the outer slope of a marked ward (the fly's, where
    // it has one) the red cross in its white field, laid out for the air as the field hospitals painted them. Each on the
    // cloth's own sag (clothPatch); the valance and the tapes drawn, no collision part
    const hsRoof = style?.hospital ?? {};
    for (const side of [-1, 1]) {
      tagParts('roof', `roof|${X}|${side}`);
      const panel: ClothCorners = [[X + side * eaveX, eaveY, z0], [X, ridgeY, z0], [X, ridgeY, z1], [X + side * eaveX, eaveY, z1]];
      if (!hsRoof.fly) for (let k = 1; k < bays; k++) {
        const v = k / bays, hw = 0.04 / (z1 - z0);
        uncollided(colored(out, clothPatch(...panel, 2, 3 * bays, 0.09, [0, -1, 0], bays, [0.02, 0.98, v - hw, v + hw], 2, 1, 0.02, [0, 1, 0]), toneOf(p[1], 0.8), r, 0.02));
      }
      uncollided(colored(out, box(0.03, 0.2, z1 - z0).translate(X + side * (eaveX + 0.015), eaveY - 0.08, 0), side > 0 ? p[1] : p[0], r, 0.03));
      if (un || side !== so) continue;
      // the field 2 m square and the cross 1.6 m over it, centred on the slope
      const fly = !!hsRoof.fly, on: ClothCorners = fly ? [[X + side * (eaveX + 0.18), eaveY + 0.16, z0 - 0.05], [X, ridgeY + 0.26, z0 - 0.05],
        [X, ridgeY + 0.26, z1 + 0.05], [X + side * (eaveX + 0.18), eaveY + 0.16, z1 + 0.05]] : panel;
      const slopeL = Math.hypot(on[0][0] - on[1][0], on[0][1] - on[1][1]), span = on[2][2] - on[1][2];
      const cu = (m: number): [number, number] => [0.5 - m / 2 / slopeL, 0.5 + m / 2 / slopeL], cv = (m: number): [number, number] => [0.5 - m / 2 / span, 0.5 + m / 2 / span];
      const sheet = (u: [number, number], v: [number, number], nu: number, nv: number, lift: number, col: number) => colored(out,
        clothPatch(...on, 2, (fly ? 2 : 3) * bays, fly ? 0.07 : 0.09, [0, -1, 0], bays, [u[0], u[1], v[0], v[1]], nu, nv, lift, [0, 1, 0]), col, r, 0.02);
      sheet(cu(2.0), cv(2.0), 4, 4, 0.03, white);
      sheet(cu(1.6), cv(0.5), 4, 1, 0.04, red);
      sheet(cu(0.5), cv(1.6), 1, 4, 0.045, red);
    }
    tagParts('wall', `end|${X}|1`);
    if (!un) {
      // the white field and its red cross one painted panel: the bars, the quarters and the borders edge to edge
      const q = 0.31, l = 0.23, b = 0.065, yc = wall + rise * 0.66, zc = d / 2 - 0.02 + 0.07;
      const cells: Array<[number, number, number, number, number]> = [
        [-q, q, l, q, white], [-q, q, -q, -l, white], [-q, -l, -l, l, white], [l, q, -l, l, white],
        [-l, -b, b, l, white], [b, l, b, l, white], [-l, -b, -l, -b, white], [b, l, -l, -b, white],
        [-b, b, -l, l, red], [-l, -b, -b, b, red], [b, l, -b, b, red]];
      for (const [x0, x1, y0, y1, col] of cells) colored(out, box(x1 - x0, y1 - y0, 0.02).translate(X + (x0 + x1) / 2, yc + (y0 + y1) / 2, zc), col, r, 0.02);
    }
    tagParts('purlin', `ridge|${X}`, 'timber');
    colored(out, mbox(0.1, 0.1, d + 0.3).translate(X, wall + rise, 0), p[2], r, 0.03);
    for (const zs of [-1, 1]) {
      tagParts('post', `pole|${X}|${zs}`, 'timber');
      colored(out, box(0.085, wall + rise, 0.085).translate(X, (wall + rise) / 2, zs * (d / 2 - 0.06)), p[2], r, 0.03);
    }
    // the guys from the ridge at each gable to their pegs (the eaves are held by the uprights: a guy a bay line put the
    // wards' lowest collision band past its 512 projected triangles into the raster)
    for (const zs of [-1, 1]) {
      tagParts('wall', `end|${X}|${zs}`);
      colored(out, mbeam([X, wall + rise, zs * (d / 2 + 0.1)], [X, 0.04, zs * (d / 2 + 0.7)], 0.02, 0.02), rope, r, 0.03);
      colored(out, box(0.05, 0.22, 0.05).translate(X, 0.1, zs * (d / 2 + 0.7)), t[2], r, 0.03);
    }
    const hs = style?.hospital ?? {};
    // (the triage round, 2026-10-16: the kits' extras broke their collision bands' certification) the stones on the skirt,
    // the snow and the bund along the wall's foot, the stoves and the door shades and jars are dressing: drawn, no
    // collision part (the wards' cloth and poles collide as before)
    const dressed = <T extends THREE.BufferGeometry>(geo: T): T => { geo.userData.noCollision = true; return geo; };
    if (hs.fly) {
      // the fly: a second roof of canvas over the ward on spacers off its ridge pole, oversailing its eaves
      tagParts('roof', `fly|${X}`);
      for (const side of [-1, 1]) {
        colored(out, clothPanel([X + side * (eaveX + 0.18), eaveY + 0.16, z0 - 0.05], [X, ridgeY + 0.26, z0 - 0.05], [X, ridgeY + 0.26, z1 + 0.05],
          [X + side * (eaveX + 0.18), eaveY + 0.16, z1 + 0.05], 2, 2 * bays, 0.07, [0, -1, 0], bays), side > 0 ? p[0] : p[1], r, 0.012);
      }
      for (const z of [-d / 2 + 0.3, 0, d / 2 - 0.3]) colored(out, box(0.06, 0.24, 0.06).translate(X, ridgeY + 0.13, z), p[2], r, 0.03);
    }
    if (hs.stoves) {
      // a stove a half-ward, its pipe up through the roof cloth to its cap
      tagParts('fitting', `stoves|${X}`, 'metal');
      for (const z of [-2.2, 2.2]) {
        const sx = X - so * 1.0, roofY = ridgeY - (ridgeY - eaveY) * (1.0 / eaveX);
        dressed(colored(out, mbox(0.5, 0.45, 0.6).translate(sx, 0.225, z), 0x2e2e2c, r, 0.03));
        dressed(colored(out, cylinder(0.06, 0.06, roofY + 0.75 - 0.45, 6).translate(sx, 0.45 + (roofY + 0.75 - 0.45) / 2, z), 0x3a3a38, r, 0.03));
        dressed(colored(out, cylinder(0.15, 0.15, 0.03, 8).translate(sx, roofY + 0.02, z), 0x8a8478, r, 0.03));
        dressed(colored(out, cylinder(0.12, 0.08, 0.08, 6).translate(sx, roofY + 0.79, z), 0x3a3a38, r, 0.03));
      }
    }
    if (hs.foot) {
      // along the outer long wall's foot (the inner one keeps the walk clear): the snow banked to it, the stones
      // weighting its skirt, or the earth bund
      tagParts('slab', `foot|${X}`, hs.foot === 'stones' ? 'stone' : 'earth');
      for (const side of [so]) {
        const xw = X + side * (w / 2 - 0.02);
        if (hs.foot === 'stones') {
          for (let k = 0; k < 9; k++) {
            const sz = k % 3 === 0 ? 0.36 : k % 3 === 1 ? 0.3 : 0.26;
            dressed(colored(out, mbox(sz, sz * 0.62, sz * 1.15, 0.04).translate(xw + side * (sz / 2 + 0.04), sz * 0.31 - 0.02, -d / 2 + 0.5 + k * (d - 1.0) / 8), k % 2 ? 0x7a7670 : 0x8a857c, r, 0.08));
          }
          continue;
        }
        const base = 0.4, ht = hs.foot === 'snow' ? 0.46 : 0.3;
        const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(side * base, 0), new THREE.Vector2(side * base * 0.35, ht * 0.7), new THREE.Vector2(0, ht)]);
        const berm = new THREE.ExtrudeGeometry(side > 0 ? shape : new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0, ht), new THREE.Vector2(side * base * 0.35, ht * 0.7), new THREE.Vector2(side * base, 0)]),
          { depth: d - 0.3, bevelEnabled: false });
        dressed(colored(out, scaleUV(berm, 0.5, 0.5).translate(xw, -0.02, -(d - 0.3) / 2), hs.foot === 'snow' ? 0xe8ecef : 0x6e5a42, r, 0.05));
      }
    }
    if (hs.shade) {
      // over the door a shade of nipa thatch on two bamboo poles, and the ward's water jars by it
      tagParts('fitting', `shade|${X}`, 'timber');
      for (const sx of [-0.85, 0.85]) dressed(colored(out, cylinder(0.045, 0.05, 2.15, 6).translate(X + sx, 1.075, d / 2 + 0.55), 0x9a8656, r, 0.05));
      const thatch = mbox(2.0, 0.09, 0.85, 0.03);
      thatch.rotateX(0.18);
      dressed(colored(out, thatch.translate(X, 2.12, d / 2 + 0.2), 0x7a6c48, r, 0.08));
      for (const sx of [-1.35, 1.35]) dressed(colored(out, cylinder(0.24, 0.3, 0.62, 8).translate(X + sx, 0.31, d / 2 + 0.3), 0x6a4a32, r, 0.05));
    }
    // the cots down the ward, seen through the door
    tagParts('fitting', `cots|${X}`, 'metal');
    for (const z of [-2.2, 1.0]) {
      colored(out, mbox(0.7, 0.12, 1.85).translate(X - so * 1.35, 0.42, z), PAL.steel[1], r, 0.03);
      colored(out, box(0.6, 0.36, 0.05).translate(X - so * 1.35, 0.18, z), PAL.steel[2], r, 0.03);
    }
  }
  // the duckboard walk between the wards: its two bearers and the slats
  tagParts('slab', 'walk', 'plank');
  for (const x of [-0.32, 0.32]) colored(out, box(0.08, 0.05, 8.4).translate(x, 0.025, 0), t[2], r, 0.03);
  for (let k = 0; k < 10; k++) colored(out, box(0.85, 0.03, 0.42).translate(0, 0.065, -4.0 + k * 8.0 / 9), t[1], r, 0.04);
  // the stretchers on their trestles
  for (const [x, z] of [[-0.05, 3.2], [0.05, -3.0]] as const) {
    tagParts('fitting', `stretcher|${z}`, 'canvas');
    colored(out, mbox(0.6, 0.05, 1.9).translate(x, 0.62, z), 0x5c6348, r, 0.03);
    for (const dz of [-0.75, 0.75]) colored(out, mbox(0.55, 0.6, 0.06).translate(x, 0.3, z + dz), t[2], r, 0.03);
  }
  // the red-cross board on its pole at the head of the walk
  tagParts('post', 'board', 'timber');
  colored(out, box(0.08, 2.5, 0.08).translate(0.75, 1.25, 4.49), t[2], r, 0.03);
  // (the r2 sweep: the red cross stood on the board as two dark plates) the board painted, its cross and its white field
  // one face: the red bars and the white quarters and borders laid edge to edge in the board's thickness
  const cells: Array<[number, number, number, number, number]> = [
    [-0.55, 0.55, 0.41, 0.55, white], [-0.55, 0.55, -0.55, -0.41, white], [-0.55, -0.41, -0.41, 0.41, white], [0.41, 0.55, -0.41, 0.41, white],
    [-0.41, -0.11, 0.11, 0.41, white], [0.11, 0.41, 0.11, 0.41, white], [-0.41, -0.11, -0.41, -0.11, white], [0.11, 0.41, -0.41, -0.11, white],
    [-0.11, 0.11, -0.41, 0.41, red], [-0.41, -0.11, -0.11, 0.11, red], [0.11, 0.41, -0.11, 0.11, red]];
  for (const [x0, x1, y0, y1, col] of cells) colored(out, box(x1 - x0, y1 - y0, 0.06).translate(0.75 + (x0 + x1) / 2, 2.0 + (y0 + y1) / 2, 4.55), col, r, 0.02);
  tagParts(null);
  return mergeConnectedStructure('fieldhospital', out);
}

function makeGuardPost(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.steel, y0 = 1.2;
  colored(out, mbox(3.2, 2.6, 3.2).translate(0, y0 + 1.3, 0), p[0], rng);
  for (const side of [-1, 1]) {
    colored(out, markWorldAperture(box(2.2, 0.65, 0.08), [0, 0, side])
      .translate(0, y0 + 1.65, side * 1.64), 0x73909a, rng);
    colored(out, markWorldAperture(box(0.08, 0.65, 2.2), [side, 0, 0])
      .translate(side * 1.64, y0 + 1.65, 0), 0x73909a, rng);
  }
  colored(out, mslab(3.9, 0.16, 3.9).translate(0, y0 + 2.72, 0), p[2], rng);
  for (const x of [-1.2, 1.2]) for (const z of [-1.2, 1.2]) colored(out, mbox(0.18, y0, 0.18).translate(x, y0 / 2, z), p[2], rng);
  for (let i = 0; i < 5; i++) colored(out, mbox(0.65, 0.08, 0.10).translate(1.7, 0.25 + i * 0.35, 1.3), p[1], rng);
  return mergeConnectedStructure('guardpost', out);
}

function makeMotorPool(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.steel, w = 9.0, d = 11.5;
  const roofAngle = 0.11;
  const roofCenterY = 3.9;
  const roofBottomOffset = 0.09;
  for (const x of [-w / 2, 0, w / 2]) for (const z of [-d / 2, d / 2]) {
    // The +X edge is high. Match every column to the pitched underside;
    // fixed 3.8 m columns previously floated on one side and clipped on the other.
    const postH = roofCenterY + Math.tan(roofAngle) * x - roofBottomOffset;
    colored(out, mbox(0.22, postH, 0.22).translate(x, postH / 2, z), p[2], rng);
  }
  const roof = pitchRoofPlane(mroof(w + 0.8, 0.16, d + 0.8), 'x', -1, roofAngle, 'skillion');
  colored(out, roof.translate(0, roofCenterY, 0), p[0], rng);
  colored(out, mbox(2.0, 0.25, 7.0).translate(0, 0.05, 0), p[2], rng);
  for (const x of [-3.1, 3.1]) for (const z of [-3.7, 0, 3.7]) colored(out, cylinder(0.38, 0.38, 0.85, 10).translate(x, 0.43, z), p[1], rng);
  colored(out, mbox(2.5, 1.0, 0.7).translate(-3.0, 0.5, -4.8), PAL.timber[0], rng);
  return mergeConnectedStructure('motorpool', out);
}

/** An arch shell whose side-wall UVs run the sheet's ribs across the hut's length (the caps keep theirs vertical). */
function archShellSheet(w: number, h: number, d: number): THREE.ExtrudeGeometry {
  const geo = archShell(w, h, d);
  const sides = geo.groups.find((group) => group.materialIndex === 1);
  const uv = geo.attributes.uv;
  if (sides) {
    for (let i = sides.start; i < sides.start + sides.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
  }
  geo.clearGroups();
  return geo;
}

function makeQuonsetHut(rng: Rng): THREE.BufferGeometry {
  // Round 75: the ribs cross the length like bent sheets, a framed personnel door, a stovepipe through the
  // shell, a base skirt, a threshold plate and rear windows — the same footprint and reserve as before.
  const out: THREE.BufferGeometry[] = [], p = PAL.steel, w = 6.8, d = 11.5, h = 3.8;
  const shell = colored(out, archShellSheet(w, h, d), p[0], rng, 0.10);
  for (let z = -d / 2 + 0.8; z < d / 2; z += 1.15) {
    const rib = archShell(w + 0.12, h + 0.08, 0.08); rib.translate(0, 0, z); colored(out, rib, p[1], rng, 0.04);
  }
  colored(out, mbox(3.5, 3.0, 0.10).translate(0, 1.5, d / 2 + 0.06), p[2], rng);
  for (const x of [-2.2, 2.2]) colored(out, markWorldAperture(box(0.65, 0.9, 0.08), [0, 0, 1])
    .translate(x, 1.9, d / 2 + 0.12), 0x6f8790, rng);
  // The parts below are new to the kit's stream: their paint draws come from a stream forked off the shell's first
  // vertex value, so every later pool (the wall modules' terrain-fitted jitter among them) keeps its draws.
  const local = forkedRng(shell.attributes.color.getX(0));
  for (const x of [-1.85, 1.85]) colored(out, mbox(0.16, 3.15, 0.14).translate(x, 1.575, d / 2 + 0.09), p[2], local, 0.03);
  colored(out, mbox(3.9, 0.16, 0.14).translate(0, 3.12, d / 2 + 0.09), p[2], local, 0.03);
  colored(out, mbox(1.0, 2.1, 0.06).translate(-0.6, 1.05, d / 2 + 0.14), 0x4a5054, local, 0.03); // the wicket door
  for (const x of [-1.6, 1.6]) colored(out, markWorldAperture(box(0.65, 0.7, 0.08), [0, 0, -1])
    .translate(x, 2.0, -d / 2 - 0.04), 0x6f8790, local);
  for (const side of [-1, 1]) colored(out, mbox(0.08, 0.34, d - 0.1).translate(side * (w / 2 - 0.02), 0.17, 0), p[2], local, 0.03);
  colored(out, mslab(3.6, 0.10, 0.9).translate(0, 0.05, d / 2 + 0.5), 0x6f7275, local, 0.03); // threshold plate
  const flueX = 1.5, flueZ = -d * 0.28;
  const shellY = Math.sin(Math.acos(flueX / (w / 2))) * (h - 0.12);
  colored(out, cylinder(0.09, 0.09, 0.8, 8).translate(flueX, shellY + 0.2, flueZ), p[2], local, 0.03); // stovepipe, top under the meta height
  colored(out, cylinder(0.16, 0.16, 0.12, 8).translate(flueX, shellY + 0.64, flueZ), p[2], local, 0.03);
  return mergeConnectedStructure('quonsethut', out);
}

/**
 * The Quonset hut broken (the facades lane, 2026-10-08; the scenery lane's broken-state audit scored the shared debris 2/5):
 * it comes down as a Quonset does. The arch buckles bay by bay: the back bay still near its height, the others sagging to
 * a third or two thirds of it and spreading, skewed. One bay is torn open to its ribs, bent down. Sheets peeled off lie
 * round it, the end wall lies thrown down forward with its door, and the stovepipe is down. The base skirts and the
 * threshold plate stay where they were.
 */
function makeQuonsetHutBroken(rng: Rng, style?: QuonsetStyle): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = style?.sheet ?? PAL.steel, w = 6.8, d = 11.5, h = 3.8;
  const bays = 5, len = d / bays, open = 1 + Math.floor(rng() * 3);
  for (let k = 0; k < bays; k++) {
    const z = -d / 2 + len * (k + 0.5);
    if (k === open) {
      for (const dz of [-len / 4, len / 4]) {
        const rib = archShell(w * (1 + rng() * 0.08), h * (0.4 + rng() * 0.3), 0.08);
        rib.rotateZ((rng() - 0.5) * 0.2);
        colored(out, rib.translate(0, 0, z + dz), p[1], rng, 0.05);
      }
      continue;
    }
    const keep = k === 0 ? 0.82 + rng() * 0.1 : 0.32 + rng() * 0.36;
    const bay = archShellSheet(w * (1 + (1 - keep) * 0.22), h * keep, len * 1.02);
    bay.rotateZ((rng() - 0.5) * 0.2 * (1 - keep));
    bay.rotateX((rng() - 0.5) * 0.06);
    colored(out, bay.translate((rng() - 0.5) * 0.3, 0, z), p[0], rng, 0.12);
  }
  for (let i = 0; i < 6; i++) {
    const a = rng() * Math.PI * 2, r = 0.55 + rng() * 0.45;
    const sheet = slab(1.0 + rng() * 1.4, 0.04, 0.8 + rng() * 0.6);
    sheet.rotateY(rng() * Math.PI); sheet.rotateX((rng() - 0.5) * 0.5); sheet.rotateZ((rng() - 0.5) * 0.4);
    colored(out, sheet.translate(Math.cos(a) * (w / 2 + 0.8) * r * 1.6, 0.1 + rng() * 0.25, Math.sin(a) * (d / 2 + 0.5) * r), p[0], rng, 0.12);
  }
  const wall = box(3.5, 0.10, 3.0);
  wall.rotateX(0.1 + rng() * 0.2);
  colored(out, wall.translate(0, 0.22, d / 2 + 1.65), p[2], rng, 0.05);
  colored(out, box(1.0, 0.06, 2.1).translate(-0.6, 0.31, d / 2 + 1.85), 0x4a5054, rng, 0.03);
  for (const side of [-1, 1]) colored(out, box(0.08, 0.34, d - 0.1).translate(side * (w / 2 - 0.02), 0.17, 0), p[2], rng, 0.03);
  colored(out, slab(3.6, 0.10, 0.9).translate(0, 0.05, d / 2 + 0.5), 0x6f7275, rng, 0.03);
  const pipe = cylinder(0.09, 0.09, 0.8, 8);
  pipe.rotateZ(Math.PI / 2 - 0.2);
  colored(out, pipe.translate(w / 2 + 0.6, 0.14, -d * 0.28), p[2], rng, 0.03);
  return merge(out.map(ensureWorldNightEmissionMask));
}

function makeTransformerShed(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.steel, w = 5.4, d = 5.0, h = 3.4;
  colored(out, mbox(w, h, d).translate(0, h / 2, 0), p[0], rng);
  colored(out, pitchRoofPlane(mroof(w + 0.5, 0.18, d + 0.5), 'x', 1, 0.09, 'skillion')
    .translate(0, h + 0.1, 0), p[2], rng);
  for (const x of [-1.55, 0, 1.55]) for (let y = 1.0; y <= 2.5; y += 0.38) colored(out, mbox(0.95, 0.08, 0.08).translate(x, y, d / 2 + 0.08), p[1], rng);
  for (const x of [-1.4, 1.4]) {
    colored(out, mbox(0.28, 1.0, 0.28).translate(x, h + 0.6, -1.1), 0x5f4f3a, rng);
    colored(out, cylinder(0.22, 0.22, 0.36, 8).translate(x, h + 1.16, -1.1), 0x7b735d, rng);
  }
  colored(out, mbox(2.2, 2.8, 0.10).translate(0, 1.4, -d / 2 - 0.05), p[2], rng);
  return mergeConnectedStructure('transformershed', out);
}

// ---------------------------------------------------------------------------------------------------------------
// (the looks lane, 2026-10-13; LOOKS-BRIEF section 7: "19 of 20 kinds are the old single-mesh boxes") the four commonest
// light structures — the guard post (29 on 13 maps), the motor pool (25), the checkpoint hut (22) and the transformer
// kiosk (20) — rebuilt member by member: legs, frames, boards and sheets, glazing in its frames, doors, roofs with their
// eaves, the furniture of their use. Each keeps its old build's reach (the collision is its own geometry's) and spends
// the old builder's draws first, then draws from a stream of its own, so every later pool keeps its geometry.

/** A stream of a light kind's own (mulberry32 on its name's hash): never the destructible stream. */
function kindStream(id: string): Rng {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  let a = h | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const _beamUp = new THREE.Vector3(0, 1, 0), _beamDir = new THREE.Vector3(), _beamQ = new THREE.Quaternion();

/**
 * The watch post: a timber cabin raised on four legs braced crosswise, its floor on joists, plank walls to the sill, a
 * glazed band in frames all round, the door off its ladder's landing, a hipped roof of sheet over its eaves, sandbags
 * round the legs' feet.
 */
function makeGuardPostCraft(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.steel, t = PAL.timber, y0 = 1.25, s = 3.0, hs = s / 2;
  const glass = 0x73909a;
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
    colored(out, mbox(0.42, 0.14, 0.42).translate(x * (hs - 0.12), 0.07, z * (hs - 0.12)), p[2], rng, 0.03);
    colored(out, mbox(0.16, y0, 0.16).translate(x * (hs - 0.12), y0 / 2 + 0.14, z * (hs - 0.12)), t[2], rng, 0.05);
  }
  // the crosswise braces on each side, between the legs
  for (const side of [-1, 1]) {
    const e = side * (hs - 0.12), lo = 0.3, hi = y0 + 0.05;
    colored(out, mbeam([-hs + 0.12, lo, e], [hs - 0.12, hi, e], 0.08, 0.08), t[2], rng, 0.05);
    colored(out, mbeam([-hs + 0.12, hi, e], [hs - 0.12, lo, e], 0.08, 0.08), t[2], rng, 0.05);
    colored(out, mbeam([e, lo, -hs + 0.12], [e, hi, hs - 0.12], 0.08, 0.08), t[2], rng, 0.05);
    colored(out, mbeam([e, hi, -hs + 0.12], [e, lo, hs - 0.12], 0.08, 0.08), t[2], rng, 0.05);
  }
  // the floor: joists and the deck
  for (const z of [-hs + 0.12, 0, hs - 0.12]) colored(out, mbox(s + 0.2, 0.14, 0.12).translate(0, y0 + 0.21, z), t[2], rng, 0.05);
  colored(out, mbox(s + 0.3, 0.08, s + 0.3).translate(0, y0 + 0.32, 0), t[0], rng, 0.06);
  // the walls: corner posts, plank boards to the sill, the glazed band, the head
  const f0 = y0 + 0.36, sill = f0 + 0.95, head = sill + 0.95, top = head + 0.35;
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) colored(out, mbox(0.14, top - f0, 0.14).translate(x * (hs - 0.07), (f0 + top) / 2, z * (hs - 0.07)), t[2], rng, 0.04);
  for (const side of [-1, 1] as const) {
    for (const axis of ['x', 'z'] as const) {
      const door = axis === 'z' && side > 0;
      // the boards to the sill (vertical planks), the door's leaf in place of half of them on the ladder's side
      for (let k = 0; k < 9; k++) {
        const u = -hs + 0.2 + k * (s - 0.4) / 8;
        if (door && u > -0.2) continue;
        const g = mbox(axis === 'x' ? 0.3 : 0.05, sill - f0, axis === 'x' ? 0.05 : 0.3);
        colored(out, g.translate(axis === 'x' ? u : side * (hs - 0.02), (f0 + sill) / 2, axis === 'x' ? side * (hs - 0.02) : u), k % 2 ? p[0] : p[1], rng, 0.05);
      }
      // the sill rail and the head rail, the glazing between them in three lights
      const rail = (y: number) => colored(out, mbox(axis === 'x' ? s : 0.08, 0.1, axis === 'x' ? 0.08 : s).translate(axis === 'x' ? 0 : side * (hs - 0.02), y, axis === 'x' ? side * (hs - 0.02) : 0), t[2], rng, 0.04);
      rail(sill); rail(head);
      if (!door) {
        const pane = markWorldAperture(box(axis === 'x' ? s - 0.3 : 0.04, head - sill - 0.1, axis === 'x' ? 0.04 : s - 0.3), axis === 'x' ? [0, 0, side] : [side, 0, 0]);
        colored(out, pane.translate(axis === 'x' ? 0 : side * (hs - 0.04), (sill + head) / 2, axis === 'x' ? side * (hs - 0.04) : 0), glass, rng, 0.03);
        for (const u of [-s / 6, s / 6]) colored(out, mbox(axis === 'x' ? 0.06 : 0.07, head - sill, axis === 'x' ? 0.07 : 0.06).translate(axis === 'x' ? u : side * (hs - 0.02), (sill + head) / 2, axis === 'x' ? side * (hs - 0.02) : u), t[2], rng, 0.04);
      }
      colored(out, mbox(axis === 'x' ? s : 0.06, top - head, axis === 'x' ? 0.06 : s).translate(axis === 'x' ? 0 : side * (hs - 0.02), (head + top) / 2, axis === 'x' ? side * (hs - 0.02) : 0), p[0], rng, 0.05);
    }
  }
  // the door on +x and its frame
  colored(out, mbox(0.06, head - f0 - 0.05, 0.85).translate(hs - 0.01, (f0 + head) / 2, 0.55), p[2], rng, 0.04);
  // the pyramid roof of sheet over its eaves (a four-sided cone turned square to the walls), its finial
  const eave = 0.4, rh = 0.9, half = hs + eave;
  const cap = cylinder(0.02, half * Math.SQRT2, rh, 4);
  cap.rotateY(Math.PI / 4);
  colored(out, cap.translate(0, top + rh / 2, 0), p[2], rng, 0.04);
  colored(out, mbox(s + 0.1, 0.06, s + 0.1).translate(0, top + 0.03, 0), t[2], rng, 0.04);
  colored(out, cylinder(0.08, 0.12, 0.25, 6).translate(0, top + rh + 0.05, 0), p[1], rng, 0.03);
  // the ladder to the door's landing: two stringers and their rungs
  for (const z of [0.2, 0.9]) colored(out, mbeam([hs + 0.9, 0, z], [hs + 0.05, y0 + 0.32, z], 0.07, 0.09), t[2], rng, 0.05);
  for (let k = 1; k < 5; k++) {
    const f = k / 5, x = hs + 0.9 - f * 0.85, y = f * (y0 + 0.32);
    colored(out, mbox(0.06, 0.05, 0.74).translate(x, y, 0.55), t[2], rng, 0.05);
  }
  // sandbags round the legs' feet
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1]] as const) {
    for (let k = 0; k < 3; k++) colored(out, mbox(0.55, 0.2, 0.32).translate(x * (hs - 0.12) + (k - 1) * 0.15 * -x, 0.1 + (k === 2 ? 0.2 : 0), z * (hs + 0.15)), 0x8e7f5e, rng, 0.08);
  }
  return mergeConnectedStructure('guardpost', out);
}

/**
 * The checkpoint booth: a concrete plinth, sheet-steel walls on a frame to the sill, a glazed band in frames on three
 * sides, the door to the porch, a skillion roof with its fascia and the unit's board on it, the porch slab and canopy on
 * two posts, and the boom barrier on its post with the counterweight, striped red and white.
 */
function makeCheckpointHutCraft(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.steel, w = 3.8, d = 4.8, f0 = 0.3, sill = 1.25, head = 2.25, top = 2.95;
  const glass = 0x718b90, red = 0xa8322a, white = 0xd8d6cf;
  colored(out, mbox(w + 0.3, f0, d + 0.3).translate(0, f0 / 2, 0), 0x8a8780, rng, 0.04);
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) colored(out, mbox(0.12, top - f0, 0.12).translate(x * (w / 2 - 0.06), (f0 + top) / 2, z * (d / 2 - 0.06)), p[2], rng, 0.03);
  for (const side of [-1, 1] as const) for (const axis of ['x', 'z'] as const) {
    const len = axis === 'x' ? w : d, back = axis === 'x' && side < 0, door = axis === 'x' && side > 0;
    const at = (u: number, y: number, t = 0) => (axis === 'x' ? [u, y, side * (d / 2 - 0.02 + t)] : [side * (w / 2 - 0.02 + t), y, u]) as [number, number, number];
    // (props #1: the sheets, the rails and the band in eased members, the glass a plain pane)
    const sz = (lu: number, h: number, thick = 0.05) => mbox(axis === 'x' ? lu : thick, h, axis === 'x' ? thick : lu);
    const pane = (lu: number, h: number, thick: number) => box(axis === 'x' ? lu : thick, h, axis === 'x' ? thick : lu);
    // the sheet panels to the sill, ribbed; on the back the sheet runs to the head (no glazing)
    const panelTop = back ? head : sill;
    const n = Math.round(len / 0.6);
    for (let k = 0; k < n; k++) {
      const u = -len / 2 + (k + 0.5) * len / n;
      if (door && u > len / 2 - 1.05) continue;
      colored(out, sz(len / n - 0.02, panelTop - f0).translate(...at(u, (f0 + panelTop) / 2)), p[0], rng, 0.04);
      colored(out, sz(0.05, panelTop - f0, 0.08).translate(...at(u - len / n / 2, (f0 + panelTop) / 2, 0.02)), p[1], rng, 0.03);
    }
    for (const y of [sill, head]) colored(out, sz(len, 0.09, 0.09).translate(...at(0, y)), p[2], rng, 0.03);
    if (!back) {
      const glazed = door ? len - 1.15 : len - 0.3, u0 = door ? -len / 2 + glazed / 2 + 0.1 : 0;
      colored(out, markWorldAperture(pane(glazed, head - sill - 0.1, 0.04), axis === 'x' ? [0, 0, side] : [side, 0, 0]).translate(...at(u0, (sill + head) / 2, -0.02)), glass, rng, 0.03);
      for (const u of [u0 - glazed / 4, u0 + glazed / 4]) colored(out, sz(0.06, head - sill, 0.07).translate(...at(u, (sill + head) / 2)), p[2], rng, 0.03);
    }
    colored(out, sz(len, top - head).translate(...at(0, (head + top) / 2)), p[0], rng, 0.04);
  }
  // the door (porch side, +z) in its frame
  colored(out, mbox(0.9, head - f0 + 0.1, 0.06).translate(w / 2 - 0.6, (f0 + head) / 2 + 0.05, d / 2 + 0.01), p[2], rng, 0.03);
  // the skillion roof with its fascia and the board
  colored(out, pitchRoofPlane(mroof(w + 0.7, 0.14, d + 0.9), 'x', -1, 0.08, 'skillion').translate(0, top + 0.08, 0), p[2], rng, 0.03);
  colored(out, mbox(w + 0.7, 0.22, 0.06).translate(0, top + 0.08, d / 2 + 0.45), p[1], rng, 0.03);
  colored(out, mbox(1.6, 0.36, 0.05).translate(0, top + 0.4, d / 2 + 0.47), 0x2f3b33, rng, 0.03);
  colored(out, mbox(1.3, 0.16, 0.02).translate(0, top + 0.42, d / 2 + 0.5), 0xd9cfa8, rng, 0.03);
  // the porch: its slab, two posts and the canopy
  colored(out, mbox(2.5, 0.12, 1.8).translate(0, 0.06 + f0 - 0.12, d / 2 + 0.85), 0x8a8780, rng, 0.04);
  for (const x of [-1.0, 1.0]) colored(out, mbox(0.12, 2.2, 0.12).translate(x, f0 + 1.1 - 0.12, d / 2 + 1.55), p[2], rng, 0.03);
  colored(out, pitchSkillionRoof(mroof(2.8, 0.10, 2.0), 'z', 1, 0.12).translate(0, f0 + 2.23 - 0.12, d / 2 + 0.9), p[1], rng, 0.03);
  // the boom barrier: its post and counterweight box, the arm striped red and white across the lane before the porch
  const bx = w / 2 + 0.35, bz = d / 2 + 2.05, by = 1.0;
  colored(out, mbox(0.22, by + 0.15, 0.22).translate(bx, (by + 0.15) / 2, bz), p[2], rng, 0.03);
  colored(out, mbox(0.5, 0.42, 0.3).translate(bx + 0.36, by, bz), p[2], rng, 0.03);
  for (let k = 0; k < 6; k++) colored(out, mbox(0.6, 0.11, 0.11).translate(bx - 0.3 - k * 0.6, by + 0.08, bz), k % 2 ? white : red, rng, 0.03);
  colored(out, mbox(0.12, by - 0.05, 0.12).translate(bx - 3.65, (by - 0.05) / 2, bz), p[2], rng, 0.03);
  return mergeConnectedStructure('checkpointhut', out);
}

/**
 * The transformer kiosk: a rendered brick kiosk on its plinth, pilasters at its corners, louvred vents in its walls,
 * the steel double door in its frame with the warning plate, a skillion roof with its fascia, and the bushings: the
 * insulators stacked on their posts, the cable risers up the back wall.
 */
function makeTransformerShedCraft(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.steel, w = 5.2, d = 4.8, h = 3.3;
  const render = 0x9c978a, brick = 0x7a4a38;
  colored(out, mbox(w + 0.3, 0.35, d + 0.3).translate(0, 0.175, 0), 0x8a8780, rng, 0.04);
  colored(out, mbox(w, h - 0.35, d).translate(0, 0.35 + (h - 0.35) / 2, 0), render, rng, 0.05);
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) colored(out, mbox(0.4, h - 0.35, 0.4).translate(x * (w / 2 - 0.15), 0.35 + (h - 0.35) / 2, z * (d / 2 - 0.15)), brick, rng, 0.06);
  colored(out, mbox(w + 0.12, 0.18, d + 0.12).translate(0, h - 0.09, 0), brick, rng, 0.05);
  // the louvred vents on the long walls: a frame and its slats
  for (const side of [-1, 1]) for (const x of [-1.4, 1.4]) {
    colored(out, mbox(1.1, 0.9, 0.06).translate(x, 2.2, side * (d / 2 + 0.02)), p[2], rng, 0.03);
    for (let k = 0; k < 5; k++) colored(out, mbox(0.98, 0.06, 0.1).translate(x, 1.86 + k * 0.17, side * (d / 2 + 0.06)), p[1], rng, 0.03);
  }
  // the steel double door on the -x end, its frame and the warning plate
  colored(out, mbox(0.08, 2.4, 2.1).translate(-w / 2 - 0.03, 0.35 + 1.2, 0), p[2], rng, 0.03);
  for (const z of [-0.52, 0.52]) colored(out, mbox(0.06, 2.25, 0.98).translate(-w / 2 - 0.07, 0.35 + 1.15, z), 0x55605a, rng, 0.03);
  colored(out, mbox(0.03, 0.34, 0.34).translate(-w / 2 - 0.1, 2.0, 0.52), 0xd8b02a, rng, 0.03);
  colored(out, pitchRoofPlane(mroof(w + 0.7, 0.16, d + 0.7), 'x', 1, 0.03, 'skillion').translate(0, h + 0.1, 0), p[2], rng, 0.03);
  // the bushings on the roof: posts, stacked insulator discs and their caps; the cable risers up the back
  for (const x of [-1.4, 0, 1.4]) {
    colored(out, mbox(0.22, 0.85, 0.22).translate(x, h + 0.325, -1.1), 0x5f4f3a, rng, 0.03);
    for (let k = 0; k < 4; k++) colored(out, cylinder(0.17, 0.17, 0.06, 10).translate(x, h + 0.8 + k * 0.12, -1.1), 0x7b735d, rng, 0.03);
    colored(out, cylinder(0.06, 0.06, 0.25, 6).translate(x, h + 1.4, -1.1), 0x2a2c2e, rng, 0.03);
    // (the bushing's porcelain core through its sheds, from the post's head to the terminal cap: painted without a draw)
    colored(out, cylinder(0.055, 0.055, 0.58, 6).translate(x, h + 1.03, -1.1), 0x7b735d, _detailRng, 0);
  }
  for (const x of [-1.2, 1.2]) colored(out, mbox(0.14, h + 0.2, 0.14).translate(x, (h + 0.2) / 2, -d / 2 - 0.09), 0x2a2c2e, rng, 0.03);
  return mergeConnectedStructure('transformershed', out);
}

/**
 * The motor pool: an open vehicle shed of three steel portal frames — columns on their footing pads, rafters falling to
 * the low side, knee braces, purlins and the ribbed sheet roof over them — a sheeted back wall, the inspection pit with
 * its kerbs under the middle bay, a chain hoist on its runway beam, the workbench and the oil drums, a stack of tyres,
 * the jerrycans in their rack.
 */
function makeMotorPoolCraft(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.steel, t = PAL.timber, w = 9.0, d = 11.5;
  const hiY = 4.35, loY = 3.4, slope = (hiY - loY) / w;
  const yAt = (x: number) => loY + (x + w / 2) * slope;
  // the frames: columns at the low (-x) and high (+x) sides and the middle, their rafters and knee braces
  for (const z of [-d / 2 + 0.15, 0, d / 2 - 0.15]) {
    for (const x of [-w / 2 + 0.12, w / 2 - 0.12]) {
      colored(out, mbox(0.5, 0.2, 0.5).translate(x, 0.1, z), 0x8a8780, rng, 0.03);
      const top = yAt(x) - 0.12;
      colored(out, mbox(0.2, top - 0.2, 0.24).translate(x, 0.2 + (top - 0.2) / 2, z), p[2], rng, 0.03);
    }
    colored(out, mbeam([-w / 2 - 0.2, yAt(-w / 2 - 0.2) - 0.06, z], [w / 2 + 0.2, yAt(w / 2 + 0.2) - 0.06, z], 0.24, 0.16), p[2], rng, 0.03);
    for (const sgn of [-1, 1]) {
      const x = sgn * (w / 2 - 0.12), xi = sgn * (w / 2 - 1.1);
      colored(out, mbeam([x, yAt(x) - 1.0, z], [xi, yAt(xi) - 0.14, z], 0.1, 0.1), p[2], rng, 0.03);
    }
  }
  // the purlins and the ribbed sheet roof
  for (let k = 0; k <= 5; k++) {
    const x = -w / 2 - 0.1 + k * (w + 0.2) / 5;
    colored(out, mbox(0.1, 0.12, d + 0.4).translate(x, yAt(x) + 0.08, 0), p[2], rng, 0.03);
  }
  const roofAngle = Math.atan(slope);
  const roof = pitchRoofPlane(mroof(w + 0.8, 0.08, d + 0.8), 'x', -1, roofAngle, 'skillion');
  colored(out, roof.translate(0, (loY + hiY) / 2 + 0.18, 0), p[0], rng, 0.04);
  for (let k = 0; k < 22; k++) {
    const z = -d / 2 - 0.3 + (k + 0.5) * (d + 0.6) / 22;
    const rib = pitchRoofPlane(mroof(w + 0.8, 0.05, 0.08), 'x', -1, roofAngle, 'skillion');
    colored(out, rib.translate(0, (loY + hiY) / 2 + 0.24, z), p[1], rng, 0.03);
  }
  // the sheeted back wall on the low side, its sheets to the eaves
  for (let k = 0; k < 10; k++) {
    const z = -d / 2 + (k + 0.5) * d / 10;
    colored(out, mbox(0.05, loY - 0.4, d / 10 - 0.02).translate(-w / 2 - 0.02, 0.2 + (loY - 0.4) / 2, z), k % 3 ? p[0] : p[1], rng, 0.05);
  }
  // the inspection pit under the middle: its kerbs and the dark void between them, the steps down at its end
  colored(out, mbox(1.4, 0.04, 6.0).translate(0.4, 0.02, 0), 0x1c1e20, rng, 0.02);
  for (const x of [-0.35, 1.15]) colored(out, mbox(0.25, 0.18, 6.4).translate(x, 0.09, 0), 0x8a8780, rng, 0.03);
  // the chain hoist on its runway beam along the pit, between the frames
  colored(out, mbox(0.18, 0.22, d - 0.6).translate(0.4, yAt(0.4) - 0.3, 0), p[2], rng, 0.03);
  colored(out, mbox(0.3, 0.3, 0.3).translate(0.4, yAt(0.4) - 0.56, 1.4), 0xb8902a, rng, 0.03);
  colored(out, mbox(0.03, 1.4, 0.03).translate(0.4, yAt(0.4) - 1.40, 1.4), 0x2a2c2e, rng, 0.03);
  // the workbench against the back wall, its vice; the drums and the tyres; the jerrycan rack
  colored(out, mbox(0.8, 0.08, 2.4).translate(-w / 2 + 0.5, 0.9, -2.8), t[0], rng, 0.05);
  for (const z of [-3.85, -1.75]) colored(out, mbox(0.7, 0.86, 0.08).translate(-w / 2 + 0.5, 0.43, z), t[2], rng, 0.05);
  colored(out, mbox(0.2, 0.18, 0.25).translate(-w / 2 + 0.75, 1.03, -2.0), 0x2a2c2e, rng, 0.03);
  for (const [x, z] of [[3.1, -3.7], [3.1, -2.95], [3.75, -3.3], [3.1, 3.7]] as const) colored(out, cylinder(0.3, 0.3, 0.88, 10).translate(x, 0.44, z), rng() < 0.5 ? 0x3f5a3a : 0x6a2a24, rng, 0.04);
  for (let k = 0; k < 4; k++) colored(out, cylinder(0.42, 0.42, 0.24, 12).translate(-w / 2 + 0.75, 0.12 + k * 0.24, 3.8), 0x1e1f20, rng, 0.03);
  colored(out, mbox(0.5, 1.1, 1.6).translate(w / 2 - 0.6, 0.55, 4.6), p[2], rng, 0.03);
  for (let k = 0; k < 4; k++) colored(out, mbox(0.3, 0.45, 0.16).translate(w / 2 - 0.88, 0.3 + (k >> 1) * 0.5, 4.2 + (k & 1) * 0.8), 0x4f5d3a, rng, 0.04);
  return mergeConnectedStructure('motorpool', out);
}

/**
 * The hunter's high seat (Hochsitz, a forester's or a sentry's): four legs of round timber splayed out to the ground
 * and braced crosswise, the ladder up its front, a cabin of horizontal boards on its joists with shooting slits under
 * their hinged flaps, a felted skillion roof over its eaves.
 */
function makeHuntingBlindCraft(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.timber, y = 3.0, s = 2.2, hs = s / 2, foot = 1.7;
  // the legs, splayed: from 1.7 m out at the foot (the stand's footprint) to the cabin's corners
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
    colored(out, mbeam([x * foot, -0.2, z * foot], [x * (hs - 0.1), y + 0.2, z * (hs - 0.1)], 0.16, 0.16), p[2], rng, 0.05);
  }
  for (const side of [-1, 1]) for (const k of [0, 1]) {
    const yb = 0.8 + k * 1.1, spread = foot - (yb + 0.2) / (y + 0.4) * (foot - hs + 0.1);
    colored(out, mbox(spread * 2 + 0.1, 0.09, 0.09).translate(0, yb, side * spread), p[2], rng, 0.05);
    colored(out, mbox(0.09, 0.09, spread * 2 + 0.1).translate(side * spread, yb + 0.08, 0), p[2], rng, 0.05);
  }
  // the joists and the floor
  for (const z of [-hs + 0.05, hs - 0.05]) colored(out, mbox(s + 0.3, 0.14, 0.12).translate(0, y + 0.1, z), p[2], rng, 0.05);
  colored(out, mbox(s + 0.3, 0.07, s + 0.3).translate(0, y + 0.2, 0), p[1], rng, 0.06);
  // the cabin: corner posts, horizontal boards with the slits under their flaps on three sides
  const f0 = y + 0.24, top = f0 + 1.85;
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) colored(out, mbox(0.1, top - f0, 0.1).translate(x * (hs - 0.05), (f0 + top) / 2, z * (hs - 0.05)), p[2], rng, 0.04);
  for (const side of [-1, 1] as const) for (const axis of ['x', 'z'] as const) {
    const front = axis === 'z' && side > 0;
    for (let k = 0; k < 9; k++) {
      const yb = f0 + 0.1 + k * 0.2;
      const slit = yb > f0 + 1.05 && yb < f0 + 1.45 && !front;
      if (slit) continue;
      if (front && yb < f0 + 1.6 && yb > f0 + 0.05 && k < 7) {
        // the door's gap on the ladder's side: boards either side of it
        for (const sgn of [-1, 1]) colored(out, mbox(0.55, 0.18, 0.04).translate(sgn * 0.8, yb, side * (hs - 0.02)), k % 2 ? p[0] : p[1], rng, 0.05);
        continue;
      }
      colored(out, mbox(axis === 'x' ? s : 0.04, 0.18, axis === 'x' ? 0.04 : s).translate(axis === 'x' ? 0 : side * (hs - 0.02), yb, axis === 'x' ? side * (hs - 0.02) : 0), k % 2 ? p[0] : p[1], rng, 0.05);
    }
    if (!front) {
      // the slit's flap hinged up on its stay
      const flap = mbox(axis === 'x' ? s * 0.7 : 0.04, 0.34, axis === 'x' ? 0.04 : s * 0.7);
      flap.rotateX(axis === 'x' ? side * 0.5 : 0); flap.rotateZ(axis === 'z' ? -side * 0.5 : 0);
      colored(out, flap.translate(axis === 'x' ? 0 : side * (hs + 0.06), f0 + 1.55, axis === 'x' ? side * (hs + 0.06) : 0), p[0], rng, 0.05);
    }
  }
  colored(out, pitchRoofPlane(mroof(s + 0.7, 0.08, s + 0.8), 'x', -1, 0.18, 'skillion').translate(0, top + 0.12, 0), 0x2e2b28, rng, 0.04);
  colored(out, mbox(s + 0.1, 0.12, s + 0.1).translate(0, top + 0.02, 0), p[2], rng, 0.04);
  // the ladder up the front: two stringers and their rungs from the ground to the door
  for (const x of [-0.3, 0.3]) colored(out, mbeam([x, -0.1, hs + 1.5], [x, y + 0.24, hs + 0.05], 0.07, 0.09), p[2], rng, 0.05);
  for (let k = 1; k < 8; k++) {
    const t = k / 8;
    colored(out, mbox(0.66, 0.05, 0.06).translate(0, -0.1 + t * (y + 0.34), hs + 1.5 - t * 1.45), p[2], rng, 0.05);
  }
  return mergeConnectedStructure('huntingblind', out);
}

/**
 * A tent's army (props #1, the huts' r2 round, 2026-10-14; WORKLIST #1: "military kinds take army and period"): its
 * canvas, its walls' and ridge's heights inside the family's footprint, a British double fly, a hospital's marking.
 */
interface TentStyle {
  canvas: Palette;
  wall?: number;
  rise?: number;
  fly?: boolean;
  mark?: 'cross' | 'un';
  /** (the r2 sweep) the desert tent's own form in its region (makeDesertTentCraft): its wall and rise, the sun fly over
   *  its roof, what stands along its weather side, the platform it is pitched on and its stove */
  desert?: { wall?: number; rise?: number; sunFly?: boolean; skirt?: 'bags' | 'jarid'; platform?: boolean; stove?: boolean };
  /** (the r2 sweep) the field hospital's wards in their place and year (makeFieldHospitalCraft): the fly over each ward,
   *  the stoves' pipes through the roofs, what lies along the walls' foot (snow banked, stones weighting the skirt, an
   *  earth bund against the flood), the door's shade of thatch and its water jars */
  hospital?: { fly?: boolean; stoves?: boolean; foot?: 'snow' | 'stones' | 'bund'; shade?: boolean };
}
const TENT_ARMIES: Readonly<Record<string, TentStyle>> = {
  // the Red Army's USB frame tents (Verdant, 1944), and the Virgin Lands' brigade canvas
  kolkhoz: { canvas: [0x6b6a4c, 0x75744f, 0x3e3d2c], wall: 1.4, rise: 1.75 },
  tselina: { canvas: [0x77735a, 0x807c61, 0x45422f] },
  // the US Army's olive drab, 1944 (Lorraine) and the trading post's coyote tan (Titan Gorge)
  lorrain: { canvas: [0x5e5c3e, 0x66643f, 0x37362a], wall: 1.2, rise: 1.95 },
  // (the r2 sweep) the trading post's wall tent of 1965: higher walls under a flatter roof, pitched on its board
  // platform, its stove's pipe through the roof
  navajo: { canvas: [0x9a8a64, 0xa3936c, 0x5a5040], desert: { wall: 1.15, rise: 1.45, platform: true, stove: true } },
  // the Bundeswehr's olive (Frontier, Franconia)
  hessian: { canvas: [0x4f5440, 0x575c46, 0x2e3128], wall: 1.6, rise: 1.3 },
  franconian: { canvas: [0x4f5440, 0x575c46, 0x2e3128], mark: 'cross', hospital: { stoves: true } },
  // the British EPIP ridge tent, its fly over it (Kohima)
  kohima: { canvas: [0x6a6446, 0x726c4c, 0x3e3a2a], fly: true, mark: 'cross', hospital: { fly: true } },
  // the desert's sand canvas (the ksar, Siwa)
  ksar: { canvas: [0xb8a27a, 0xc2ac84, 0x6e6046] },
  // (the r2 sweep) Siwa's desert tent double-roofed under its sun fly, a fence of palm ribs (jarid) on its weather side
  siwa: { canvas: [0xb0997a, 0xbaa382, 0x6a5c44], desert: { sunFly: true, skirt: 'jarid' } },
  // 1945's grey-green (the Serrania), 1937's khaki (Shanghai)
  andalusian: { canvas: [0x6e6a4e, 0x777354, 0x403d2e] },
  shanghai: { canvas: [0x7a6e4e, 0x837754, 0x463f2e] },
  // the hospitals: an alpine winter's whitewashed canvas, the deltas' olive, the UN's white with its letters (Sarajevo)
  // (the r2 sweep, each ward in its place: the pass's stones on its skirt, the Podhale's snow banked and its stoves, the
  // char's earth bund against the flood, Ca Mau's thatched door shades and water jars)
  savoyard: { canvas: [0xd6d2c4, 0xccc8ba, 0x6a6a64], mark: 'cross', hospital: { foot: 'stones' } },
  goral: { canvas: [0xd6d2c4, 0xccc8ba, 0x6a6a64], mark: 'cross', hospital: { foot: 'snow', stoves: true } },
  bengal: { canvas: [0x6a6446, 0x726c4c, 0x3e3a2a], mark: 'cross', hospital: { foot: 'bund' } },
  mekong: { canvas: [0x5e5c3e, 0x66643f, 0x37362a], mark: 'cross', hospital: { shade: true } },
  sarajevo: { canvas: [0xe2e0d8, 0xd8d6ce, 0x6a6a68], mark: 'un' },
};

/**
 * The command tent (a ridge tent of the field army): its canvas walls between the uprights, the two roof panels sagging
 * between the rafters' lines, the ridge pole, the guy ropes to their pegs, the door's flaps rolled up under a fly, the
 * map table and the bench within, the radio mast beside it on its guys, a low wall of sandbags before the door.
 */
function makeCommandTentCraft(rng: Rng, style?: TentStyle): THREE.BufferGeometry {
  // (a kit's tent keeps within the family's footprint and its 0.4 m margin, its gear drawn in: regionalArchitecture)
  const reg = !!style;
  const out: THREE.BufferGeometry[] = [], p = style?.canvas ?? PAL.khaki, t = PAL.timber, w = 5.8, d = reg ? 6.8 : 7.6, wall = style?.wall ?? 1.25;
  const rise = style?.rise ?? 2.1, flyD = reg ? 1.0 : 1.5;
  const bays = 4, bay = d / bays;
  // the walls: a panel a bay between the uprights, its hem flared where it is pegged (canvasBay)
  for (const side of [-1, 1]) for (let k = 0; k < bays; k++) {
    const z = -d / 2 + (k + 0.5) * bay;
    tagParts('wall', `wall|${side}|${k >> 1}`);
    colored(out, canvasBay(bay - 0.04, wall).rotateY(Math.PI / 2).translate(side * (w / 2 - 0.02), 0, z), k % 2 ? p[0] : p[1], rng, 0.05);
    colored(out, mbox(0.08, wall + 0.1, 0.08).translate(side * (w / 2 + 0.02), (wall + 0.1) / 2, z - bay / 2), p[2], rng, 0.03);
  }
  // the end walls: the back's gable closed, the front's door
  for (const zs of [-1, 1]) {
    tagParts('wall', `end|${zs}`);
    colored(out, canvasGable(w, rise).translate(0, wall, zs * (d / 2 - 0.02)), p[1], rng, 0.05);
    if (zs < 0) colored(out, canvasBay(w, wall).translate(0, 0, -d / 2 + 0.02), p[0], rng, 0.05);
    else for (const sgn of [-1, 1]) colored(out, canvasBay(w / 2 - 0.65, wall).translate(sgn * (w / 4 + 0.33), 0, d / 2 - 0.02), p[0], rng, 0.05);
  }
  // the roof: each side in bays, every panel a shade apart, its cloth sagging between the bay lines the uprights and the
  // guys pull taut (the desert tent's clothPanel); the ridge pole and the uprights carrying it
  const ridgeY = wall + rise + 0.05, eaveX = w / 2 + 0.2, eaveY = wall - 0.13;
  for (const side of [-1, 1]) for (let k = 0; k < bays; k++) {
    const z0 = -d / 2 + k * bay - (k === 0 ? 0.12 : 0), z1 = -d / 2 + (k + 1) * bay + (k === bays - 1 ? 0.12 : 0);
    tagParts('roof', `roof|${side}|${k >> 1}`);
    colored(out, clothPanel([side * eaveX, eaveY, z0], [0, ridgeY, z0], [0, ridgeY, z1], [side * eaveX, eaveY, z1], 2, 3, 0.09, [0, -1, 0]),
      k % 2 ? p[1] : style ? p[0] : 0x707857, rng, 0.012);
  }
  if (style?.fly) {
    // the fly: a second roof of canvas a hand over the first and out past its eaves, on the ridge pole's ends
    const fy = 0.16, fz0 = -d / 2 - 0.35, fz1 = d / 2 + 0.35;
    for (const side of [-1, 1]) {
      tagParts('roof', `fly|${side}`);
      colored(out, clothPanel([side * (eaveX + 0.3), eaveY - 0.16 + fy, fz0], [0, ridgeY + fy, fz0], [0, ridgeY + fy, fz1],
        [side * (eaveX + 0.3), eaveY - 0.16 + fy, fz1], 2, 6, 0.06, [0, -1, 0], 2), p[1], rng, 0.012);
    }
    tagParts('purlin', 'ridge', 'timber');
    for (const zs of [-1, 1]) colored(out, mbox(0.06, fy + 0.12, 0.06).translate(0, ridgeY + fy / 2, zs * (d / 2 + 0.2)), p[2], rng, 0.03);
  }
  tagParts('purlin', 'ridge', 'timber');
  colored(out, mbox(0.1, 0.1, d + 0.3).translate(0, wall + rise, 0), p[2], rng, 0.03);
  for (const z of [-d / 2 + 0.05, 0, d / 2 - 0.05]) {
    tagParts('post', `pole|${z}`, 'timber');
    colored(out, mbox(0.09, wall + rise, 0.09).translate(0, (wall + rise) / 2, z), p[2], rng, 0.03);
  }
  // the guy ropes from the eaves to their pegs a metre out
  for (const side of [-1, 1]) for (let k = 0; k <= bays; k++) {
    const z = -d / 2 + k * bay;
    // (the guys and their pegs go down with their side's wall)
    tagParts('wall', `wall|${side}|${Math.min(1, k >> 1)}`);
    colored(out, mbeam([side * (w / 2 + 0.05), wall + 0.05, z], [side * (w / 2 + 0.95), 0.05, z], 0.025, 0.025), 0xb0a68a, rng, 0.03);
    colored(out, mbox(0.06, 0.25, 0.06).translate(side * (w / 2 + 0.95), 0.12, z), t[2], rng, 0.03);
  }
  // the door's flaps rolled up, the fly over the door on two poles
  tagParts('roof', 'doorfly');
  for (const sgn of [-1, 1]) colored(out, cylinder(0.1, 0.1, 1.3, 8).rotateZ(Math.PI / 2).translate(sgn * 0.32, wall + 0.35, d / 2 + 0.05), p[0], rng, 0.04);
  colored(out, pitchSkillionRoof(mroof(1.9, 0.05, flyD), 'z', 1, 0.2).translate(0, wall + 0.75, d / 2 + flyD / 2), p[1], rng, 0.04);
  for (const x of [-0.85, 0.85]) colored(out, mbox(0.06, wall + 0.6, 0.06).translate(x, (wall + 0.6) / 2, d / 2 + flyD - 0.05), p[2], rng, 0.03);
  // the map table and the bench inside, seen through the door
  tagParts('fitting', 'table', 'timber');
  colored(out, mbox(1.6, 0.06, 0.9).translate(0, 0.78, 1.2), t[0], rng, 0.05);
  for (const [x, z] of [[-0.7, 0.8], [0.7, 0.8], [-0.7, 1.6], [0.7, 1.6]] as const) colored(out, mbox(0.06, 0.76, 0.06).translate(x, 0.38, z), t[2], rng, 0.04);
  tagParts('fitting', 'bench', 'timber');
  colored(out, mbox(1.5, 0.05, 0.3).translate(0, 0.45, 2.2), t[0], rng, 0.05);
  for (const x of [-0.6, 0.6]) colored(out, mbox(0.05, 0.43, 0.25).translate(x, 0.22, 2.2), t[2], rng, 0.04);
  // the radio mast on its guys
  tagParts('post', 'mast', 'metal');
  colored(out, mbox(0.08, 5.2, 0.08).translate(w / 2 + 0.5, 2.6, -d / 2 + 0.3), p[2], rng, 0.03);
  for (const [dx, dz] of [[reg ? 0.45 : 0.9, 0], [-0.4, -0.8], [-0.4, 0.8]] as const) colored(out, mbeam([w / 2 + 0.5, 4.6, -d / 2 + 0.3], [w / 2 + 0.5 + dx, 0.05, -d / 2 + 0.3 + dz], 0.02, 0.02), 0x3a3a38, rng, 0.03);
  // the sandbags before the door, a low wall either side of the way in
  for (const sgn of [-1, 1]) for (let k = 0; k < 2; k++) for (let r = 0; r < 2; r++) {
    tagParts('bag', `bags|${sgn}`, 'earth');
    colored(out, mbox(0.6, 0.2, 0.32).translate(sgn * (1.3 + k * 0.6 + r * 0.3), 0.1 + r * 0.2, d / 2 + (reg ? 0.45 : 2.0)), 0x8e7f5e, rng, 0.08);
  }
  tagParts(null);
  return mergeConnectedStructure('commandtent', out);
}

/**
 * The lean-to: four posts and their plates, rafters falling to the front, the roof boards on them, a back wall of
 * vertical boards on its rails, the braces, firewood stacked in billets under it and a chopping block.
 */
function makeLeanToCraft(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.paleWood, t = PAL.timber;
  const hiY = 2.75, loY = 1.95, dz = 2.0, dx = 2.4, yAt = (z: number) => hiY - (z + dz) / (2 * dz) * (hiY - loY);
  for (const x of [-dx, 0, dx]) for (const z of [-dz, dz]) {
    const h = yAt(z) - 0.12;
    colored(out, mbox(0.15, h, 0.15).translate(x, h / 2, z), p[2], rng, 0.05);
  }
  for (const z of [-dz, dz]) colored(out, mbox(2 * dx + 0.4, 0.14, 0.14).translate(0, yAt(z) - 0.05, z), p[2], rng, 0.04);
  for (let k = 0; k <= 6; k++) {
    const x = -dx - 0.1 + k * (2 * dx + 0.2) / 6;
    colored(out, mbeam([x, yAt(-dz - 0.3) + 0.06, -dz - 0.3], [x, yAt(dz + 0.6) + 0.06, dz + 0.6], 0.07, 0.12), p[2], rng, 0.04);
  }
  // the boarded deck on the rafters, falling to the front (its pitch receipt), the roof boards lapped over it
  const fall = Math.atan((hiY - loY) / (2 * dz)), zMid = 0.15, deckLen = (2 * dz + 0.9) / Math.cos(fall);
  colored(out, pitchRoofPlane(mroof(2 * dx + 1.0, 0.03, deckLen), 'z', 1, fall, 'skillion').translate(0, yAt(zMid) + 0.135, zMid), p[2], rng, 0.04);
  for (let k = 0; k < 14; k++) {
    const z = -dz - 0.25 + (k + 0.5) * (2 * dz + 0.8) / 14;
    colored(out, mbox(2 * dx + 1.0, 0.03, 0.38).translate(0, yAt(z) + 0.15 + (k % 2) * 0.012, z), k % 3 ? p[1] : p[0], rng, 0.06);
  }
  // the back wall: rails and the vertical boards nailed to them
  for (const y of [0.4, 1.6]) colored(out, mbox(2 * dx, 0.09, 0.07).translate(0, y, -dz + 0.1), p[2], rng, 0.04);
  for (let k = 0; k < 18; k++) {
    const x = -dx + 0.12 + k * (2 * dx - 0.24) / 17;
    colored(out, mbox(0.25, yAt(-dz) - 0.25, 0.025).translate(x, (yAt(-dz) - 0.25) / 2 + 0.05, -dz + 0.15), k % 2 ? p[0] : p[1], rng, 0.05);
  }
  for (const x of [-dx, dx]) colored(out, mbeam([x, 0.02, -dz + 1.0], [x, 1.6, -dz], 0.08, 0.08), p[2], rng, 0.04);
  // the billets stacked under it, their end grain to the front, and the chopping block
  // (the stack's courses, each a body of split billets stepping in a half billet at a time, its back against the boards;
  // their end grain on the front, a disc a billet: one collision body a course, so the stack reads as the stack)
  for (let r = 0; r < 5; r++) {
    const n = 13 - r, x0 = -dx + 0.25 + r * 0.1;
    colored(out, mbox(n * 0.2, 0.2, 0.55).translate(x0 + n * 0.1, 0.1 + r * 0.17, -dz + 0.4375), t[2], rng, 0.08);
    for (let k = 0; k < n; k++) {
      const disc = cylinder(0.092, 0.092, 0.03, 5); disc.rotateX(Math.PI / 2);
      colored(out, disc.translate(x0 + 0.1 + k * 0.2, 0.1 + r * 0.17, -dz + 0.4375 + 0.29), t[r % 2 ? 0 : 1], rng, 0.08);
    }
  }
  colored(out, cylinder(0.24, 0.26, 0.5, 8).translate(1.2, 0.25, 1.1), t[2], rng, 0.05);
  return mergeConnectedStructure('leanto', out);
}

// ---------------------------------------------------------------------------------------------------------------------
// (the looks lane, 2026-10-14; the coordinator after the builders sheet: "still FLAT at eye level") the service garage,
// the security office, the Quonset hut and the desert tent rebuilt member by member, each on its own stream after the
// legacy build has spent the props stream's draws (kindStream), the relay station's hut given windows and a hood.

/** Map a part laid out on a wall face (u along the face, y up, n out of it) into the building's frame. */
function onFace(axis: 'x' | 'z', side: 1 | -1, at: number) {
  return (su: number, sy: number, sn: number, u: number, y: number, n: number): THREE.BoxGeometry => (axis === 'z'
    ? box(su, sy, sn).translate(u, y, side * (at + n))
    : box(sn, sy, su).translate(side * (at + n), y, u));
}

/**
 * A window with depth on a wall face: the surround standing 14 cm proud, the pane set back inside it (a night aperture),
 * the sill and the head projecting, a mullion, and `bars` security bars across it.
 */
function framedWindow(out: THREE.BufferGeometry[], axis: 'x' | 'z', side: 1 | -1, at: number, u: number, y: number,
  ww: number, wh: number, frame: number, pane: number, r: Rng, bars = 0): void {
  const f = onFace(axis, side, at), normal: [number, number, number] = axis === 'z' ? [0, 0, side] : [side, 0, 0];
  colored(out, markWorldAperture(f(ww, wh, 0.04, u, y, 0.03), normal), pane, r, 0.03);
  for (const s of [-1, 1]) colored(out, f(0.1, wh + 0.2, 0.14, u + s * (ww / 2 + 0.05), y, 0.07), frame, r, 0.02);
  for (const s of [-1, 1]) colored(out, f(ww + 0.2, 0.1, 0.14, u, y + s * (wh / 2 + 0.05), 0.07), frame, r, 0.02);
  colored(out, f(ww + 0.34, 0.07, 0.26, u, y - wh / 2 - 0.135, 0.13), 0xb9bab4, r, 0.02);
  colored(out, f(ww + 0.3, 0.1, 0.2, u, y + wh / 2 + 0.15, 0.1), frame, r, 0.02);
  colored(out, f(0.05, wh, 0.07, u, y, 0.075), frame, r, 0.02);
  for (let k = 0; k < bars; k++) colored(out, f(0.025, wh, 0.025, u - ww / 2 + (k + 1) * ww / (bars + 1), y, 0.12), 0x2a2d30, r, 0.02);
}

/**
 * The service garage: a sheet-clad shed on its concrete plinth under a skillion deck — its two sectional doors (five
 * panels each with their pressed ribs, a row of lights, the frame with its guide rails, the head, the handle), the steel
 * lintel over them, the concrete aprons and the yellow bollards, the fascia and verge boards, the gutter and downpipes on
 * the low eave, the side door with its canopy, frame and step, the side windows in their surrounds, the compressor and
 * the vent stack at the back.
 */
function makeServiceGarageCraft(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.urbanSteel, w = 9.6, d = 11.2, h = 5.0, r = rng;
  const conc = 0x8a8780, leaf = 0x6d7478, leaf2 = 0x737a7e, rib = 0x7f868a, reveal = 0x23282b, yellow = 0xc9a227, pane = 0x58737b;
  const fz = d / 2, floor = 0.35;
  colored(out, mbox(w + 0.2, floor, d + 0.2).translate(0, floor / 2, 0), conc, r, 0.04);
  colored(out, mbox(w, h - floor, d).translate(0, floor + (h - floor) / 2, 0), p[0], r, 0.06);
  // the deck falling to +x, the fascia boards on its front and back edges, the verge on its high side
  const fall = 0.055, yAt = (x: number) => h + 0.1 - x * Math.sin(fall), ex = w / 2 + 0.35;
  colored(out, pitchRoofPlane(mroof(w + 0.7, 0.22, d + 0.7), 'x', 1, fall, 'skillion').translate(0, h + 0.1, 0), p[1], r, 0.04);
  for (const zs of [-1, 1]) colored(out, mbeam([-ex, yAt(-ex) - 0.06, zs * (d / 2 + 0.38)], [ex, yAt(ex) - 0.06, zs * (d / 2 + 0.38)], 0.3, 0.06), p[2], r, 0.02);
  colored(out, mbox(0.06, 0.3, d + 0.76).translate(-(w / 2 + 0.38), yAt(-ex) - 0.06, 0), p[2], r, 0.02);
  // the cladding's ribs down the sides and the back, a band of sheet over the doors
  for (const side of [-1, 1]) for (let z = -d / 2 + 0.35; z < d / 2 - 0.2; z += 0.56) colored(out, mbox(0.05, h - floor - 0.3, 0.07).translate(side * (w / 2 + 0.02), floor + (h - floor) / 2, z), p[1], r, 0.02);
  for (let x = -w / 2 + 0.35; x < w / 2 - 0.2; x += 0.5) colored(out, mbox(0.07, h - floor - 0.3, 0.05).translate(x, floor + (h - floor) / 2, -fz - 0.02), p[1], r, 0.02);
  for (const x of [-4.62, -0.32, 4.1, 4.55]) colored(out, mbox(0.07, h - floor - 0.3, 0.05).translate(x, floor + (h - floor) / 2, fz + 0.02), p[1], r, 0.02);
  // the sectional doors
  const dw = 3.4, dh = 3.5, sections = 5, sh = dh / sections;
  for (const x of [-2.55, 2.0]) {
    colored(out, mbox(dw, dh, 0.03).translate(x, floor + dh / 2, fz + 0.015), reveal, r, 0.02);
    for (let k = 0; k < sections; k++) {
      const y = floor + (k + 0.5) * sh;
      colored(out, mbox(dw - 0.12, sh - 0.045, 0.06).translate(x, y, fz + 0.06), k % 2 ? leaf : leaf2, r, 0.03);
      for (const t of [-0.22, 0.22]) colored(out, mbox(dw - 0.24, 0.035, 0.03).translate(x, y + t * sh, fz + 0.1), rib, r, 0.02);
    }
    for (let i = 0; i < 4; i++) colored(out, markWorldAperture(box(0.55, 0.3, 0.03), [0, 0, 1]).translate(x - dw / 2 + 0.55 + i * ((dw - 1.1) / 3), floor + 3.5 * sh, fz + 0.1), pane, r, 0.02);
    for (const s of [-1, 1]) {
      colored(out, mbox(0.2, dh + 0.25, 0.2).translate(x + s * (dw / 2 + 0.1), floor + (dh + 0.25) / 2, fz + 0.1), p[2], r, 0.02);
      colored(out, mbox(0.05, dh, 0.1).translate(x + s * (dw / 2 - 0.03), floor + dh / 2, fz + 0.08), reveal, r, 0.02);
      colored(out, cylinder(0.09, 0.09, 1.0, 6).translate(x + s * (dw / 2 + 0.45), 0.5, fz + 0.8), yellow, r, 0.03);
    }
    colored(out, mbox(dw + 0.4, 0.22, 0.22).translate(x, floor + dh + 0.12, fz + 0.11), p[2], r, 0.02);
    colored(out, mbox(0.32, 0.05, 0.05).translate(x, floor + 0.95, fz + 0.12), 0x2a2c2e, r, 0.02);
    colored(out, mbox(dw + 0.4, floor, 1.3).translate(x, floor / 2, fz + 0.75), conc, r, 0.04);
  }
  // the steel lintel over both openings
  colored(out, mbox(w - 0.3, 0.32, 0.18).translate(0, floor + dh + 0.42, fz + 0.09), p[2], r, 0.02);
  // the gutter under the low eave and its downpipes to the ground against the wall
  colored(out, mbox(0.3, 0.14, d + 0.5).translate(w / 2 + 0.22, 4.7, 0), p[2], r, 0.02);
  for (const z of [-d / 2 + 0.3, d / 2 - 0.3]) colored(out, mbox(0.1, 4.7, 0.1).translate(w / 2 + 0.06, 2.35, z), p[2], r, 0.02);
  // the side door on +x: its leaf, frame, handle, the canopy on two brackets, the step
  const sx = w / 2, dz = 2.4;
  colored(out, mbox(0.06, 2.2, 0.95).translate(sx + 0.05, floor + 1.1, dz), p[2], r, 0.03);
  for (const z of [dz - 0.55, dz + 0.55]) colored(out, mbox(0.14, 2.35, 0.12).translate(sx + 0.07, floor + 1.175, z), p[1], r, 0.02);
  colored(out, mbox(0.14, 0.14, 1.22).translate(sx + 0.07, floor + 2.35, dz), p[1], r, 0.02);
  colored(out, mbox(0.04, 0.04, 0.16).translate(sx + 0.11, floor + 1.05, dz - 0.3), 0xb3b8b9, r, 0.02);
  colored(out, pitchSkillionRoof(mroof(0.7, 0.06, 1.6), 'x', 1, 0.12).translate(sx + 0.35, floor + 2.78, dz), p[1], r, 0.03);
  for (const z of [dz - 0.7, dz + 0.7]) colored(out, mbeam([sx + 0.02, floor + 2.25, z], [sx + 0.62, floor + 2.72, z], 0.05, 0.05), p[2], r, 0.02);
  colored(out, mbox(0.7, floor, 1.3).translate(sx + 0.35, floor / 2, dz), conc, r, 0.04);
  // the side windows in their surrounds
  for (const side of [-1, 1] as const) framedWindow(out, 'x', side, w / 2, -2.2, 3.05, 2.2, 1.3, p[2], pane, r);
  // the compressor on its pad at the back, its louvres; the vent stack through the deck with its cowl
  colored(out, mbox(2.6, 1.0, 1.45).translate(-3.25, 0.5, -fz - 0.66), p[1], r, 0.03);
  for (let k = 0; k < 5; k++) colored(out, mbox(2.3, 0.06, 0.04).translate(-3.25, 0.2 + k * 0.16, -fz - 1.4), p[2], r, 0.02);
  colored(out, mbox(0.22, 5.85, 0.22).translate(3.65, 2.92, -4.45), p[2], r, 0.02);
  colored(out, cylinder(0.3, 0.3, 0.24, 10).translate(3.65, 5.9, -4.45), p[1], r, 0.02);
  return mergeConnectedStructure('servicegarage', out);
}

/**
 * A kit's security office (the r2 sweep, 2026-10-16: "one form on 4 regions, identical geometry"): the shade over its
 * windows, how it is shut up, the plant on its roof and the region's own work round it.
 */
interface SecurityForm {
  /** awnings on brackets over the side windows, a roller-shutter box over every window (the back ones half down), none */
  shade: 'awnings' | 'shutters' | 'none';
  /** the windows each side wall */
  side: 1 | 2;
  /** the back and side windows boarded up inside their cuts */
  boarded?: boolean;
  /** the air-handling unit with its louvres, or an evaporative cooler with its duct */
  roof: 'unit' | 'cooler';
  /** outdoor air-conditioner units on their pads, sandbags piled under the front windows, a flagpole by the porch */
  extra?: 'aircon' | 'sandbags' | 'flagpole';
}
const SECURITY_DEFAULT: SecurityForm = { shade: 'awnings', side: 2, roof: 'unit' };
const SECURITY_FORMS: Readonly<Record<string, SecurityForm>> = {
  // Kyushu: the works' gatehouse, three outdoor air-conditioners on their pads along its flank
  kyushu: { shade: 'none', side: 2, roof: 'unit', extra: 'aircon' },
  // the Saar: a brick gatehouse, a Rollladen box over every window
  saar: { shade: 'shutters', side: 2, roof: 'unit' },
  // Sarajevo, the siege: its back and side windows boarded up, sandbags piled under the front ones
  sarajevo: { shade: 'none', side: 1, boarded: true, roof: 'unit', extra: 'sandbags' },
  // Glen Canyon: the dam's guard post, awnings against the sun, a swamp cooler on the roof
  glencanyon: { shade: 'awnings', side: 2, roof: 'cooler' },
  // Franconia, 1984: the prefab border post, its Rollladen boxes, one window a side, the flag by the porch
  franconian: { shade: 'shutters', side: 1, roof: 'unit', extra: 'flagpole' },
};

/**
 * The security office (the r2 sweep, 2026-10-16: its windows, door and transom were dark plates in surrounds): a
 * panel-clad cabin on its concrete plinth, its four walls cut for their openings (cutWallSlab) — the panel seams all
 * round, the windows in their casings with sills and the glass set back in the cut (bars on the back), the door set back
 * in its frame under its transom, the canopy on two posts with its fascia and sign box, the service counter at the front
 * window, a parapet with its coping round a gravel deck over the walls, the rooftop plant, downpipes at the corners, the
 * wall unit, the lamp, the steps and the condenser on its pad at the back; a kit's form (SecurityForm) on top.
 */
function makeSecurityOfficeCraft(rng: Rng, style?: Palette, form: SecurityForm = SECURITY_DEFAULT): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = style ?? PAL.urbanSteel, w = 7.2, d = 8.6, h = 4.4, r = rng;
  // (a kit's office keeps within the family's footprint and its 0.4 m margin: its porch 1.1 m deep, its unit lower)
  const porch = style ? 1.1 : 1.5, unit = style ? 0.7 : 0.8;
  const conc = 0x8a8780, pane = 0x58737b, frame = 0x2f3437, seam = 0x474e52, gravel = 0x6f7275, sillTone = 0xb9bab4;
  const pl = 0.45, t = 0.25, set = 0.14;
  colored(out, mbox(w + 0.3, pl, d + 0.3).translate(0, pl / 2, 0), conc, r, 0.04);
  // the openings, each face's (onFace: u along the face)
  const sideU = form.side === 2 ? [-2.0, 2.0] : [0];
  const front: WallOpening[] = [-2.3, 2.3].map((u) => ({ u, y: 2.05, w: 1.4, h: 1.3 }));
  const back: WallOpening[] = [-1.8, 1.8].map((u) => ({ u, y: 2.05, w: 1.3, h: 1.2 }));
  const sides: WallOpening[] = sideU.map((u) => ({ u, y: 2.05, w: 1.4, h: 1.2 }));
  const door: WallOpening = { u: 0, y: pl + 1.15, w: 1.2, h: 2.3 }, transom: WallOpening = { u: 0, y: pl + 2.53, w: 1.2, h: 0.3 };
  const rel = (o: WallOpening): WallOpening => ({ ...o, y: o.y - pl });
  const FACES: Array<{ axis: 'x' | 'z'; side: 1 | -1; at: number; half: number; holes: WallOpening[]; doors: WallOpening[] }> = [
    { axis: 'z', side: 1, at: d / 2, half: w / 2, holes: [...front, transom], doors: [door] },
    { axis: 'z', side: -1, at: d / 2, half: w / 2, holes: back, doors: [] },
    { axis: 'x', side: 1, at: w / 2, half: d / 2 - t, holes: sides, doors: [] },
    { axis: 'x', side: -1, at: w / 2, half: d / 2 - t, holes: sides, doors: [] },
  ];
  for (const face of FACES) {
    const top: Array<[number, number]> = [[face.half, h - pl], [-face.half, h - pl]];
    colored(out, cutWallSlab(face.axis, face.side, face.at, face.half, top, face.doors.map(rel), face.holes.map(rel), t).translate(0, pl, 0), p[0], r, 0.06);
  }
  // the panel seams round the walls (the front's either side of the door)
  for (const y of [1.15, 2.95]) {
    for (const [x0, x1] of [[-w / 2 - 0.02, -0.72], [0.72, w / 2 + 0.02]]) colored(out, box(x1 - x0, 0.04, 0.04).translate((x0 + x1) / 2, y, d / 2 + 0.01), seam, r, 0.02);
    colored(out, box(w + 0.04, 0.04, 0.04).translate(0, y, -d / 2 - 0.01), seam, r, 0.02);
    for (const s of [-1, 1]) colored(out, box(0.04, 0.04, d + 0.04).translate(s * (w / 2 + 0.01), y, 0), seam, r, 0.02);
  }
  // the parapet and its coping round the gravel deck over the walls; the rooftop plant
  for (const s of [-1, 1]) {
    colored(out, mbox(w + 0.1, 0.55, 0.2).translate(0, h + 0.275, s * (d / 2 - 0.05)), p[0], r, 0.05);
    colored(out, mbox(0.2, 0.55, d + 0.1).translate(s * (w / 2 - 0.05), h + 0.275, 0), p[0], r, 0.05);
    colored(out, mbox(w + 0.34, 0.08, 0.36).translate(0, h + 0.59, s * (d / 2 - 0.05)), sillTone, r, 0.02);
    colored(out, mbox(0.36, 0.08, d + 0.34).translate(s * (w / 2 - 0.05), h + 0.59, 0), sillTone, r, 0.02);
  }
  colored(out, mslab(w - 0.1, 0.08, d - 0.1).translate(0, h + 0.04, 0), gravel, r, 0.06);
  if (form.roof === 'unit') {
    colored(out, mbox(1.6, unit, 1.2).translate(1.4, h + 0.08 + unit / 2, -1.6), p[1], r, 0.03);
    for (let k = 0; k < 5; k++) colored(out, mbox(1.4, 0.05, 0.04).translate(1.4, h + 0.2 + k * 0.13, -2.22), p[2], r, 0.02);
  } else {
    // the evaporative cooler on its curb, its pads' louvres each side, the duct down through the deck
    colored(out, mbox(1.3, 0.12, 1.3).translate(1.4, h + 0.14, -1.6), p[2], r, 0.02);
    colored(out, mbox(1.1, 0.62, 1.1).translate(1.4, h + 0.51, -1.6), 0xc8c4b4, r, 0.03);
    for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) colored(out, box(0.04, 0.05, 0.95).translate(1.4 + sx * 0.57, h + 0.32 + k * 0.17, -1.6), 0x8a8676, r, 0.02);
    colored(out, mbox(0.6, 0.5, 0.6).translate(0.4, h + 0.33, -1.6), 0xb0ad9e, r, 0.02);
  }
  for (const [x, z] of [[-1.8, 1.4], [-2.4, -2.6]] as const) colored(out, cylinder(0.11, 0.11, 0.7, 8).translate(x, h + 0.39, z), p[2], r, 0.02);
  // the windows in their cuts: two at the front (the counter at the right one), two at the back with bars, the sides'
  const boarded = form.boarded === true;
  for (const o of front) cutWindow(out, 'z', 1, d / 2, o, set, frame, pane, sillTone, r);
  colored(out, mbox(1.6, 0.06, 0.5).translate(2.3, 1.18, d / 2 + 0.25), sillTone, r, 0.02);
  for (const x of [1.75, 2.85]) colored(out, mbeam([x, 0.95, d / 2 + 0.01], [x, 1.15, d / 2 + 0.42], 0.04, 0.04), frame, r, 0.02);
  for (const o of back) cutWindow(out, 'z', -1, d / 2, o, set, frame, pane, sillTone, r, { bars: boarded ? 0 : 3 });
  for (const side of [-1, 1] as const) for (const o of sides) {
    cutWindow(out, 'x', side, w / 2, o, set, frame, pane, sillTone, r, { mullion: !boarded });
    if (form.shade === 'awnings') {
      colored(out, pitchSkillionRoof(mroof(0.62, 0.05, 1.8), 'x', side, 0.2).translate(side * (w / 2 + 0.31), 3.08, o.u), p[1], r, 0.03);
      for (const dz of [-0.75, 0.75]) colored(out, mbeam([side * (w / 2 + 0.01), 2.72, o.u + dz], [side * (w / 2 + 0.56), 3.02, o.u + dz], 0.04, 0.04), frame, r, 0.02);
    }
  }
  if (boarded) {
    // the boards across the back and side windows, nailed inside their cuts before the glass
    const boards = (axis: 'x' | 'z', side: 1 | -1, at: number, o: WallOpening) => {
      const f = onFace(axis, side, at);
      for (let k = 0; k < 3; k++) colored(out, f(o.w, 0.26, 0.04, o.u, o.y - o.h / 2 + 0.2 + k * (o.h - 0.4) / 2, -0.06), toneOf(0x7a6a52, 1 - k * 0.06), r, 0.05);
    };
    for (const o of back) boards('z', -1, d / 2, o);
    for (const side of [-1, 1] as const) for (const o of sides) boards('x', side, w / 2, o);
  }
  if (form.shade === 'shutters') {
    // a roller-shutter box over every window, the back windows' shutters half down in their cuts
    const shutter = 0xb8b4a8;
    const boxOver = (axis: 'x' | 'z', side: 1 | -1, at: number, o: WallOpening, down: boolean) => {
      const f = onFace(axis, side, at);
      colored(out, mbox(axis === 'z' ? o.w + 0.16 : 0.2, 0.24, axis === 'z' ? 0.2 : o.w + 0.16)
        .translate(axis === 'z' ? o.u : side * (at + 0.1), o.y + o.h / 2 + 0.21, axis === 'z' ? side * (at + 0.1) : o.u), shutter, r, 0.02);
      if (down) colored(out, f(o.w, o.h / 2, 0.02, o.u, o.y + o.h / 4, -0.05), toneOf(shutter, 0.94), r, 0.02);
    };
    for (const o of front) boxOver('z', 1, d / 2, o, false);
    for (const o of back) boxOver('z', -1, d / 2, o, true);
    for (const side of [-1, 1] as const) for (const o of sides) boxOver('x', side, w / 2, o, false);
  }
  // the door set back in its cut under its transom, its frame, the canopy on two posts with its fascia and the sign box,
  // the lamp, the steps
  colored(out, onFace('z', 1, d / 2)(1.18, 2.29, 0.05, 0, pl + 1.145, -set), p[2], r, 0.03);
  for (const s of [-1, 1]) colored(out, mbox(0.12, 2.75, 0.14).translate(s * 0.66, pl + 1.375, d / 2 + 0.07), frame, r, 0.02);
  colored(out, mbox(1.44, 0.12, 0.14).translate(0, pl + 2.32, d / 2 + 0.07), frame, r, 0.02);
  colored(out, markWorldAperture(box(1.2, 0.3, 0.03), [0, 0, 1]).translate(0, pl + 2.53, d / 2 - set), pane, r, 0.02);
  colored(out, mbox(1.44, 0.1, 0.14).translate(0, pl + 2.73, d / 2 + 0.07), frame, r, 0.02);
  colored(out, box(0.05, 0.16, 0.04).translate(0.42, pl + 1.05, d / 2 - set + 0.045), 0xb3b8b9, r, 0.02);
  colored(out, pitchSkillionRoof(mroof(3.0, 0.12, porch), 'z', 1, 0.07).translate(0, 3.42, d / 2 + porch / 2), p[1], r, 0.03);
  for (const x of [-1.3, 1.3]) colored(out, mbox(0.12, 3.36, 0.12).translate(x, 1.68, d / 2 + porch - 0.12), p[2], r, 0.02);
  colored(out, mbox(3.04, 0.22, 0.05).translate(0, 3.33, d / 2 + porch), p[2], r, 0.02);
  colored(out, mbox(1.8, 0.36, 0.12).translate(0, 3.6, d / 2 + porch + 0.04), 0x2f4a5c, r, 0.02);
  colored(out, mbox(0.14, 0.2, 0.18).translate(0.95, 2.6, d / 2 + 0.09), 0xd8cf9a, r, 0.02);
  colored(out, mbox(1.6, pl, 0.7).translate(0, pl / 2, d / 2 + 0.5), conc, r, 0.04);
  // the downpipes at the corners from the parapet's scuppers, the wall unit, the condenser on its pad at the back
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) colored(out, mbox(0.11, h + 0.3, 0.11).translate(sx * (w / 2 + 0.07), (h + 0.3) / 2, sz * (d / 2 - 0.25)), frame, r, 0.02);
  colored(out, mbox(0.28, 0.45, 0.7).translate(w / 2 + 0.14, 3.0, -3.4), 0x9a9d98, r, 0.02);
  colored(out, mbox(1.2, 0.12, 0.8).translate(1.8, 0.06, -d / 2 - 0.55), conc, r, 0.03);
  colored(out, mbox(1.0, 0.85, 0.6).translate(1.8, 0.545, -d / 2 - 0.55), 0x9a9d98, r, 0.03);
  colored(out, mbeam([1.8, 0.8, -d / 2 - 0.25], [1.8, 1.3, -d / 2 + 0.0], 0.06, 0.06), frame, r, 0.02);
  // the region's own work round it
  if (form.extra === 'aircon') {
    // three outdoor units on their pads along the -x flank, their pipes up into the wall
    for (const z of [-1.1, 0, 1.1]) {
      colored(out, box(0.42, 0.08, 0.9).translate(-w / 2 - 0.23, 0.04, z), conc, r, 0.03);
      colored(out, mbox(0.32, 0.62, 0.82).translate(-w / 2 - 0.2, 0.39, z), 0xd2d2cc, r, 0.02);
      colored(out, box(0.05, 1.0, 0.05).translate(-w / 2 - 0.05, 1.0, z + 0.3), frame, r, 0.02);
    }
  } else if (form.extra === 'sandbags') {
    // sandbags piled under the front windows, three courses
    for (const o of front) for (let k = 0; k < 3; k++) colored(out, mbox(o.w + 0.4, 0.24, 0.4, 0.07).translate(o.u, 0.12 + k * 0.24, d / 2 + 0.22), toneOf(0x8e7f5e, 1 - (k % 2) * 0.05), r, 0.06);
  } else if (form.extra === 'flagpole') {
    // the flagpole on its footing by the porch, the flag hanging from its head (world-flags-278: no nation's flag, the
    // uplands' world flag, worldFlags.ts 'march')
    const px = w / 2 + 0.45, pz = d / 2 + 0.6;
    colored(out, mbox(0.5, 0.2, 0.5).translate(px, 0.1, pz), conc, r, 0.03);
    colored(out, cylinder(0.04, 0.065, 5.0, 6).translate(px, 2.7, pz), 0xc8c8c4, r, 0.02);
    out.push(worldFlagGeometry('march', (u, v, lift) => [px + lift, 4.575 + v * 0.51, pz - 0.04 - u * 0.82], 0.82 / 0.51, 'franconian border post'));
  }
  return mergeConnectedStructure('securityoffice', out);
}

// ---------------------------------------------------------------------------------------------------------------------
// (the looks lane's r2 sweep, 2026-10-16: "no dark quads standing in for openings") a wall cut for its openings — the
// slab's own sides are the reveals — and what sits in each cut: the casing round it, its sill, the glass or the leaf set
// back into the reveal, so nothing dark lies on a face with the wall right behind it.

/** An opening in a wall: `u` along the face (onFace's frame), `y` its centre (a door's foot is the ground), `w` x `h`. */
interface WallOpening { u: number; y: number; w: number; h: number }

/**
 * A wall slab cut for its openings, laid on a face as onFace lays its parts: its foot from -half to +half on the ground,
 * `top` its head back from +half to -half (symmetric about u = 0: a level head or an arch), `doors` notched up from the
 * foot, `holes` cut through. Its outer face on the face's plane (`at`), its inner face `t` behind; the cut's own sides are
 * the openings' reveals.
 */
function cutWallSlab(axis: 'x' | 'z', side: 1 | -1, at: number, half: number, top: ReadonlyArray<readonly [number, number]>,
  doors: readonly WallOpening[], holes: readonly WallOpening[], t: number): THREE.BufferGeometry {
  // (built facing +z, then turned onto its face: two of the four turns mirror u, so the openings are mirrored first)
  const m = (axis === 'z') === (side > 0) ? 1 : -1;
  const pts = [new THREE.Vector2(-half, 0)];
  for (const o of [...doors].map((o) => ({ ...o, u: o.u * m })).sort((a, b) => a.u - b.u)) {
    pts.push(new THREE.Vector2(o.u - o.w / 2, 0), new THREE.Vector2(o.u - o.w / 2, o.h),
      new THREE.Vector2(o.u + o.w / 2, o.h), new THREE.Vector2(o.u + o.w / 2, 0));
  }
  pts.push(new THREE.Vector2(half, 0));
  for (const [u, y] of top) pts.push(new THREE.Vector2(u, y));
  const shape = new THREE.Shape(pts);
  for (const o of holes) {
    const x0 = o.u * m - o.w / 2, x1 = o.u * m + o.w / 2, y0 = o.y - o.h / 2, y1 = o.y + o.h / 2;
    shape.holes.push(new THREE.Path([new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y0), new THREE.Vector2(x1, y1), new THREE.Vector2(x0, y1)]));
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -t);
  g.rotateY(axis === 'z' ? (side > 0 ? 0 : Math.PI) : (side > 0 ? Math.PI / 2 : -Math.PI / 2));
  if (axis === 'z') g.translate(0, 0, side * at); else g.translate(side * at, 0, 0);
  return scaleUV(g, 0.55, 0.55);
}

/**
 * A window in its cut (cutWallSlab): the casing standing proud round it, the sill under it, the glass set back `set`
 * into the reveal (a night aperture unless `dark`), a mullion before the glass and `bars` bars across the cut.
 */
function cutWindow(out: THREE.BufferGeometry[], axis: 'x' | 'z', side: 1 | -1, at: number, o: WallOpening, set: number,
  frame: number, pane: number, sill: number, r: Rng, opts: { bars?: number; dark?: boolean; mullion?: boolean } = {}): void {
  const f = onFace(axis, side, at), normal: [number, number, number] = axis === 'z' ? [0, 0, side] : [side, 0, 0];
  const glass = f(o.w, o.h, 0.03, o.u, o.y, -set);
  colored(out, opts.dark ? glass : markWorldAperture(glass, normal), pane, r, 0.03);
  for (const s of [-1, 1]) colored(out, f(0.09, o.h + 0.18, 0.07, o.u + s * (o.w / 2 + 0.045), o.y, 0.035), frame, r, 0.02);
  colored(out, f(o.w + 0.18, 0.09, 0.07, o.u, o.y + o.h / 2 + 0.045, 0.035), frame, r, 0.02);
  colored(out, f(o.w + 0.3, 0.06, set + 0.2, o.u, o.y - o.h / 2 - 0.03, 0.2 - (set + 0.2) / 2), sill, r, 0.02);
  if (opts.mullion !== false) colored(out, f(0.05, o.h, 0.05, o.u, o.y, -set + 0.04), frame, r, 0.02);
  for (let k = 0; k < (opts.bars ?? 0); k++) colored(out, f(0.025, o.h, 0.025, o.u - o.w / 2 + (k + 1) * o.w / ((opts.bars ?? 0) + 1), o.y, -0.04), 0x2a2d30, r, 0.02);
}

/** A hue scaled in value (a leaf, a lintel or a ledge painted near its wall's tone, never a dark patch on it). */
function toneOf(hex: number, k: number): number {
  _color.set(hex).multiplyScalar(k);
  return _color.getHex();
}

/** (dome-detail-275) The Quonset's arch in 18 facets (it was 10: the hut read as a polygon at 30 m), its ribs and ends on it; at 12-16 its 1.5-2 m collision band certified under 90 (structureCollision), at 18 over 91. */
const QUONSET_SEGS = 18;

/**
 * The Quonset's skin: the corrugated sheet round the arch as a band `skin` thick (the arch's polygon in `segs` facets),
 * open at its ends to the end walls set in it; its UVs run the sheet's ribs across the length. (dome-detail-275) Its outer
 * face laid sheet by sheet — `zs` the sheets' joints along the hut, `rows` the laps' angles up the arch — each sheet its
 * own facets and `tone(row, sheet)` its own paint factor (in userData.sheetTone, a factor a vertex, for the caller to lay
 * over its paint); its normals the arch's own, so it shades round. Non-indexed, wound outward.
 */
function quonsetShell(R: number, H: number, skin: number, d: number, segs: number, zs: readonly number[], rows: readonly number[],
  tone: (row: number, sheet: number) => number): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uvs: number[] = [], k: number[] = [];
  const angle = (i: number): number => Math.PI - i * Math.PI / segs;
  // the arch's arc length to each facet's foot (the sheet's v), the outer ellipse's normal at an angle
  const arc: number[] = [0];
  for (let i = 0; i < segs; i++) arc.push(arc[i] + Math.hypot(R * (Math.cos(angle(i + 1)) - Math.cos(angle(i))), H * (Math.sin(angle(i + 1)) - Math.sin(angle(i)))));
  const nAt = (a: number, rr: number, hh: number, sgn: number): [number, number, number] => {
    const nx = Math.cos(a) / rr, ny = Math.sin(a) / hh, l = Math.hypot(nx, ny);
    return [sgn * nx / l, sgn * ny / l, 0];
  };
  type V = { p: [number, number, number]; n: [number, number, number]; uv: [number, number] };
  /** a triangle, turned to face `out` (its winding read from its own normal) */
  const tri = (a: V, b: V, c: V, out: [number, number, number], f: number): void => {
    const ux = b.p[0] - a.p[0], uy = b.p[1] - a.p[1], uz = b.p[2] - a.p[2], vx = c.p[0] - a.p[0], vy = c.p[1] - a.p[1], vz = c.p[2] - a.p[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const order = nx * out[0] + ny * out[1] + nz * out[2] >= 0 ? [a, b, c] : [a, c, b];
    for (const q of order) { pos.push(...q.p); nor.push(...q.n); uvs.push(...q.uv); k.push(f); }
  };
  const quad = (a: V, b: V, c: V, e: V, out: [number, number, number], f = 1): void => { tri(a, b, c, out, f); tri(a, c, e, out, f); };
  const ring = (i: number, rr: number, hh: number, z: number, sgn: number): V => {
    const a = angle(i);
    return { p: [Math.cos(a) * rr, Math.sin(a) * hh, z], n: nAt(a, rr, hh, sgn), uv: [z * 0.55, arc[i] * 0.55] };
  };
  const rowOf = (a: number): number => rows.filter((r) => r < Math.PI - a).length;
  for (let i = 0; i < segs; i++) {
    const am = (angle(i) + angle(i + 1)) / 2, out = nAt(am, R, H, 1), row = rowOf(am);
    // the outer sheet, a sheet at a time along the hut
    for (let j = 0; j + 1 < zs.length; j++) {
      quad(ring(i, R, H, zs[j], 1), ring(i + 1, R, H, zs[j], 1), ring(i + 1, R, H, zs[j + 1], 1), ring(i, R, H, zs[j + 1], 1), out, tone(row, j));
    }
    // the inner face whole, the rims at the two mouths
    const inn: [number, number, number] = [-out[0], -out[1], 0];
    quad(ring(i, R - skin, H - skin, -d / 2, -1), ring(i + 1, R - skin, H - skin, -d / 2, -1), ring(i + 1, R - skin, H - skin, d / 2, -1), ring(i, R - skin, H - skin, d / 2, -1), inn, 0.85);
    for (const zz of [-1, 1]) {
      const z = zz * d / 2;
      const o0 = ring(i, R, H, z, 1), o1 = ring(i + 1, R, H, z, 1), i0 = ring(i, R - skin, H - skin, z, 1), i1 = ring(i + 1, R - skin, H - skin, z, 1);
      const nz: [number, number, number] = [0, 0, zz];
      for (const v of [o0, o1, i0, i1]) { v.n = nz; v.uv = [v.p[0] * 0.55, v.p[1] * 0.55]; }
      quad(o0, o1, i1, i0, nz, 0.9);
    }
  }
  // the two feet on the ground
  for (const [i, sx] of [[0, -1], [segs, 1]] as const) {
    const dn: [number, number, number] = [0, -1, 0];
    const v = (rr: number, z: number): V => ({ p: [sx * rr, Math.sin(angle(i)) * H, z], n: dn, uv: [z * 0.55, rr * 0.55] });
    quad(v(R, -d / 2), v(R - skin, -d / 2), v(R - skin, d / 2), v(R, d / 2), dn, 0.8);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.userData.sheetTone = Float32Array.from(k);
  return g;
}

/** (dome-detail-275) Lay a part's per-vertex paint factors (userData.sheetTone) over the paint colored() gave it. */
function toneSheets<T extends THREE.BufferGeometry>(geo: T): T {
  const f = geo.userData.sheetTone as Float32Array | undefined, col = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!f || !col) return geo;
  for (let i = 0; i < col.count; i++) col.setXYZ(i, Math.min(1, col.getX(i) * f[i]), Math.min(1, col.getY(i) * f[i]), Math.min(1, col.getZ(i) * f[i]));
  delete geo.userData.sheetTone;
  return geo;
}

/**
 * A rib round the Quonset's arch, `width` along the hut and standing `proud` off the sheet: its crown and its two flanks
 * on the arch's own polygon (the sheet's face under it is the shell's), non-indexed.
 */
function archBand(R: number, H: number, width: number, proud: number, segs = QUONSET_SEGS): THREE.BufferGeometry {
  const pos: number[] = [], z0 = -width / 2, z1 = width / 2;
  const at = (a: number, k: number): [number, number] => [Math.cos(a) * (R + k), Math.sin(a) * (H + k)];
  const quad = (a: number[], b: number[], c: number[], e: number[]) => pos.push(...a, ...b, ...c, ...a, ...c, ...e);
  for (let i = 0; i < segs; i++) {
    const a0 = Math.PI - i * Math.PI / segs, a1 = Math.PI - (i + 1) * Math.PI / segs;
    const [ox0, oy0] = at(a0, proud), [ox1, oy1] = at(a1, proud), [ix0, iy0] = at(a0, 0), [ix1, iy1] = at(a1, 0);
    quad([ox0, oy0, z1], [ox1, oy1, z1], [ox1, oy1, z0], [ox0, oy0, z0]);
    quad([ix0, iy0, z1], [ix1, iy1, z1], [ox1, oy1, z1], [ox0, oy0, z1]);
    quad([ox0, oy0, z0], [ox1, oy1, z0], [ix1, iy1, z0], [ix0, iy0, z0]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const uvs: number[] = [];
  for (let i = 0; i < pos.length; i += 3) uvs.push((pos[i] + pos[i + 2]) * 0.55, pos[i + 1] * 0.55);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

/**
 * A kit's Quonset (props #1, the huts' r2 round, 2026-10-14; the r2 sweep, 2026-10-16: "one form on 9 regions"): its sheet's
 * paint or rust, and its region's own build — the ends' construction, the door end's doors, the windows, the vents, how
 * deep the ends stand in the arch, the stoves' flues, the work round it.
 */
interface QuonsetStyle {
  sheet: Palette;
  end: number;
  /** the ends: timber studs under battens, concrete block on its piers, brick with its piers and lintels, sheet on a frame */
  ends: 'board' | 'block' | 'brick' | 'sheet';
  /** the door end's doors: a hinged pair, a sliding leaf on its track, a wicket door, a roller shutter */
  door: 'double' | 'sliding' | 'wicket' | 'roller';
  /** the windows in the door end and in the back end */
  windows: readonly [number, number];
  /** a louvre under the crown in each end, or ventilator cowls on the crown */
  vent: 'louvre' | 'cowl';
  /** how far the ends stand inside the arch's mouth (its hood over the door) */
  recess: number;
  flues: number;
  /** the region's own work round it: sandbag blast walls, the windows bagged up, snow drifts, a stone skirt */
  extra?: 'blastwalls' | 'baggedwindows' | 'drifts' | 'skirt';
}
const QUONSET_DEFAULT: QuonsetStyle = {
  sheet: PAL.steel, end: 0x5b6264, ends: 'board', door: 'double', windows: [2, 2], vent: 'louvre', recess: 0.05, flues: 1,
};
const QUONSET_STYLES: Readonly<Record<string, QuonsetStyle>> = {
  // Hostomel, 2022: a Soviet store's silicate-brick ends, its hinged steel doors, sandbag blast walls either side of them
  hostomel: { sheet: [0x4f5a44, 0x56614a, 0x3e4636], end: 0x6a6a5e, ends: 'brick', door: 'double', windows: [2, 2], vent: 'louvre', recess: 0.05, flues: 1, extra: 'blastwalls' },
  // Kyushu: the occupation's hut, timber ends set back under the arch's hood, a sliding door on its track, a cowl
  kyushu: { sheet: [0xa8acae, 0xb4b8ba, 0x8a8e90], end: 0x8a8c88, ends: 'board', door: 'sliding', windows: [1, 4], vent: 'cowl', recess: 0.55, flues: 1 },
  // Queenstown: the mine's store in rusted iron, its ends sheeted on a frame, a wicket door, the forge's and the stove's flues
  queenstown: { sheet: [0x7a5a46, 0x8a6a50, 0x6a4c3c], end: 0x5a4a3a, ends: 'sheet', door: 'wicket', windows: [2, 2], vent: 'louvre', recess: 0.05, flues: 2 },
  // the Saar: a Nissen's brick ends, four lights at the back, its foot on a brick skirt
  saar: { sheet: [0x3e3e3c, 0x464644, 0x343432], end: 0x7a4232, ends: 'brick', door: 'double', windows: [2, 4], vent: 'louvre', recess: 0.05, flues: 1, extra: 'skirt' },
  // the Ruhr: the works' store, its brick end shut by a roller shutter, cowls on the crown
  ruhr: { sheet: [0x3e3e3c, 0x464644, 0x343432], end: 0x6e3a2e, ends: 'brick', door: 'roller', windows: [0, 2], vent: 'cowl', recess: 0.05, flues: 1 },
  // Sarajevo, the siege: block ends rendered pale, a wicket door, the windows bagged up to their sills
  sarajevo: { sheet: [0xd8d6ce, 0xcecbc2, 0x8a8a84], end: 0xb8b6ae, ends: 'block', door: 'wicket', windows: [2, 2], vent: 'louvre', recess: 0.05, flues: 1, extra: 'baggedwindows' },
  // Glen Canyon, the dam's camp: the stock Quonset, plywood ends on studs, its double doors, no stove in the desert
  glencanyon: { sheet: [0xa8acae, 0xb4b8ba, 0x8a8e90], end: 0xb4ad9f, ends: 'board', door: 'double', windows: [2, 4], vent: 'louvre', recess: 0.05, flues: 0 },
  // the arctic station: insulated sheet ends deep under the hood, a wicket door, two stoves, the drifts banked on it
  arctic: { sheet: [0xa23a2c, 0xa8402f, 0x963428], end: 0xd8d8d0, ends: 'sheet', door: 'wicket', windows: [2, 0], vent: 'cowl', recess: 0.7, flues: 2, extra: 'drifts' },
  // Nordland: red-painted panel ends set under the arch, double doors, the foot on a dry-stone skirt against the frost
  nordland: { sheet: [0x3e3e3c, 0x464644, 0x343432], end: 0x8a2e22, ends: 'board', door: 'double', windows: [2, 2], vent: 'louvre', recess: 0.3, flues: 1, extra: 'skirt' },
  tselina: { sheet: [0x9c9b93, 0x8d8c85, 0xa8a69d], end: 0xd8d0bc, ends: 'block', door: 'double', windows: [2, 2], vent: 'louvre', recess: 0.05, flues: 1 },
};

/**
 * The Quonset hut: the corrugated arch with its ribs standing proud every bay and its seams along the length, open at its
 * mouths to the ends set in them; each end a wall cut for its openings (its region's boards, block, brick or sheet), the
 * door end's doors in their frame, the windows in their casings with sills and the glass set back, the louvre under the
 * crown; the stoves' flues through the shell, the base skirts, the threshold, the region's work round it.
 */
function makeQuonsetHutCraft(rng: Rng, style: QuonsetStyle = QUONSET_DEFAULT): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], s = style, p = s.sheet, w = 6.8, d = 11.5, h = 3.8, r = rng;
  const frame = 0x2c3236, pane = 0x6f8790, rib = 0x3b4246, steel = 0x1f2326;
  const R = w / 2, H = h - 0.12, skin = 0.06, Ri = R - skin, Hi = H - skin;
  // (the triage round, 2026-10-16: the door leaves' ledges and braces broke the 1.0-1.5 m collision band's certification)
  // the leaves' ledges, braces, straps and handles are dressing on the leaf, which collides: drawn, no collision part
  const dressing = <T extends THREE.BufferGeometry>(geo: T): T => { geo.userData.noCollision = true; return geo; };
  // (and the battens on a board end are dressing on it; a course of sandbags collides as its hull, a box, not its eased
  // section's slices)
  const hull = <T extends THREE.BufferGeometry>(geo: T): T => { geo.userData.collisionHull = true; return geo; };
  const archY = (x: number) => H * Math.sqrt(Math.max(0, 1 - (x / R) ** 2));
  const innerY = (x: number) => Hi * Math.sqrt(Math.max(0, 1 - (x / Ri) ** 2));
  // (dome-detail-275) the sheets: their joints under the ribs and midway between them, their laps at the seams; each
  // sheet its own shade, the rows at the foot dulled by the splash and the crown's bleached by the sun, a patched sheet here
  // and there a shade off its neighbours (a hash of its place: no stream draw)
  const ribZ = Array.from({ length: 7 }, (_, k) => -d / 2 + 1.0 + k * (d - 2.0) / 6), laps = [0.42, 0.85, 1.25, 1.57, 1.89, 2.29, 2.72];
  const sheetZ = [-d / 2, ...ribZ.flatMap((z, k) => (k < 6 ? [z, (z + ribZ[k + 1]) / 2] : [z])), d / 2];
  const rowTone = [0.84, 0.93, 1.0, 1.04, 1.04, 1.0, 0.93, 0.84];
  const sheetTone = (row: number, sheet: number): number => {
    const h0 = cellHash(row * 31 + 7, sheet), patch = cellHash(sheet * 17 + 3, row) > 0.94 ? (h0 > 0.5 ? 1.14 : 0.8) : 1;
    return rowTone[row] * (1 + (h0 - 0.5) * 0.12) * patch;
  };
  toneSheets(colored(out, quonsetShell(R, H, skin, d, QUONSET_SEGS, sheetZ, laps, sheetTone), p[0], r, 0.04));
  for (const z of ribZ) colored(out, archBand(R, H, 0.13, 0.06).translate(0, 0, z), rib, r, 0.04);
  for (const zs of [-1, 1]) colored(out, archBand(R, H, 0.16, 0.08).translate(0, 0, zs * (d / 2 - 0.08)), frame, r, 0.02);
  for (const a of laps) {
    colored(out, mbox(0.05, 0.05, d - 0.05).translate(Math.cos(a) * (R + 0.02), Math.sin(a) * (H + 0.02), 0), p[1], r, 0.02);
  }
  // the ends: each a wall set `recess` into the arch's mouth, cut for its openings, `t` thick
  const t = s.ends === 'brick' ? 0.34 : s.ends === 'block' ? 0.26 : 0.2, set = t * 0.55, at = d / 2 - s.recess;
  const top: Array<[number, number]> = [];
  for (let i = 1; i < QUONSET_SEGS; i++) { const a = i * Math.PI / QUONSET_SEGS; top.push([Math.cos(a) * Ri, Math.sin(a) * Hi]); }
  const DOORS = { double: { u: 0, w: 2.5, h: 2.5 }, sliding: { u: -1.0, w: 2.0, h: 2.3 }, wicket: { u: 0, w: 0.95, h: 2.1 }, roller: { u: 0, w: 3.0, h: 2.8 } };
  const dr = DOORS[s.door], door: WallOpening = { u: dr.u, y: dr.h / 2, w: dr.w, h: dr.h };
  const lights = (n: number, front: boolean): WallOpening[] => (n === 1 ? [{ u: 2.3, y: 1.6, w: 0.6, h: 0.7 }]
    : n === 2 ? [-2.0, 2.0].map((u) => ({ u, y: 1.75, w: 0.75, h: 0.8 }))
      : n === 4 && !front ? [-2.35, -0.95, 0.95, 2.35].map((u) => ({ u, y: Math.abs(u) > 2 ? 1.55 : 1.75, w: 0.62, h: 0.72 })) : []);
  const endTone = s.end, trim = toneOf(s.end, 0.88), leaf = toneOf(s.end, 0.92), sillTone = s.ends === 'brick' || s.ends === 'block' ? 0x9a9890 : trim;
  for (const zs of [-1, 1] as const) {
    const front = zs > 0, f = onFace('z', zs, at);
    const wins = lights(s.windows[front ? 0 : 1], front);
    const ventY = front ? Math.max(3.0, dr.h + 0.665) : 3.0;
    const vent: WallOpening | null = s.vent === 'louvre' && ventY + 0.37 < innerY(0.54) ? { u: 0, y: ventY, w: 0.9, h: 0.55 } : null;
    const holes = [...wins, ...(vent ? [vent] : [])];
    colored(out, cutWallSlab('z', zs, at, Ri, top, front ? [door] : [], holes, t), endTone, r, 0.05);
    // the end's own construction on its face, round its openings
    const cuts = [...holes, ...(front ? [door] : [])];
    /** The free spans of a member up the face at `u` (`hw` its half width), from the ground to `y1`, between the openings. */
    const spans = (u: number, hw: number, y1: number): Array<[number, number]> => {
      let runs: Array<[number, number]> = [[0, y1]];
      for (const o of cuts) {
        if (Math.abs(u - o.u) >= o.w / 2 + 0.12 + hw) continue;
        const c0 = o.y - o.h / 2 - 0.1, c1 = o.y + o.h / 2 + 0.12;
        runs = runs.flatMap(([a, b]) => [[a, Math.min(b, c0)], [Math.max(a, c1), b]] as Array<[number, number]>).filter(([a, b]) => b - a > 0.3);
      }
      return runs;
    };
    if (s.ends === 'board') {
      // the cover battens over the boards' joints
      for (let u = -Ri + 0.32; u < Ri - 0.3; u += 0.78) {
        for (const [a, b] of spans(u, 0.035, innerY(Math.abs(u) + 0.035) - 0.02)) dressing(colored(out, f(0.07, b - a, 0.04, u, (a + b) / 2, 0.02), trim, r, 0.03));
      }
    } else if (s.ends === 'sheet') {
      // the frame the sheet is fixed to: two posts to the arch, the girt either side of them
      for (const u of [-1.2, 1.2]) for (const [a, b] of spans(u, 0.06, innerY(Math.abs(u) + 0.06) - 0.02)) colored(out, f(0.12, b - a, 0.08, u, (a + b) / 2, 0.04), frame, r, 0.02);
      for (const sg of [-1, 1]) colored(out, f(1.04, 0.1, 0.08, sg * 1.78, 2.45, 0.04), frame, r, 0.02);
    } else {
      // the piers at the end's edges and the lintels over its openings
      const pier = s.ends === 'brick' ? 0.5 : 0.42;
      for (const sg of [-1, 1]) {
        const u = sg * (Ri - pier / 2 - 0.04), y1 = innerY(Math.abs(u) + pier / 2) - 0.02;
        colored(out, f(pier, y1, 0.12, u, y1 / 2, 0.06), trim, r, 0.04);
      }
      // (over the casing; a lintel the arch would cut is left out)
      for (const o of cuts) {
        if (o === vent || o.y + o.h / 2 + 0.31 > innerY(Math.abs(o.u) + o.w / 2 + 0.18)) continue;
        colored(out, f(o.w + 0.36, 0.18, 0.1, o.u, o.y + o.h / 2 + 0.21, 0.05), s.ends === 'brick' ? trim : 0x9a9890, r, 0.03);
      }
    }
    for (const o of wins) cutWindow(out, 'z', zs, at, o, set, frame, pane, sillTone, r, { mullion: o.w > 0.65 });
    if (vent) {
      // the louvre: its casing and three blades tipped out and down across the cut
      for (const sg of [-1, 1]) colored(out, f(0.08, vent.h + 0.16, 0.07, sg * (vent.w / 2 + 0.04), vent.y, 0.035), frame, r, 0.02);
      for (const sg of [-1, 1]) colored(out, f(vent.w, 0.08, 0.07, 0, vent.y + sg * (vent.h / 2 + 0.04), 0.035), frame, r, 0.02);
      for (let k = 0; k < 3; k++) {
        const blade = box(vent.w, 0.17, 0.025);
        blade.rotateX(-0.6 * zs);
        colored(out, blade.translate(0, vent.y - 0.17 + k * 0.17, zs * (at - set)), trim, r, 0.02);
      }
    }
    if (!front) continue;
    // the door end's doors in their frame
    const dw = dr.w, dh = dr.h, du = dr.u;
    for (const sg of [-1, 1]) colored(out, f(0.12, dh + 0.12, 0.1, du + sg * (dw / 2 + 0.06), (dh + 0.12) / 2, 0.05), frame, r, 0.02);
    colored(out, f(dw + 0.24, 0.12, 0.1, du, dh + 0.06, 0.05), frame, r, 0.02);
    if (s.door === 'double') {
      for (const sg of [-1, 1]) {
        const cx = du + sg * dw / 4, lw = dw / 2 - 0.01;
        colored(out, f(lw, dh - 0.02, 0.05, cx, (dh - 0.02) / 2, -set), leaf, r, 0.03);
        for (const y of [0.35, 1.25, 2.15]) dressing(colored(out, box(lw - 0.12, 0.12, 0.05).translate(cx, y, zs * (at - set + 0.05)), toneOf(leaf, 0.86), r, 0.02));
        for (const [y0, y1] of [[0.42, 1.18], [1.32, 2.08]]) dressing(colored(out, mbeam([cx - sg * 0.5, y0, zs * (at - set + 0.045)], [cx + sg * 0.5, y1, zs * (at - set + 0.045)], 0.08, 0.04), toneOf(leaf, 0.86), r, 0.02));
        for (const y of [0.5, 2.0]) dressing(colored(out, f(0.3, 0.05, 0.03, du + sg * (dw / 2 - 0.17), y, -set + 0.04), steel, r, 0.02));
      }
      dressing(colored(out, f(0.5, 0.06, 0.05, du, 1.25, -set + 0.07), steel, r, 0.02));
    } else if (s.door === 'sliding') {
      // the leaf hung on the face from its track, slid half open over the wall beside the opening
      const lw = dw + 0.2, cx = du + 0.95;
      colored(out, f(3.9, 0.1, 0.1, du + 0.85, dh + 0.18, 0.05), frame, r, 0.02);
      colored(out, f(lw, dh + 0.02, 0.05, cx, (dh + 0.02) / 2, 0.125), leaf, r, 0.03);
      for (const y of [0.4, dh - 0.4]) dressing(colored(out, box(lw - 0.1, 0.1, 0.05).translate(cx, y, zs * (at + 0.175)), toneOf(leaf, 0.86), r, 0.02));
      for (const sg of [-1, 1]) dressing(colored(out, f(0.06, 0.24, 0.06, cx + sg * (lw / 2 - 0.25), dh + 0.12, 0.13), steel, r, 0.02));
      dressing(colored(out, f(0.05, 0.4, 0.05, cx - lw / 2 + 0.15, 1.1, 0.175), steel, r, 0.02));
    } else if (s.door === 'wicket') {
      colored(out, f(dw - 0.02, dh - 0.02, 0.05, du, (dh - 0.02) / 2, -set), leaf, r, 0.03);
      for (const y of [0.4, 1.7]) dressing(colored(out, box(dw - 0.14, 0.12, 0.05).translate(du, y, zs * (at - set + 0.05)), toneOf(leaf, 0.86), r, 0.02));
      dressing(colored(out, f(0.05, 0.16, 0.06, du + dw / 2 - 0.14, 1.05, -set + 0.055), steel, r, 0.02));
    } else {
      // the roller shutter: its box over the head, the guides either side, the curtain down to a metre off the ground
      colored(out, f(dw + 0.4, 0.42, 0.36, du, dh + 0.33, 0.18), frame, r, 0.02);
      colored(out, f(dw - 0.02, dh - 1.0, 0.04, du, 1.0 + (dh - 1.0) / 2, -set), leaf, r, 0.03);
      colored(out, f(dw - 0.02, 0.08, 0.08, du, 1.0, -set), toneOf(leaf, 0.86), r, 0.02);
      for (let k = 1; k < 4; k++) dressing(colored(out, box(dw - 0.06, 0.035, 0.03).translate(du, 1.0 + k * (dh - 1.0) / 4, zs * (at - set + 0.035)), toneOf(leaf, 0.86), r, 0.02));
    }
    colored(out, mbox(Math.max(dw + 0.6, 3.0), 0.1, 0.5).translate(du, 0.05, zs * (at + 0.25)), 0x6f7275, r, 0.03);
  }
  // the base skirts along the sheet's foot (a stone one where the region lays it)
  for (const side of [-1, 1]) {
    if (s.extra === 'skirt') colored(out, mbox(0.32, 0.5, d - 0.3).translate(side * (R + 0.14), 0.25, 0), 0x7d7a72, r, 0.05);
    else colored(out, mbox(0.08, 0.34, d - 0.1).translate(side * (w / 2 - 0.02), 0.17, 0), p[2], r, 0.03);
  }
  // the stoves' flues through the shell and the ventilator cowls on the crown
  for (const [fx, fz] of [[1.5, -d * 0.28], [-1.6, d * 0.12]].slice(0, s.flues)) {
    const shellY = archY(fx);
    colored(out, cylinder(0.09, 0.09, 0.8, 8).translate(fx, shellY + 0.2, fz), p[2], r, 0.03);
    colored(out, cylinder(0.16, 0.16, 0.12, 8).translate(fx, shellY + 0.64, fz), p[2], r, 0.03);
  }
  if (s.vent === 'cowl') for (const z of [-d * 0.22, d * 0.22]) {
    colored(out, cylinder(0.2, 0.24, 0.27, 8).translate(0, H + 0.105, z), p[2], r, 0.03);
    colored(out, cylinder(0.32, 0.32, 0.06, 8).translate(0, H + 0.27, z), p[1], r, 0.03);
  }
  if (s.extra !== 'drifts') {
    // (dome-detail-275) the hut on its concrete pad, proud of the sheet's foot all round (drawn, no collision part), and the
    // stove's oil drums against the back end
    dressing(colored(out, mslab(w + 0.5, 0.12, d + 0.3).translate(0, 0.01, 0), 0x8a8780, r, 0.06));
    for (const [u, c] of [[-0.34, 0x4c5a3c], [0.34, 0x6a4a32]] as const) {
      // (against the end's face, inside the family's 0.4 m margin: regionalArchitecture)
      dressing(colored(out, cylinder(0.29, 0.29, 0.88, 12).translate(u, 0.07 + 0.44, -(at + 0.24)), c, r, 0.05));
      for (const y of [0.3, 0.6]) dressing(colored(out, cylinder(0.3, 0.3, 0.035, 12).translate(u, 0.07 + y, -(at + 0.24)), toneOf(c, 0.8), r, 0.03));
    }
  }
  const bag = 0x8e7f5e;
  if (s.extra === 'blastwalls') {
    // the blast walls: sandbags three courses high either side of the doors, and along the door half's flanks
    for (const sg of [-1, 1]) {
      for (let k = 0; k < 3; k++) hull(colored(out, mbox(1.6, 0.22, 0.4, 0.07).translate(sg * 2.45, 0.11 + k * 0.22, at + 0.22), toneOf(bag, 1 - k * 0.04), r, 0.06));
      for (let k = 0; k < 2; k++) hull(colored(out, mbox(0.4, 0.22, 4.6, 0.07).translate(sg * (R + 0.24), 0.11 + k * 0.22, at - 2.6), toneOf(bag, 1 - k * 0.05), r, 0.06));
    }
  } else if (s.extra === 'baggedwindows') {
    // the windows bagged up to their sills
    for (const zs of [-1, 1]) for (const o of lights(s.windows[zs > 0 ? 0 : 1], zs > 0)) {
      for (let k = 0; k < 4; k++) hull(colored(out, mbox(o.w + 0.5, 0.26, 0.42, 0.07).translate(o.u, 0.13 + k * 0.26, zs * (at + 0.22)), toneOf(bag, 1 - (k % 2) * 0.05), r, 0.06));
    }
  } else if (s.extra === 'drifts') {
    // the drifts banked against both flanks and the back end
    for (const side of [-1, 1]) {
      const profile = [[R - 0.3, 0], [R + 0.45, 0], [R - 0.12, 0.85], [R - 0.3, 0.9]].map(([x, y]) => new THREE.Vector2(side * x, y));
      const drift = new THREE.ExtrudeGeometry(new THREE.Shape(profile), { depth: d - 1.2, bevelEnabled: false });
      colored(out, scaleUV(drift.translate(0, 0, -(d - 1.2) / 2), 0.4, 0.4), 0xe4eaec, r, 0.03);
    }
    const back = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.45, 0), new THREE.Vector2(0, 0.7)]), { depth: 2 * Ri - 0.6, bevelEnabled: false });
    back.translate(0, 0, -(2 * Ri - 0.6) / 2).rotateY(Math.PI / 2).translate(0, 0, -at);
    colored(out, scaleUV(back, 0.4, 0.4), 0xe4eaec, r, 0.03);
  }
  return mergeConnectedStructure('quonsethut', out);
}

/**
 * A cloth panel between four corners (a0 a1 along u, b0 b1 the far edge), sagging `sag` metres along `down` at its middle
 * (tension at its edges, where the poles, the ridge and the guys hold it), drawn both sides. `bays` > 1 sags it once a
 * bay along v (one sheet over a ward's length, pulled taut at every bay line).
 */
function clothPanel(a0: readonly number[], a1: readonly number[], b1: readonly number[], b0: readonly number[], nu: number, nv: number,
  sag: number, down: readonly number[], bays = 1): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, nu, nv), pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) + 0.5, v = pos.getY(i) + 0.5, s = sag * Math.sin(Math.PI * u) * (0.35 + 0.65 * Math.abs(Math.sin(Math.PI * v * bays)));
    const at = (k: number) => (1 - v) * ((1 - u) * a0[k] + u * a1[k]) + v * ((1 - u) * b0[k] + u * b1[k]) + s * down[k];
    pos.setXYZ(i, at(0), at(1), at(2));
  }
  g.computeVertexNormals();
  const back = g.clone(), idx = back.index!.array as Uint16Array | Uint32Array;
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  back.computeVertexNormals();
  const both = mergeGeometries([g.toNonIndexed(), back.toNonIndexed()], false)!;
  g.dispose(); back.dispose();
  return both;
}

/** (dome-detail-275) A clothPanel's four corners (a0, a1, b1, b0), as clothPatch takes them. */
type ClothCorners = readonly [readonly number[], readonly number[], readonly number[], readonly number[]];

/**
 * (dome-detail-275) A patch laid on a clothPanel's upper face (its `up` side) — a tape, a seam's band, a painted field —
 * over the panel's (u, v) area [u0, u1] x [v0, v1] in `nu` x `nv` cells, each vertex on the panel's own triangles (its
 * nu0 x nv0 grid, the sag at its nodes as clothPanel lays it) and `lift` off them along the panel's plane normal, so it
 * neither sinks into the cloth's folds nor floats over its sag. One face, wound to `up`.
 */
function clothPatch(a0: readonly number[], a1: readonly number[], b1: readonly number[], b0: readonly number[], nu0: number, nv0: number,
  sag: number, down: readonly number[], bays: number, area: readonly [number, number, number, number], nu: number, nv: number,
  lift: number, up: readonly number[]): THREE.BufferGeometry {
  const node = (u: number, v: number): number[] => {
    const f = sag * Math.sin(Math.PI * u) * (0.35 + 0.65 * Math.abs(Math.sin(Math.PI * v * bays)));
    return [0, 1, 2].map((k) => (1 - v) * ((1 - u) * a0[k] + u * a1[k]) + v * ((1 - u) * b0[k] + u * b1[k]) + f * down[k]);
  };
  // the panel's plane normal, turned to `up`
  const e1 = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]], e2 = [b0[0] - a0[0], b0[1] - a0[1], b0[2] - a0[2]];
  let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
  const nl = Math.hypot(n[0], n[1], n[2]) || 1, ns = n[0] * up[0] + n[1] * up[1] + n[2] * up[2] >= 0 ? 1 / nl : -1 / nl;
  n = n.map((c) => c * ns);
  /** the cloth's point at (u, v) on its triangles (PlaneGeometry's cells, split on their b-d diagonal) */
  const on = (u: number, v: number): number[] => {
    const ix = Math.min(nu0 - 1, Math.max(0, Math.floor(u * nu0))), iy = Math.min(nv0 - 1, Math.max(0, Math.floor((1 - v) * nv0)));
    const ua = ix / nu0, ub = (ix + 1) / nu0, vt = 1 - iy / nv0, vb = 1 - (iy + 1) / nv0;
    const sx = (u - ua) * nu0, q = (vt - v) * nv0;
    const A = node(ua, vt), B = node(ua, vb), C = node(ub, vb), D = node(ub, vt);
    const p = sx + q <= 1 ? A.map((c, k) => c + sx * (D[k] - c) + q * (B[k] - c)) : C.map((c, k) => c + (1 - sx) * (B[k] - c) + (1 - q) * (D[k] - c));
    return p.map((c, k) => c + lift * n[k]);
  };
  const [u0, u1, v0, v1] = area, pos: number[] = [], nor: number[] = [], uvs: number[] = [];
  const put = (q: number[]): void => { pos.push(q[0], q[1], q[2]); nor.push(n[0], n[1], n[2]); uvs.push(q[0] * 0.5 + q[2] * 0.5, q[1] * 0.5); };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const ua = u0 + (u1 - u0) * i / nu, ub = u0 + (u1 - u0) * (i + 1) / nu, va = v0 + (v1 - v0) * j / nv, vb = v0 + (v1 - v0) * (j + 1) / nv;
    const P = [on(ua, va), on(ub, va), on(ub, vb), on(ua, vb)];
    for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]]) {
      const x = [P[b][0] - P[a][0], P[b][1] - P[a][1], P[b][2] - P[a][2]], y = [P[c][0] - P[a][0], P[c][1] - P[a][1], P[c][2] - P[a][2]];
      const tn = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
      for (const k of tn[0] * n[0] + tn[1] * n[1] + tn[2] * n[2] >= 0 ? [a, b, c] : [a, c, b]) put(P[k]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

/**
 * The desert tent: canvas on its frame, held taut where it is held — the ridge pole on its two uprights, the eave poles
 * and the guys at every bay line pulling the cloth there, the roof and the walls sagging between them; the webbing over
 * the roof at the bay lines, the valance along the eaves, the gables, the door with its flaps rolled up and tied, the side
 * windows' flaps rolled over them, the guy lines to their pegs, the ground sheet before the door, the sandbag skirt.
 */
// (props #1: the desert tent stays in plain boxes — cloth, its bags' skirt and its poles — its collision band certifies
// over 90 only so; 39 % of it box-only, under the r2 standard's 60 %)
// (the r2 sweep, 2026-10-16) Its region's form: the ksar's as here, Siwa's under its sun fly behind a jarid fence, the
// trading post's a wall tent on its board platform with a stove (TENT_ARMIES desert).
function makeDesertTentCraft(rng: Rng, style?: TentStyle): THREE.BufferGeometry {
  const ds = style?.desert ?? {};
  const out: THREE.BufferGeometry[] = [], p = style?.canvas ?? PAL.desert, w = 4.8, d = 7.0, wall = ds.wall ?? 0.8, rise = ds.rise ?? 1.95, bays = 3, bay = d / bays;
  const r = rng;
  // (the r2 sweep, 2026-10-16: the side windows and the door read as dark plates on the cloth) the windows are cut
  // through the wall cloth — its pieces round them, the gauze set back in the opening — and the door's opening runs up
  // into the front gable, the tent's inside behind it
  const winY0 = wall * 0.4, winH = wall * 0.4, winW = 0.9;
  // (the triage round, 2026-10-16: the cut windows' pieces put the foot band past the collision's dense-source limit)
  // the tent's fine dressing — the gauze, the ropes and webbing, the rolled flaps, the door's tape — is drawn and no
  // collision part (merge's noCollisionVertices); the cloth, the poles, the bags and the fence collide as before
  const dress = <T extends THREE.BufferGeometry>(geo: T): T => { geo.userData.noCollision = true; return geo; };
  const rope = 0x8a7c62, web = 0x7c6c50;
  const ridgeY = wall + rise;
  for (const side of [-1, 1]) for (let k = 0; k < bays; k++) {
    const z0 = -d / 2 + k * bay, z1 = z0 + bay, ex = side * (w / 2), wx = side * (w / 2 + 0.05);
    // the roof cloth from the eave to the ridge, sagging between the bay lines
    colored(out, clothPanel([ex, wall, z0], [0, ridgeY, z0], [0, ridgeY, z1], [ex, wall, z1], 4, 6, 0.12, [0, -1, 0]), k % 2 ? p[1] : p[0], r, 0.012);
    // (dome-detail-275) the cloth's make on its face: the seams between its widths down the slope, the doubled band along
    // the ridge (clothPatch, on its sag; drawn, no collision part)
    const roofPanel: ClothCorners = [[ex, wall, z0], [0, ridgeY, z0], [0, ridgeY, z1], [ex, wall, z1]];
    for (const v of [1 / 3, 2 / 3]) {
      dress(colored(out, clothPatch(...roofPanel, 4, 6, 0.12, [0, -1, 0], 1, [0.03, 0.97, v - 0.025 / bay, v + 0.025 / bay], 4, 1, 0.015, [0, 1, 0]), toneOf(p[k % 2 ? 1 : 0], 0.86), r, 0.02));
    }
    dress(colored(out, clothPatch(...roofPanel, 4, 6, 0.12, [0, -1, 0], 1, [0.9, 1, 0.0, 1.0], 1, 6, 0.015, [0, 1, 0]), toneOf(p[1], 0.82), r, 0.02));
    // the wall cloth pegged out, leaning a little from the eave to its foot (a panel a bay; the end bays' cut round their
    // windows, the gauze set back in each)
    const zc = (z0 + z1) / 2, bw = bay - 0.03;
    const lean = (geo: THREE.BufferGeometry) => { geo.rotateZ(side * 0.1); return geo.translate(wx + side * 0.02, wall / 2, zc); };
    if (k === 1) colored(out, lean(box(0.04, wall, bw)), p[0], r, 0.03);
    else {
      const pieces: Array<[number, number, number, number]> = [[0, winY0, -bw / 2, bw / 2], [winY0 + winH, wall, -bw / 2, bw / 2],
        [winY0, winY0 + winH, -bw / 2, -winW / 2], [winY0, winY0 + winH, winW / 2, bw / 2]];
      for (const [y0, y1, za, zb] of pieces) colored(out, lean(box(0.04, y1 - y0, zb - za).translate(0, (y0 + y1) / 2 - wall / 2, (za + zb) / 2)), p[1], r, 0.03);
      dress(colored(out, lean(box(0.012, winH, winW).translate(-side * 0.03, winY0 + winH / 2 - wall / 2, 0)), 0x3a352c, r, 0.02));
    }
  }
  // the back gable whole, the front one notched for the door's opening
  colored(out, gable(w, rise, 0.04).translate(0, wall, -(d / 2 - 0.02)), p[0], r, 0.05);
  {
    const hd = rise * 0.55, shape = new THREE.Shape();
    shape.moveTo(-w / 2, 0); shape.lineTo(-0.55, 0); shape.lineTo(-0.55, hd); shape.lineTo(0.55, hd); shape.lineTo(0.55, 0);
    shape.lineTo(w / 2, 0); shape.lineTo(0, rise); shape.closePath();
    const front = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
    colored(out, scaleUV(front, 0.5, 0.5).translate(0, wall, d / 2 - 0.04), p[0], r, 0.05);
  }
  colored(out, box(w, wall, 0.04).translate(0, wall / 2, -d / 2 + 0.02), p[0], r, 0.05);
  for (const sgn of [-1, 1]) colored(out, box(w / 2 - 0.55, wall, 0.04).translate(sgn * (w / 4 + 0.28), wall / 2, d / 2 - 0.02), p[0], r, 0.05);
  // the door: its opening's head (a webbing tape across), its two flaps rolled up and tied at the sides of the opening
  dress(colored(out, box(1.14, 0.05, 0.05).translate(0, wall + rise * 0.55 + 0.02, d / 2 - 0.0), web, r, 0.02));
  for (const s of [-1, 1]) dress(colored(out, box(0.15, wall + rise * 0.45, 0.13).translate(s * 0.6, (wall + rise * 0.45) / 2 + 0.05, d / 2 + 0.03), p[1], r, 0.05));
  // the fly over the door: canvas out from the gable on two poles
  // (a kit's tent keeps within the family's footprint and its 0.4 m margin: regionalArchitecture)
  const fz = d / 2, flyIn = wall + rise * 0.62, flyOut = wall + rise * 0.48, fo = style ? 1.1 : 1.35, fw = 1.0;
  colored(out, clothPanel([-fw, flyIn, fz + 0.02], [-fw, flyOut, fz + fo], [fw, flyOut, fz + fo], [fw, flyIn, fz + 0.02], 4, 4, 0.08, [0, -1, 0]), p[1], r, 0.012);
  for (const s of [-1, 1]) {
    colored(out, box(0.06, flyOut + 0.06, 0.06).translate(s * fw, (flyOut + 0.06) / 2, fz + fo), p[2], r, 0.03);
  }
  // the ridge pole on its uprights (the walls' poles inside the cloth)
  colored(out, box(0.08, 0.08, d + 0.4).translate(0, ridgeY, 0), p[2], r, 0.03);
  for (const zs of [-1, 1]) colored(out, box(0.1, ridgeY + 0.35, 0.1).translate(0, (ridgeY + 0.35) / 2, zs * (d / 2 + 0.1)), p[2], r, 0.03);
  for (const side of [-1, 1]) for (let k = 0; k <= bays; k++) {
    const z = -d / 2 + k * bay;
    // the webbing over the roof at the bay line, the guy from the eave to its peg
    dress(colored(out, mbeam([side * (w / 2), wall + 0.02, z], [0, ridgeY + 0.03, z], 0.025, 0.07), web, r, 0.03));
    dress(colored(out, mbeam([side * (w / 2 + 0.04), wall + 0.05, z], [side * (w / 2 + 1.0), 0.04, z], 0.022, 0.022), rope, r, 0.03));
  }
  // the valance along each eave, the side windows with their flaps rolled over them
  for (const side of [-1, 1]) {
    colored(out, box(0.05, 0.16, d).translate(side * (w / 2 + 0.03), wall - 0.02, 0), p[2], r, 0.04);
    for (const z of [-bay, bay]) {
      const roll = cylinder(0.06, 0.06, 1.0, 8); roll.rotateX(Math.PI / 2);
      // (on the leaning cloth's face: the wall's foot stands out, its head in)
      const ry = winY0 + winH + 0.06;
      dress(colored(out, roll.translate(side * (w / 2 + 0.09 - (ry - wall / 2) * Math.sin(0.1) + 0.055), ry, z), p[1], r, 0.04));
    }
  }
  for (const zs of [-1, 1]) dress(colored(out, mbeam([0, ridgeY + 0.3, zs * (d / 2 + 0.1)], [0, 0.04, zs * (d / 2 + (style ? 1.1 : 1.3))], 0.022, 0.022), rope, r, 0.03));
  colored(out, slab(3.4, 0.04, style ? 1.0 : 1.9).translate(0, 0.05, d / 2 + (style ? 0.65 : 1.05)), p[1], r, 0.06);
  if ((ds.skirt ?? 'bags') === 'bags') {
    // (a long sand bag a bay and a half: the band's footprint stays in few pieces)
    for (let k = 0; k < 6; k++) colored(out, box(0.34, 0.22, 1.12).translate(-w / 2 - 0.32, 0.11, -d / 2 + 0.6 + k * 1.16), 0xa89a76, r, 0.08);
  } else {
    // Siwa's windbreak: panels of palm ribs (jarid) lashed between palm-trunk posts along the weather side, a rail on top
    const fx = -w / 2 - 0.55, n = 5, span = (d - 0.6) / n;
    for (let k = 0; k <= n; k++) colored(out, cylinder(0.07, 0.08, 1.25, 6).translate(fx, 0.6, -d / 2 + 0.3 + k * span), 0x6e5a40, r, 0.06);
    for (let k = 0; k < n; k++) {
      const zc = -d / 2 + 0.3 + (k + 0.5) * span;
      colored(out, box(0.05, 1.05, span - 0.14).translate(fx, 0.55, zc), k % 2 ? 0x9a8458 : 0x8e7a50, r, 0.1);
      for (const yy of [0.3, 0.85]) colored(out, box(0.07, 0.04, span - 0.14).translate(fx + 0.045, yy, zc), 0x5e4c36, r, 0.05);
    }
  }
  if (ds.sunFly) {
    // the sun fly: a second roof of canvas over the first on spacers off the ridge pole, oversailing the eaves, its
    // edges guyed down to the eave line
    for (const side of [-1, 1]) {
      colored(out, clothPanel([side * (w / 2 + 0.22), wall + 0.18, -d / 2 - 0.15], [0, ridgeY + 0.28, -d / 2 - 0.15],
        [0, ridgeY + 0.28, d / 2 + 0.15], [side * (w / 2 + 0.22), wall + 0.18, d / 2 + 0.15], 3, 6, 0.06, [0, -1, 0], 3), side < 0 ? p[1] : p[0], r, 0.012);
      for (let k = 0; k <= bays; k++) dress(colored(out, mbeam([side * (w / 2 + 0.2), wall + 0.18, -d / 2 + k * bay], [side * (w / 2 + 0.03), wall + 0.02, -d / 2 + k * bay], 0.02, 0.02), rope, r, 0.03));
    }
    for (let k = 0; k <= bays; k++) colored(out, box(0.06, 0.26, 0.06).translate(0, ridgeY + 0.16, -d / 2 + k * bay), p[2], r, 0.03);
  }
  if (ds.platform) {
    // the board platform it is pitched on: its sleepers and its boards, the walls hanging outside its edge
    for (const z of [-d / 2 + 0.35, 0, d / 2 - 0.35]) colored(out, box(w - 0.2, 0.08, 0.12).translate(0, 0.04, z), 0x5a4a38, r, 0.05);
    for (let k = 0; k < 6; k++) colored(out, mbox((w - 0.2) / 6 - 0.012, 0.045, d - 0.15, 0.01).translate(-(w - 0.2) / 2 + (k + 0.5) * (w - 0.2) / 6, 0.1, 0), k % 2 ? 0x8a7458 : 0x7e6a50, r, 0.06);
  }
  if (ds.stove) {
    // the stove's pipe through the roof cloth by the ridge, its jack (the asbestos ring) and its rain cap
    const sx = 0.9, sz = -bay / 2, roofY = wall + rise * (1 - sx / (w / 2));
    colored(out, cylinder(0.06, 0.06, roofY + 0.9 - 0.4, 6).translate(sx, 0.4 + (roofY + 0.9 - 0.4) / 2, sz), 0x3a3a38, r, 0.03);
    colored(out, cylinder(0.16, 0.16, 0.04, 8).translate(sx, roofY + 0.02, sz), 0x8a8478, r, 0.03);
    colored(out, cylinder(0.13, 0.09, 0.1, 6).translate(sx, roofY + 0.95, sz), 0x3a3a38, r, 0.03);
    colored(out, box(0.5, 0.4, 0.4).translate(sx, 0.2 + (ds.platform ? 0.12 : 0), sz), 0x2e2e2c, r, 0.03);
  }
  // (dome-detail-275) the tent set into its ground: the sand shovelled onto the sod cloth along its lee wall's foot (a
  // tent on its platform has none), and the camp's water by the door — a drum and the jerrycans (drawn, no collision part)
  if (!ds.platform) {
    const sx = w / 2 + 0.03, berm = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.5, 0),
      new THREE.Vector2(0.3, 0.12), new THREE.Vector2(0.1, 0.2), new THREE.Vector2(0, 0.22)]), { depth: d - 0.2, bevelEnabled: false });
    dress(colored(out, scaleUV(berm, 0.5, 0.5).translate(0, -0.03, -(d - 0.2) / 2).translate(sx, 0, 0), toneOf(0xc2ae84, 0.95), r, 0.08));
  }
  const zd = d / 2 + 0.4;
  dress(colored(out, cylinder(0.29, 0.29, 0.88, 12).translate(1.6, 0.44, zd), 0x5a6448, r, 0.04));
  dress(colored(out, cylinder(0.3, 0.3, 0.04, 12).translate(1.6, 0.88, zd), 0x4a5240, r, 0.03));
  for (const [x, yaw] of [[-1.45, 0.2], [-1.85, -0.15]] as const) {
    const can = mbox(0.17, 0.47, 0.35, 0.02);
    can.rotateY(yaw);
    dress(colored(out, can.translate(x, 0.235, zd - 0.05), 0x5c5a3c, r, 0.04));
  }
  return mergeConnectedStructure('deserttent', out);
}

function makeCheckpointHut(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.steel, w = 4.0, d = 5.2, h = 3.0;
  colored(out, mbox(w, h, d).translate(0, h / 2, 0), p[0], rng);
  colored(out, pitchRoofPlane(mroof(w + 0.7, 0.16, d + 1.1), 'x', -1, 0.08, 'skillion')
    .translate(0, h + 0.08, 0), p[2], rng);
  for (const side of [-1, 1]) colored(out, markWorldAperture(box(0.08, 1.0, 2.7), [side, 0, 0])
    .translate(side * (w / 2 + 0.05), 1.95, 0), 0x718b90, rng);
  colored(out, mbox(2.5, 0.12, 1.8).translate(0, 0.12, d / 2 + 0.85), p[1], rng);
  for (const x of [-1.0, 1.0]) colored(out, mbox(0.12, 2.2, 0.12).translate(x, 1.15, d / 2 + 1.55), p[2], rng);
  colored(out, pitchSkillionRoof(mroof(2.8, 0.10, 2.0), 'z', 1, 0.12)
    .translate(0, 2.35, d / 2 + 0.9), p[1], rng);
  return mergeConnectedStructure('checkpointhut', out);
}

function makeSecurityOffice(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.urbanSteel, w = 7.2, d = 8.6, h = 4.8;
  colored(out, mbox(w, h, d).translate(0, h / 2, 0), p[0], rng);
  colored(out, mslab(w + 0.55, 0.24, d + 0.55).translate(0, h + 0.08, 0), p[2], rng);
  for (const side of [-1, 1]) for (const x of [-2.25, 0, 2.25]) {
    colored(out, markWorldAperture(box(1.28, 1.25, 0.09), [0, 0, side]).translate(x, 3.05, side * (d / 2 + 0.04)),
      side > 0 && x === 0 ? 0x9ca488 : 0x58737b, rng, 0.035);
  }
  for (const x of [-2.25, 0, 2.25]) {
    colored(out, mbox(0.12, 1.62, 0.13).translate(x - 0.72, 3.05, d / 2 + 0.04), p[1], _detailRng);
    colored(out, mbox(0.12, 1.62, 0.13).translate(x + 0.72, 3.05, d / 2 + 0.04), p[1], _detailRng);
  }
  colored(out, mbox(1.45, 2.55, 0.12).translate(0, 1.28, d / 2 + 0.06), p[2], rng);
  colored(out, pitchSkillionRoof(mroof(3.6, 0.14, 1.45), 'z', 1, 0.08)
    .translate(0, 3.15, d / 2 + 0.62), p[1], rng);
  for (const x of [-1.55, 1.55]) {
    colored(out, mbox(0.13, 3.05, 0.13).translate(x, 1.52, d / 2 + 1.18), p[2], rng);
  }
  colored(out, mbox(w + 0.10, 0.18, 0.18).translate(0, 1.72, d / 2 + 0.04), p[1], _detailRng);
  // (the looks lane, 2026-10-13: the office's members, painted without a draw) the panel joints down the side walls,
  // the windows' sills, the parapet's coping, the downpipes at the corners, the wall unit and its sleeve, the sign board
  // over the porch, the lamp by the door and the plinth
  const r = _detailRng;
  for (const side of [-1, 1]) {
    for (let z = -d / 2 + 1.2; z < d / 2 - 0.5; z += 1.2) colored(out, mbox(0.06, h - 0.35, 0.1).translate(side * (w / 2 + 0.02), h / 2 + 0.17, z), p[1], r, 0);
    for (const x of [-2.25, 0, 2.25]) colored(out, mbox(1.42, 0.07, 0.16).translate(x, 2.4, side * (d / 2 + 0.07)), p[1], r, 0);
    for (const z of [-d / 2 + 0.12, d / 2 - 0.12]) colored(out, mbox(0.11, h, 0.11).translate(side * (w / 2 + 0.07), h / 2, z), p[2], r, 0);
    colored(out, mbox(w + 0.55, 0.14, 0.2).translate(0, h + 0.27, side * (d / 2 + 0.18)), p[1], r, 0);
    colored(out, mbox(0.2, 0.14, d + 0.55).translate(side * (w / 2 + 0.18), h + 0.27, 0), p[1], r, 0);
  }
  colored(out, mbox(0.28, 0.42, 0.62).translate(w / 2 + 0.14, 2.9, -1.6), 0x9a9d98, r, 0);
  colored(out, mbox(0.04, 0.34, 0.5).translate(w / 2 + 0.29, 2.9, -1.6), 0x4a4f52, r, 0);
  colored(out, mbox(2.4, 0.42, 0.08).translate(0, 3.31, d / 2 + 1.3), 0x2f4a5c, r, 0);
  colored(out, mbox(0.14, 0.2, 0.18).translate(1.05, 2.35, d / 2 + 0.09), 0xd8cf9a, r, 0);
  colored(out, mbox(w + 0.2, 0.32, d + 0.2).translate(0, 0.16, 0), 0x8a8780, r, 0);
  return mergeConnectedStructure('securityoffice', out);
}

function makeServiceGarage(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.urbanSteel, w = 9.6, d = 11.2, h = 5.0;
  colored(out, mbox(w, h, d).translate(0, h / 2, 0), p[0], rng);
  const roof = pitchRoofPlane(mroof(w + 0.7, 0.22, d + 0.7), 'x', 1, 0.055, 'skillion');
  colored(out, roof.translate(0, h + 0.10, 0), p[1], rng);
  for (const x of [-2.55, 2.0]) {
    colored(out, mbox(3.6, 3.55, 0.12).translate(x, 1.78, d / 2 + 0.07), p[2], rng);
    for (let y = 0.5; y < 3.45; y += 0.48) {
      colored(out, mbox(3.35, 0.075, 0.10).translate(x, y, d / 2 + 0.15), p[1], _detailRng);
    }
    colored(out, mbox(3.95, 0.24, 0.22).translate(x, 3.68, d / 2 + 0.04), p[1], _detailRng);
  }
  for (const side of [-1, 1]) {
    colored(out, markWorldAperture(box(0.10, 1.3, 2.2), [side, 0, 0]).translate(side * (w / 2 + 0.04), 3.05, -2.2),
      0x58737b, rng, 0.035);
  }
  colored(out, mbox(2.6, 1.0, 1.45).translate(-3.25, 0.5, -d / 2 - 0.66), p[1], rng);
  colored(out, mbox(0.22, 5.85, 0.22).translate(3.65, 2.92, -4.45), p[2], rng);
  colored(out, cylinder(0.30, 0.30, 0.24, 10).translate(3.65, 5.90, -4.45), p[1], rng);
  // (the looks lane, 2026-10-13: the shell's members, painted without a draw) the cladding's ribs down the side and back
  // walls, the gutters and their downpipes, the side door in its frame, the roof's edge flashing, the plinth
  const r = _detailRng;
  for (const side of [-1, 1]) {
    for (let z = -d / 2 + 0.35; z < d / 2 - 0.2; z += 0.5) colored(out, mbox(0.05, h - 0.4, 0.07).translate(side * (w / 2 + 0.02), h / 2 + 0.1, z), p[1], r, 0);
    if (side > 0) {
      // the gutter under the low eave (the deck falls to +x), its downpipes from it to the ground against the wall
      colored(out, mbox(0.3, 0.14, d + 0.5).translate(w / 2 + 0.22, 4.7, 0), p[2], r, 0);
      for (const z of [-d / 2 + 0.3, d / 2 - 0.3]) colored(out, mbox(0.1, 4.7, 0.1).translate(w / 2 + 0.06, 2.35, z), p[2], r, 0);
    }
  }
  for (let x = -w / 2 + 0.35; x < w / 2 - 0.2; x += 0.5) colored(out, mbox(0.07, h - 0.4, 0.05).translate(x, h / 2 + 0.1, -d / 2 - 0.02), p[1], r, 0);
  colored(out, mbox(0.08, 2.3, 1.05).translate(w / 2 + 0.05, 1.15, 2.4), p[2], r, 0);
  for (const z of [1.82, 2.98]) colored(out, mbox(0.1, 2.4, 0.1).translate(w / 2 + 0.07, 1.2, z), p[1], r, 0);
  colored(out, mbox(w + 0.2, 0.3, d + 0.2).translate(0, 0.15, 0), 0x8a8780, r, 0);
  return mergeConnectedStructure('servicegarage', out);
}

/**
 * Keep a light kit's stream seat while its build changes: draw exactly what the old build drew from the kit's stream
 * (props.ts builds every pool from one shared stream, so a build that drew more or fewer values would repaint every pool
 * built after it), then paint the new parts from those draws in turn.
 */
function seatedStream(rng: Rng, draws: number): Rng {
  const values = new Float64Array(draws);
  for (let i = 0; i < draws; i++) values[i] = rng();
  let k = 0;
  return () => values[k++ % draws];
}

/** A small stable hash of integers to [0, 1) (per-sheet tone variety without a stream draw). */
function cellHash(a: number, b: number): number {
  let h = Math.imul(a * 73856093 ^ b * 19349663, 0x9e3779b1) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x85ebca6b) >>> 0; h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

// The old relay build painted 260 vertices from the kit's stream (walls 24, roof 24, door 24, roof block 24, two legs 48,
// the pole 52, the beacon 64): the new build draws the same count, so every pool after it keeps its paint and debris.
const RELAY_STREAM_DRAWS = 260;
const RELAY_W = 6.2, RELAY_D = 6.8, RELAY_H = 4.2, RELAY_PLINTH_TOP = 0.42;
const RELAY_CONCRETE = 0x83847f, RELAY_ROOF = 0x70777b, RELAY_ROOF_RIB = 0x7d8488;

/**
 * A kit's relay hut (the r2 sweep, 2026-10-16: "one form on 7 regions, same members"): its walls, its louvres, its
 * windows, the dish on the mast, and the region's own work round it.
 */
interface RelayForm {
  /** sheet: the trapezoidal sheets over a stud wall; masonry: brick, block or render with piers at its corners */
  walls: 'sheet' | 'masonry';
  /** the louvres in the front wall */
  vents: 1 | 2;
  /** the barred windows: none, one in the -x wall, one in each side wall */
  windows: 0 | 1 | 2;
  dish: boolean;
  /** sandbags at the door and the flank, a split air-conditioner on its brackets, a fuel tank on cradles, a solar panel */
  extra?: 'sandbags' | 'aircon' | 'tank' | 'solar';
  /**
   * (the buildings lane's round 6, gauntlet wave 418a: "the lattice mast stands on the hut's roof with every guy wire
   * ending on a turnbuckle at the roof edge ... the hut is doing the bracing"; ported to the r2 relay 2026-10-22,
   * maps-stalled 240) 'tower': the hut narrower (RELAY_TOWER_HUT) beside a self-supporting galvanised lattice tower on
   * three concrete footings of its own, tapering to its head, inside the placement box; the feeders down its inner leg
   * and over a cable bridge to the hut's entry box. Absent: the guyed mast on the roof.
   */
  mast?: 'tower';
}
const RELAY_DEFAULT: RelayForm = { walls: 'sheet', vents: 2, windows: 1, dish: true };
const RELAY_FORMS: Readonly<Record<string, RelayForm>> = {
  // Hostomel, 2022: the airfield's silicate-brick repeater hut, its door screened by sandbags, no dish left
  hostomel: { walls: 'masonry', vents: 2, windows: 0, dish: false, extra: 'sandbags' },
  // Shanghai: a grey-brick exchange kiosk, one louvre, its air-conditioner on the wall, the microwave dish
  shanghai: { walls: 'masonry', vents: 1, windows: 2, dish: true, extra: 'aircon' },
  // Kyushu: a cream sheet hut, one window, its air-conditioner on the wall
  kyushu: { walls: 'sheet', vents: 2, windows: 1, dish: false, extra: 'aircon' },
  // the Saar: a brick switch house, its windows barred each side
  saar: { walls: 'masonry', vents: 2, windows: 2, dish: false },
  // Sarajevo, the siege: the rendered post's one louvre and one window, the dish, sandbags at the door
  sarajevo: { walls: 'masonry', vents: 1, windows: 1, dish: true, extra: 'sandbags' },
  // Glen Canyon: a sheet hut in the desert, blind walls, a solar panel on the deck
  glencanyon: { walls: 'sheet', vents: 2, windows: 0, dish: false, extra: 'solar' },
  // the arctic station: the red hut, one louvre against the drift, one window, the dish, its fuel tank on cradles
  // (maps-stalled 240) the DEW station's relay: its tower beside the hut, as a main station's stood
  arctic: { walls: 'sheet', vents: 1, windows: 1, dish: true, extra: 'tank', mast: 'tower' },
  franconian: { walls: 'sheet', vents: 2, windows: 2, dish: false },
};

/**
 * A relay wall's sheet skin round its openings: corrugatedFace strips beside, over and under each cut (`holes` in the
 * face's own local x, centred), from y0 to y1, the openings left open.
 */
function sheetSkinAround(width: number, y0: number, y1: number, holes: readonly WallOpening[],
  colourAt: (x: number, y: number) => THREE.Color): THREE.BufferGeometry[] {
  const xs = [...new Set([-width / 2, width / 2, ...holes.flatMap((o) => [o.u - o.w / 2, o.u + o.w / 2])])].sort((a, b) => a - b);
  const strips: THREE.BufferGeometry[] = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    const a = xs[i], b = xs[i + 1], mid = (a + b) / 2;
    if (b - a < 0.05) continue;
    let runs: Array<[number, number]> = [[y0, y1]];
    for (const o of holes) {
      if (mid <= o.u - o.w / 2 || mid >= o.u + o.w / 2) continue;
      const c0 = o.y - o.h / 2, c1 = o.y + o.h / 2;
      runs = runs.flatMap(([p, q]) => [[p, Math.min(q, c0)], [Math.max(p, c1), q]] as Array<[number, number]>).filter(([p, q]) => q - p > 0.05);
    }
    for (const [p, q] of runs) {
      // (the r2 sweep's cuts split the faces into strips: a box profile's ribs every 0.75 m keeps the 2.5k)
      strips.push(corrugatedFace({ width: b - a, y0: p, y1: q, pitch: 0.75, depth: 0.04, crest: 0.12, colourAt: (x, y) => colourAt(x + mid, y) }).translate(mid, 0, 0));
    }
  }
  return strips;
}

/**
 * The relay station (the buildings and landmarks lane, 2026-10-10; the owner flagged its roof mast, two legs splaying
 * apart with rungs and a pole floating between them; the r2 sweep, 2026-10-16: its louvres were dark plates on the
 * sheet): a hut on a concrete plinth reaching below the ground, its four walls cut for their openings (cutWallSlab: the
 * cuts' sides are the reveals) — under the trapezoidal sheets in flat facets with corner flashings, or masonry on its
 * piers — its louvres in their frames with the blades and the insect mesh set back in the cut, the barred windows with
 * their glass set back, the framed steel door set back in its cut with its hinges, handle and canopy, a ribbed roof deck
 * with its eaves and fascia, and on the roof a guyed galvanised lattice mast (maps/mastKit.ts) on its concrete pad, its
 * beacon on the pole and a dish on its arm where the region has one, the cable down to the hut's entry box. Every piece's
 * triangles stay one run for the fracture (userData.fracture). It paints from the 260 values the old build drew (the
 * kit's stream keeps its seat); the region's form (RelayForm) draws nothing.
 */
/** (the tower form) the hut 4.2 m across, its centre 1.0 m to the -x side of the placement's, the tower beside it */
const RELAY_TOWER_HUT = { w: 4.2, x: -1.0 } as const;
/** (the tower form) the tower's axis in the relay's frame, its footings and lowest section inside the placement box
 *  (+-3.38 x +-3.68) and clear of the hut's plinth; its footings' tops, its lattice's height, its face at the base and the
 *  head, its sections */
const RELAY_TOWER_AXIS: readonly [number, number] = [2.4, 0];
const RELAY_TOWER = { footingTop: 0.33, footing: 0.56, height: 10.6, face: 1.5, topFace: 0.55, sections: 4 } as const;
/** (251) the footings' depth under the ground: a light family's band (regionalArchitecture: 5 cm), where they stood 0.5 m */
const RELAY_FOOTING_SINK = 0.05;

function makeRelayStation(rng: Rng, style?: Palette, form: RelayForm = RELAY_DEFAULT): THREE.BufferGeometry {
  const paint = seatedStream(rng, RELAY_STREAM_DRAWS);
  const out: THREE.BufferGeometry[] = [], pieces: string[] = [];
  const tower = form.mast === 'tower';
  const p = style ?? PAL.urbanSteel, w = tower ? RELAY_TOWER_HUT.w : RELAY_W, d = RELAY_D, h = RELAY_H, y0 = RELAY_PLINTH_TOP;
  const put = (geo: THREE.BufferGeometry, color: number, piece: string, jitter = 0.04): THREE.BufferGeometry => {
    colored(out, geo, color, paint, jitter);
    pieces.push(piece);
    return geo;
  };
  // the plinth: concrete from 0.6 m under the ground to a curb, flush with the walls' planes (its UVs drawn small, so the
  // sheet tile's ribs blur into a cast surface's mottle)
  // (a kit's relay keeps within the family's band, its plinth sunk 4 cm; regionalArchitecture)
  const sunk = style ? 0.04 : 0.6, hood = style ? 0.6 : 0.85;
  put(scaleUV(box(w, sunk + y0, d), 0.08, 0.08).translate(0, (y0 - sunk) / 2, 0), RELAY_CONCRETE, 'hut-plinth', 0.05);
  // the openings, in each face's frame (onFace: u along the face, y up from the ground)
  const sheet = form.walls === 'sheet', skin = sheet ? 0.04 : 0, t = sheet ? 0.2 : 0.28, set = t * 0.6;
  const vw = 1.1, vh = 1.7, doorW = 1.86, doorH = 2.3;
  const vents: WallOpening[] = (form.vents === 2 ? [-1.55, 1.55] : [0]).map((u) => ({ u, y: 2.0, w: vw, h: vh }));
  const door: WallOpening = { u: 0, y: y0 + doorH / 2, w: doorW, h: doorH };
  const windowAt = (side: 1 | -1): WallOpening[] => (form.windows === 2 || (form.windows === 1 && side < 0) ? [{ u: 1.0, y: 2.5, w: 1.0, h: 0.8 }] : []);
  const FACES: Array<{ axis: 'x' | 'z'; side: 1 | -1; at: number; half: number; holes: WallOpening[]; doors: WallOpening[] }> = [
    { axis: 'z', side: 1, at: d / 2 - skin, half: w / 2 - skin, holes: vents, doors: [] },
    { axis: 'z', side: -1, at: d / 2 - skin, half: w / 2 - skin, holes: [], doors: [door] },
    { axis: 'x', side: 1, at: w / 2 - skin, half: d / 2 - skin - t, holes: windowAt(1), doors: [] },
    { axis: 'x', side: -1, at: w / 2 - skin, half: d / 2 - skin - t, holes: windowAt(-1), doors: [] },
  ];
  const wh = h - y0;
  const rel = (o: WallOpening): WallOpening => ({ ...o, y: o.y - y0 });
  for (const face of FACES) {
    const top: Array<[number, number]> = [[face.half, wh], [-face.half, wh]];
    put(cutWallSlab(face.axis, face.side, face.at, face.half, top, face.doors.map(rel), face.holes.map(rel), t).translate(0, y0, 0), p[0], 'hut-walls', 0.04);
  }
  if (sheet) {
    // the trapezoidal sheets with their crests on the walls' planes, round the cuts
    const sheetBase = new THREE.Color(), tone = new THREE.Color();
    sheetBase.set(p[0]);
    FACES.forEach((face, faceIndex) => {
      const width = face.axis === 'z' ? w : d, turn = face.axis === 'z' ? (face.side > 0 ? 0 : Math.PI) : (face.side > 0 ? Math.PI / 2 : -Math.PI / 2);
      const m = (face.axis === 'z') === (face.side > 0) ? 1 : -1;
      const holes = [...face.holes, ...face.doors].map((o) => ({ ...o, u: o.u * m }));
      for (const strip of sheetSkinAround(width, y0, h - 0.04, holes, (x, y) => {
        // each 0.95 m sheet its own shade; the foot splashed darker, the head under the eaves shaded
        const sh = Math.floor((x + width / 2) / 0.95);
        const shade = 1 + (cellHash(faceIndex, sh) - 0.5) * 0.1;
        const foot = 0.8 + 0.2 * Math.min(1, Math.max(0, (y - y0) / 1.2));
        const head = y > h - 0.45 ? 0.94 : 1;
        return tone.copy(sheetBase).multiplyScalar(shade * foot * head);
      })) {
        strip.rotateY(turn);
        strip.translate(face.axis === 'x' ? face.side * w / 2 : 0, 0, face.axis === 'z' ? face.side * d / 2 : 0);
        out.push(strip); pieces.push('hut-walls');
      }
    });
    // the corner trims: a square section over each corner, its faces on the walls' planes
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      put(box(0.14, h - y0, 0.14).translate(sx * (w / 2 - 0.06), y0 + (h - y0) / 2, sz * (d / 2 - 0.06)), p[1], 'hut-walls', 0.02);
    }
  } else {
    // the masonry's piers at the corners and the lintels over its openings
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      put(mbox(0.42, h - y0, 0.42).translate(sx * (w / 2 - 0.15), y0 + (h - y0) / 2, sz * (d / 2 - 0.15)), p[1], 'hut-walls', 0.03);
    }
    for (const face of FACES) {
      const f = onFace(face.axis, face.side, face.at);
      // (the door's lintel is behind its frame's head and canopy)
      for (const o of face.holes) put(f(o.w + 0.4, 0.2, 0.12, o.u, o.y + o.h / 2 + 0.1, 0.06), toneOf(p[0], 0.9), 'hut-walls', 0.03);
      // (dome-detail-275) the wall head's corbelled course between the piers, two steps out under the eaves
      const run = 2 * face.half - 0.6 + (face.axis === 'z' ? 0 : 2 * t);
      put(f(run, 0.14, 0.06, 0, h - 0.38, 0.03), toneOf(p[0], 0.86), 'hut-walls', 0.03);
      put(f(run, 0.1, 0.1, 0, h - 0.26, 0.05), toneOf(p[0], 0.92), 'hut-walls', 0.03);
    }
  }
  // the front's louvres: the frame, three blades tipped out and down in the cut, the insect mesh at its back
  for (const v of vents) {
    const f = onFace('z', 1, d / 2), fz = d / 2;
    for (const side of [-1, 1]) put(box(0.07, vh + 0.04, 0.05).translate(v.u + side * (vw / 2), v.y, fz + 0.025), p[1], 'hut-vents', 0.02);
    for (const side of [-1, 1]) put(box(vw + 0.07, 0.07, 0.05).translate(v.u, v.y + side * (vh / 2), fz + 0.025), p[1], 'hut-vents', 0.02);
    for (let b = 0; b < 3; b++) {
      const blade = box(vw - 0.02, 0.24, 0.012);
      blade.rotateX(-0.62);
      put(blade.translate(v.u, v.y - vh / 2 + 0.3 + b * ((vh - 0.6) / 2), fz - skin - 0.08), p[1], 'hut-vents', 0.02);
    }
    put(f(vw, vh, 0.02, v.u, v.y, -skin - t + 0.03), 0x2a2e30, 'hut-vents', 0.02);
  }
  // the door at the back, set back in its cut: the leaf on its sill, the frame, its stiffeners, hinges, handle and lock,
  // the canopy on its two knee braces (the frame's face at the old door's 3.52 m)
  const dz = -d / 2, ds = dz + skin + set;
  put(box(doorW - 0.02, doorH - 0.01, 0.05).translate(0, y0 + doorH / 2, ds), p[2], 'hut-door', 0.03);
  for (const side of [-1, 1]) put(box(0.11, doorH + 0.17, 0.12).translate(side * (doorW / 2 + 0.055), y0 + (doorH + 0.17) / 2, dz - 0.06), p[1], 'hut-door', 0.02);
  put(box(doorW + 0.22, 0.12, 0.12).translate(0, y0 + doorH + 0.11, dz - 0.06), p[1], 'hut-door', 0.02);
  put(box(doorW + 0.22, 0.05, 0.12 + skin + set).translate(0, y0 + 0.025, dz - 0.12 + (0.12 + skin + set) / 2), p[1], 'hut-door', 0.02);
  for (const y of [0.85, 1.75]) put(box(doorW - 0.24, 0.05, 0.014).translate(0, y0 + y, ds - 0.032), p[1], 'hut-door', 0.02);
  for (const y of [0.4, 1.9]) put(box(0.035, 0.14, 0.05).translate(-doorW / 2 + 0.05, y0 + y, ds - 0.045), p[2], 'hut-door', 0.02);
  put(box(0.05, 0.17, 0.012).translate(doorW / 2 - 0.16, y0 + 1.05, ds - 0.031), p[1], 'hut-door', 0.02);
  put(box(0.13, 0.024, 0.03).translate(doorW / 2 - 0.2, y0 + 1.08, ds - 0.052), 0xb3b8b9, 'hut-door', 0.02);
  const canopy = pitchSkillionRoof(mroof(doorW + 0.6, 0.06, 0.62), 'z', -1, 0.12);
  put(canopy.translate(0, y0 + doorH + 0.42, dz - 0.31), p[1], 'hut-door', 0.03);
  for (const side of [-1, 1]) {
    const x = side * (doorW / 2 + 0.2);
    put(bar([x, y0 + doorH + 0.02, dz - 0.01], [x, y0 + doorH + 0.4, dz - 0.56], 0.05, 0.05), p[2], 'hut-door', 0.02);
  }
  // the roof: the deck with its eaves 0.3 m out, its ribs along the fall, the fascia round the edge
  const roofTop = h + 0.1;
  put(mslab(w + 0.6, 0.1, d + 0.6).translate(0, h + 0.05, 0), RELAY_ROOF, 'hut-roof', 0.05);
  // (dome-detail-275) the deck laid in relief: the trapezoidal sheet's ribs along the fall every 0.46 m (it carried three),
  // the sheets' end lap a step across it, the drip flashing's lip along each side
  const ribs = Math.round((w + 0.6) / 0.46);
  for (let r = 0; r < ribs; r++) {
    const x = -(w + 0.6) / 2 + 0.15 + r * ((w + 0.3) / (ribs - 1));
    put(box(0.07, 0.04, d + 0.6).translate(x, roofTop + 0.02, 0), RELAY_ROOF_RIB, 'hut-roof', 0.03);
  }
  put(box(w + 0.6, 0.012, 0.09).translate(0, roofTop + 0.006, 0.55), RELAY_ROOF_RIB, 'hut-roof', 0.03);
  for (const sz of [-1, 1]) put(box(w + 0.65, 0.3, 0.05).translate(0, h + 0.0, sz * (d / 2 + 0.325)), p[2], 'hut-roof', 0.02);
  for (const sx of [-1, 1]) put(box(0.025, 0.17, d + 0.65).translate(sx * (w / 2 + 0.3125), h + 0.04, 0), p[1], 'hut-roof', 0.02);
  // the conduit from the eave down the front to the entry box (the cable runs in the roof: props #1's 2.5k); a tower's
  // feeders come over its cable bridge instead
  if (!tower) {
  put(box(0.07, h - 2.72, 0.07).translate(2.75, 2.72 + (h - 2.72) / 2, d / 2 + 0.035), 0x4f5559, 'hut-cable', 0.02);
  put(box(0.32, 0.34, 0.14).translate(2.75, 2.55, d / 2 + 0.07), 0x4f5559, 'hut-cable', 0.02);
  // the mast's concrete pad on the deck, then the mast itself
  put(scaleUV(box(1.4, 0.3, 1.4), 0.1, 0.1).translate(0, roofTop + 0.15, 0), RELAY_CONCRETE, 'mast-pad', 0.04);
  // the guys' anchorages (Lane B's buildings-r3 salvage, wave 389: "its guys end on the light hut roof"): under each guy
  // a steel post at the wall head, up through the eaves and capped by the guy's anchor block, bolted to a strap down the
  // wall's face to its clamp on the concrete plinth, so each guy's pull goes to the ground; the mast turned a twelfth of
  // a turn so the straps fall clear of the vents, the door, the windows and the corners
  const anchors = relayAnchors(w, d).map(({ x, z, nx, nz }, i) => {
    const along = (o: number, sx: number, sy: number, sz: number, cy: number): THREE.BufferGeometry =>
      (nx !== 0 ? box(sx, sy, sz) : box(sz, sy, sx)).translate(x + nx * o, cy, z + nz * o);
    const postTop = roofTop + 0.42;
    put(along(-0.06, 0.12, postTop - (h - 0.3), 0.12, (postTop + h - 0.3) / 2), 0x4c5156, `hut-anchor-${i}`, 0.02);
    put(along(0.008, 0.012, h - 0.14, 0.09, (h - 0.12) / 2 + 0.01), 0x4c5156, `hut-anchor-${i}`, 0.02);
    put(along(0.05, 0.1, 0.15, 0.16, 0.075), 0x7d8488, `hut-anchor-${i}`, 0.02);
    return [x - nx * 0.06, postTop, z - nz * 0.06] as const;
  });
  buildLatticeMast({
    // (props #1, the r2 standard's 2.5k: two sections, the panels wider, one level of guys)
    // (built square to the hut and turned whole as it is put: mastKit's plates turn the other way to its legs under yaw)
    x: 0, z: 0, baseY: roofTop + 0.3, height: 6.75, face: 0.56, section: 3.4, pole: 1.25,
    beacon: (lens) => markWorldBeacon(lens),
    guys: { anchors: anchors.map(([ax, ay, az]) => {
      const c = Math.cos(RELAY_MAST_YAW), s = Math.sin(RELAY_MAST_YAW);
      return [ax * c + az * s, ay, -ax * s + az * c] as const;
    }), levels: [0.9] },
    ...(form.dish ? { dish: { leg: 1, level: 0.72, radius: 0.42 } } : {}),
  }, (geo, color, piece) => put(geo.rotateY(-RELAY_MAST_YAW), color, piece, 0.025));
  }
  // the barred windows in the side walls, their glass set back in the cut (the hut is unmanned: its glass stays dark at
  // night, no aperture mark; the beacon alone glows, worldNightFixtureInstances)
  for (const side of [-1, 1] as const) for (const o of windowAt(side)) {
    cutWindow(out, 'x', side, w / 2, o, set + skin, p[2], 0x3c4a50, RELAY_CONCRETE, paint, { dark: true, mullion: false, bars: 2 });
    for (let k = pieces.length; k < out.length; k++) pieces.push('hut-windows');
  }
  // the hood over the louvres on two brackets
  const hw = form.vents === 2 ? 5.6 : 2.6;
  put(pitchSkillionRoof(mroof(hw, 0.1, hood), 'z', 1, 0.16).translate(0, 3.1, d / 2 + hood / 2), p[1], 'hut-hood', 0.03);
  put(box(hw + 0.04, 0.18, 0.05).translate(0, style ? 3.1 - Math.tan(0.16) * hood / 2 - 0.08 : 2.98, d / 2 + hood + 0.01), p[2], 'hut-hood', 0.02);
  for (const x of [-hw / 2 + 0.2, hw / 2 - 0.25]) put(bar([x, 2.6, d / 2 + 0.01], [x, 3.02, d / 2 + hood - 0.07], 0.06, 0.06), p[2], 'hut-hood', 0.02);
  // the warning plate and the meter cabinet on the front by the entry box (a tower's narrower hut: by its -x corner)
  const plateX = tower ? -(w / 2 - 0.35) : -2.75, cabinetX = tower ? -(w / 2 - 0.4) : -2.7;
  put(box(0.5, 0.36, 0.02).translate(plateX, 2.2, d / 2 + 0.01), 0xd8b02a, 'hut-hood', 0.02);
  put(box(0.6, 0.9, 0.3).translate(cabinetX, y0 + 0.45, d / 2 + 0.19), 0x4f5559, 'hut-hood', 0.02);
  put(scaleUV(box(0.72, y0, 0.42), 0.08, 0.08).translate(cabinetX, y0 / 2, d / 2 + 0.2), RELAY_CONCRETE, 'hut-hood', 0.04);
  // the region's own work round it
  const bag = 0x8e7f5e, steel = 0x5a6064;
  if (form.extra === 'sandbags') {
    // a blast screen of sandbags before the door, open at its side, and bags along the +x flank's foot
    for (let k = 0; k < 3; k++) put(mbox(2.3, 0.24, 0.4, 0.07).translate(0.55, 0.12 + k * 0.24, -d / 2 - 0.46), toneOf(bag, 1 - (k % 2) * 0.05), 'site-bags', 0.06);
    for (let k = 0; k < 2; k++) put(mbox(0.4, 0.24, 3.4, 0.07).translate(w / 2 + 0.2, 0.12 + k * 0.24, 0.6), toneOf(bag, 1 - k * 0.05), 'site-bags', 0.06);
  } else if (form.extra === 'aircon') {
    // the split unit on two brackets off the -x wall, its pipe up into the wall
    put(mbox(0.32, 0.62, 0.9).translate(-w / 2 - 0.18, 1.35, -1.6), 0xd2d2cc, 'site-aircon', 0.02);
    for (const z of [-1.9, -1.3]) put(box(0.36, 0.05, 0.05).translate(-w / 2 - 0.18, 1.015, z), steel, 'site-aircon', 0.02);
    put(box(0.05, 0.6, 0.05).translate(-w / 2 - 0.05, 1.96, -1.25), steel, 'site-aircon', 0.02);
  } else if (form.extra === 'tank') {
    // the generator's fuel tank lying on two cradles before the front, its feed into the wall
    const tank = cylinder(0.3, 0.3, 1.9, 10); tank.rotateZ(Math.PI / 2);
    put(tank.translate(1.25, 0.42, d / 2 + 0.36), 0x6e7a5e, 'site-tank', 0.03);
    for (const x of [0.55, 1.95]) put(box(0.12, 0.2, 0.56).translate(x, 0.1, d / 2 + 0.36), steel, 'site-tank', 0.02);
    put(box(0.05, 0.05, 0.3).translate(0.4, 0.62, d / 2 + 0.15), steel, 'site-tank', 0.02);
  } else if (form.extra === 'solar') {
    // a solar panel on its frame on the deck, tilted to the south: its high legs and its low
    const panel = box(2.0, 0.05, 1.1); panel.rotateX(0.5);
    put(panel.translate(-1.9, roofTop + 0.6, 1.65), 0x24304a, 'site-solar', 0.02);
    for (const x of [-2.75, -1.05]) for (const [z, hgt] of [[1.25, 0.8], [2.05, 0.36]] as const) put(box(0.05, hgt, 0.05).translate(x, roofTop + hgt / 2, z), steel, 'site-solar', 0.02);
  }
  // (dome-detail-275) the cat ladder up the -x wall to the deck, outside its eave on two stand-off brackets, and the
  // downpipe from the deck's outlet at the back corner (drawn, no collision part)
  const clear = (geo: THREE.BufferGeometry): THREE.BufferGeometry => { geo.userData.noCollision = true; return geo; };
  const lx = -(w / 2 + 0.36), lz = -d / 2 + 0.8, railTop = roofTop + 0.55;
  for (const sz of [-1, 1]) put(clear(box(0.05, railTop, 0.05).translate(lx, railTop / 2, lz + sz * 0.21)), p[2], 'hut-ladder', 0.02);
  for (let y = 0.3; y < railTop - 0.15; y += 0.3) put(clear(box(0.03, 0.03, 0.42).translate(lx, y, lz)), p[2], 'hut-ladder', 0.02);
  for (const y of [1.3, h - 0.45]) for (const sz of [-1, 1]) put(clear(box(0.38, 0.04, 0.04).translate(lx + 0.19, y, lz + sz * 0.21)), p[2], 'hut-ladder', 0.02);
  const px = w / 2 + 0.22, pz = -d / 2 + 0.5;
  put(clear(box(0.09, h - 0.05, 0.09).translate(px, (h - 0.05) / 2 + 0.05, pz)), p[2], 'hut-pipe', 0.02);
  for (const y of [1.2, h - 0.5]) put(clear(box(0.22, 0.04, 0.04).translate(px - 0.11, y, pz)), p[2], 'hut-pipe', 0.02);
  put(clear(box(0.3, 0.05, 0.3).translate(px + 0.05, 0.025, pz)), RELAY_CONCRETE, 'hut-pipe', 0.03);
  if (tower) relayTower(out, put, w, form);
  // (props #1: the merge's own anatomy stands — the version-0 hooks were read over the parts in their build order, which
  // the merge's pieces reorder)
  return mergeConnectedStructure('relaystation', out);
}

/**
 * (the tower form) The hut built so far moved to its seat beside the tower; then the tower: three concrete footings, the
 * tapering lattice on them (maps/mastKit.ts, footed), its head, beacon and dish on an arm turned away from the hut; the
 * feeders down its inner leg and over a ladder tray to the entry box on the hut's +x wall. The lattice over its lowest
 * section, its head and dish and the cable bridge are dressing (userData.noCollision: an open lattice a shell passes
 * through); the hut, its plinth, the footings and the tower's foot collide.
 */
function relayTower(out: THREE.BufferGeometry[], put: (geo: THREE.BufferGeometry, color: number, piece: string, jitter?: number) => THREE.BufferGeometry,
  w: number, form: RelayForm): void {
  for (const part of out) part.translate(RELAY_TOWER_HUT.x, 0, 0);
  const [tx, tz] = RELAY_TOWER_AXIS, T = RELAY_TOWER, foot = T.footingTop + 0.03;
  const dressing = (geo: THREE.BufferGeometry): THREE.BufferGeometry => { geo.userData.noCollision = true; return geo; };
  // leg 0 toward the hut (-x), legs 1 and 2 outboard: the lattice built square at the origin and turned whole as it is put
  // (mastKit's plates turn the other way to its legs under its own yaw)
  const turn = -Math.PI / 2;
  const r0 = T.face / Math.sqrt(3), legDir = (i: number): [number, number] => {
    const a = Math.PI / 2 + (i * 2 * Math.PI) / 3, x = Math.cos(a), z = Math.sin(a);
    return [x * Math.cos(turn) + z * Math.sin(turn), -x * Math.sin(turn) + z * Math.cos(turn)];
  };
  for (let i = 0; i < 3; i++) {
    const [ux, uz] = legDir(i);
    put(scaleUV(box(T.footing, RELAY_FOOTING_SINK + T.footingTop, T.footing), 0.08, 0.08).translate(tx + ux * r0, (T.footingTop - RELAY_FOOTING_SINK) / 2, tz + uz * r0), RELAY_CONCRETE, 'tower-footing', 0.05);
  }
  buildLatticeMast({
    x: 0, z: 0, baseY: T.footingTop, height: T.height, face: T.face, topFace: T.topFace, section: T.height / T.sections,
    pole: 1.25, footed: true, legRadius: 0.045, braceRadius: 0.019,
    beacon: (lens) => markWorldBeacon(lens),
    ...(form.dish ? { dish: { leg: 1, level: 0.7, radius: 0.5 } } : {}),
  }, (geo, color, piece) => {
    const placed = geo.rotateY(turn).translate(tx, 0, tz);
    return put(piece === 'mast-base' || piece === 'mast-section-0' ? placed : dressing(placed), color, piece, 0.025);
  });
  // the feeders: down the inner leg's face toward the hut from the head to the bridge, and over the bridge (a ladder tray
  // from a bracket on the hut's +x wall to the leg) to the entry box on the wall under its end
  const radiusAt = (y: number) => (T.face + (T.topFace - T.face) * Math.max(0, Math.min(1, (y - foot) / T.height))) / Math.sqrt(3);
  const bridgeY = 2.75, headY = foot + T.height - 0.4, wallX = RELAY_TOWER_HUT.x + w / 2;
  const legX = tx - radiusAt(bridgeY), headLegX = tx - radiusAt(headY);
  put(dressing(bar([headLegX - 0.06, headY, tz], [legX - 0.06, bridgeY + 0.05, tz], 0.06, 0.05)), 0x2d3134, 'hut-cable', 0.02);
  const bx0 = wallX + 0.02, bx1 = legX - 0.05;
  for (const sz of [-1, 1]) put(dressing(box(bx1 - bx0, 0.05, 0.04).translate((bx0 + bx1) / 2, bridgeY, tz + sz * 0.2)), 0x5b6165, 'hut-cable', 0.02);
  for (let k = 0; k < 3; k++) put(dressing(box(0.04, 0.03, 0.44).translate(bx0 + 0.05 + (k * (bx1 - bx0 - 0.1)) / 2, bridgeY - 0.01, tz)), 0x5b6165, 'hut-cable', 0.02);
  put(dressing(box(bx1 - bx0 + 0.04, 0.05, 0.12).translate((bx0 + bx1) / 2, bridgeY + 0.05, tz + 0.04)), 0x2d3134, 'hut-cable', 0.02);
  put(box(0.08, 0.3, 0.5).translate(wallX + 0.04, bridgeY - 0.12, tz), 0x4f5559, 'hut-cable', 0.02);
  put(box(0.14, 0.42, 0.36).translate(wallX + 0.07, bridgeY - 0.5, tz), 0x4f5559, 'hut-cable', 0.02);
}


/** The relay mast's turn (its guys' straps clear of the vents, the door and the corners). */
const RELAY_MAST_YAW = Math.PI / 12;

/** (the tower form) The wreck's hut moved to its seat; the tower's footings with their shoes, and its lower lattice
 *  fallen from them beside the hut (its head and upper sections the shared debris's). */
function relayTowerWreck(parts: THREE.BufferGeometry[], own: Rng): THREE.BufferGeometry {
  for (const part of parts) part.translate(RELAY_TOWER_HUT.x, 0, 0);
  const [tx, tz] = RELAY_TOWER_AXIS, T = RELAY_TOWER, r0 = T.face / Math.sqrt(3);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI + (i * 2 * Math.PI) / 3, fx = tx + Math.cos(a) * r0, fz = tz + Math.sin(a) * r0;
    colored(parts, scaleUV(box(T.footing, RELAY_FOOTING_SINK + T.footingTop, T.footing), 0.08, 0.08).translate(fx, (T.footingTop - RELAY_FOOTING_SINK) / 2, fz), RELAY_CONCRETE, own, 0.05);
    colored(parts, box(0.3, 0.03, 0.3).translate(fx, T.footingTop + 0.015, fz), 0x5f6569, own, 0.03);
  }
  // (the tower's lattice at its own gauge, three sections down from its footings past the hut's +x side and out beyond
  // its end, kinked at each joint where it struck, clear of the hut's broken walls)
  buildFallenMast({ x: tx + 0.2, z: tz + 0.6, heading: 0.22, face: 1.1, sections: 3, section: 2.2, kink: 0.2,
    legRadius: 0.045, braceRadius: 0.019 }, (geo, color) => colored(parts, geo, color, own, 0.03));
  return merge(parts.map(ensureWorldNightEmissionMask));
}
/** Where each of the relay mast's three guys meets the hut's wall head: its point and the wall's outward normal. */
function relayAnchors(w: number, d: number): Array<{ x: number; z: number; nx: number; nz: number }> {
  return [0, 1, 2].map((i) => {
    const a = RELAY_MAST_YAW + Math.PI / 2 + (i * 2 * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a);
    const onX = (w / 2) / Math.abs(c) <= (d / 2) / Math.abs(s), t = onX ? (w / 2) / Math.abs(c) : (d / 2) / Math.abs(s);
    return { x: c * t, z: s * t, nx: onX ? Math.sign(c) : 0, nz: onX ? 0 : Math.sign(s) };
  });
}

/**
 * The relay wrecked (the r2 sweep, 2026-10-16: "height 0.12 of the intact": the mast lay across a bare plinth): the hut
 * stands to its broken wall heads round its plinth, the roof deck fallen in from the +x wall's head to the floor, the
 * mast down on the ground along the -x flank, kinked where it struck, the guys' straps still in the plinth and the guys
 * lying slack on the ground from them (E12's rule: a guy goes slack where its end lies, never strung through the air), a
 * few sheets and ribs thrown round it. The shared debris still spends its draws from the destructible stream (it is built
 * and let go: every pool after it keeps its stream); the wreck's own parts draw from a stream of their own.
 */
function makeRelayStationBroken(rng: Rng, style?: Palette, form: RelayForm = RELAY_DEFAULT): THREE.BufferGeometry {
  debris({ hw: 3.38, hl: 3.68, h: 12.9 }, PAL.urbanSteel, rng, 'metal').dispose();
  const own = forkedRng(0.6180339887), parts: THREE.BufferGeometry[] = [];
  const tower = form.mast === 'tower';
  const p = style ?? PAL.urbanSteel, w = tower ? RELAY_TOWER_HUT.w : RELAY_W, d = RELAY_D, y0 = RELAY_PLINTH_TOP, t = form.walls === 'sheet' ? 0.2 : 0.28;
  colored(parts, scaleUV(box(w, y0 + 0.04, d), 0.08, 0.08).translate(0, (y0 - 0.04) / 2, 0), RELAY_CONCRETE, own, 0.05);
  // the walls to their broken heads, three runs a wall (the +x wall level under the fallen deck)
  const HEADS: ReadonlyArray<readonly [number, number, number]> = [[2.1, 1.3, 1.8], [1.5, 2.3, 1.1], [1.6, 1.6, 1.6], [1.2, 2.0, 1.45]];
  [['z', 1], ['z', -1], ['x', 1], ['x', -1]].forEach(([axis, side], i) => {
    const len = axis === 'z' ? w : d - 2 * t, seg = len / 3;
    for (let k = 0; k < 3; k++) {
      const u = -len / 2 + (k + 0.5) * seg, hh = HEADS[i][k];
      const g = axis === 'z' ? mbox(seg - 0.02, hh, t) : mbox(t, hh, seg - 0.02);
      const at = (axis === 'z' ? d : w) / 2 - t / 2;
      g.translate(axis === 'z' ? u : (side as number) * at, y0 + hh / 2, axis === 'z' ? (side as number) * at : u);
      colored(parts, g, k % 2 ? toneOf(p[0], 0.92) : p[0], own, 0.06);
    }
  });
  // the roof deck fallen in: its foot on the floor by the -x wall, its head on the +x wall's broken head
  const x1 = -w / 2 + t, x2 = w / 2 - t / 2, rise = 1.6;
  const deck = mslab(Math.hypot(x2 - x1, rise), 0.1, d - 2 * t - 0.1);
  deck.rotateZ(Math.atan2(rise, x2 - x1));
  colored(parts, deck.translate((x1 + x2) / 2, y0 + 0.05 + rise / 2, 0), RELAY_ROOF, own, 0.05);
  if (tower) return relayTowerWreck(parts, own);
  // the mast down along the -x flank, its pad thrown beside it
  const mx = -w / 2 - 0.42, mz = -d / 2 + 0.2, heading = 0.05;
  buildFallenMast({ x: mx, z: mz, heading, face: 0.42, sections: 2, section: 1.75, kink: 0.24 },
    (geo, color) => colored(parts, geo, color, own, 0.03));
  colored(parts, scaleUV(box(1.0, 0.3, 1.0), 0.1, 0.1).rotateY(0.3).translate(-w / 2 - 0.1, 0.15, d / 2 + 0.25), RELAY_CONCRETE, own, 0.04);
  // the straps' clamps at the plinth and each guy slack on the ground from its clamp, out along the hut's foot
  for (const [i, { x, z, nx, nz }] of relayAnchors(w, d).entries()) {
    colored(parts, (nx !== 0 ? box(0.1, 0.15, 0.16) : box(0.16, 0.15, 0.1)).translate(x + nx * 0.05, 0.075, z + nz * 0.05), 0x7d8488, own, 0.02);
    const ax = x + nx * 0.12, az = z + nz * 0.12, tx = -nz, tz = nx, bend = (i - 1) * 0.25;
    const pts: Array<[number, number]> = [0, 0.33, 0.66, 1].map((s) => [ax + nx * (0.15 + bend) * Math.sin(Math.PI * s) + tx * 2.2 * s, az + nz * (0.15 + bend) * Math.sin(Math.PI * s) + tz * 2.2 * s]);
    for (let k = 0; k + 1 < pts.length; k++) colored(parts, mbeam([pts[k][0], 0.02, pts[k][1]], [pts[k + 1][0], 0.02, pts[k + 1][1]], 0.02, 0.02), 0x3a3a38, own, 0.02);
  }
  // sheets and ribs thrown off the roof
  for (const [x, z, a, l] of [[2.2, 4.1, 0.4, 1.6], [3.7, -1.8, 1.3, 1.9], [-1.4, -4.0, -0.2, 1.4], [1.0, 4.3, 1.9, 1.2]] as const) {
    const sheetPiece = mslab(l, 0.04, 0.9); sheetPiece.rotateY(a);
    colored(parts, sheetPiece.translate(x, 0.02, z), RELAY_ROOF, own, 0.08);
  }
  return merge(parts.map(ensureWorldNightEmissionMask));
}

/**
 * A kit's corner office (the r2 sweep, 2026-10-16: "one form on 3 regions, identical geometry"): its ground floor, the
 * dressing of its windows and the region's own work on it.
 */
interface CornerForm {
  /** the front's ground floor a shop: its display window under the fascia, in place of two windows */
  shop: boolean;
  /** the windows' heads: plain, a sandstone head over each, a Rollladen box over each upper one */
  heads: 'none' | 'stone' | 'shutters';
  /** a blade sign off the front's corner, or a balcony on the upper floor of the +x side */
  extra?: 'bladesign' | 'balcony';
  /** air-conditioners hung under the +x side's upper windows */
  aircon?: boolean;
  /** the siege: the back and blind side's windows sheeted over, the front's ground floor bagged */
  siege?: boolean;
}
const CORNER_DEFAULT: CornerForm = { shop: false, heads: 'none' };
const CORNER_FORMS: Readonly<Record<string, CornerForm>> = {
  // Shanghai: the grey-brick corner shop, its blade sign off the corner, air-conditioners under the windows
  shanghai: { shop: true, heads: 'none', extra: 'bladesign', aircon: true },
  // the Saar: the corner Kneipe, its shopfront, sandstone heads over the windows
  saar: { shop: true, heads: 'stone' },
  // Sarajevo, the siege: the plastered block, its balcony, the UNHCR sheeting in the windows, the ground floor bagged
  sarajevo: { shop: false, heads: 'none', extra: 'balcony', siege: true },
  // Franconia, 1984: the prefab office, a Rollladen box over every upper window
  franconian: { shop: false, heads: 'shutters' },
};
// The old corner office painted 996 vertices from the kit's stream: the new build draws the same count first (every
// pool after it keeps its paint and debris) and paints from those values in turn.
const CORNER_STREAM_DRAWS = 996;

/**
 * The corner office (the r2 sweep, 2026-10-16: its windows were 21 dark plates on a solid block): a two-storey block on
 * its plinth, its four walls cut for their windows (cutWallSlab) with the glass set back in the cuts and a sill under
 * each, the floor inside between the storeys, the floor bands, the corner pilasters, the parapet's coping, the street
 * door set back under its canopy on two posts with the sign box over it, the rooftop unit with its louvres and flue, the
 * downpipes; a kit's form (CornerForm) on top.
 */
function makeCornerOffice(rng: Rng, style?: Palette, form: CornerForm = CORNER_DEFAULT): THREE.BufferGeometry {
  const r = seatedStream(rng, CORNER_STREAM_DRAWS);
  const out: THREE.BufferGeometry[] = [], p = style ?? PAL.urbanSteel, w = 8.4, d = 8.4, h = 6.6, pl = 0.36, t = 0.25, set = 0.12;
  // (a kit's office keeps within the family's footprint and its 0.4 m margin: its canopy 0.85 m deep)
  const canopy = style ? 0.85 : 1.25;
  colored(out, mbox(w + 0.2, pl, d + 0.2).translate(0, pl / 2, 0), 0x8a8780, r, 0.02);
  // the openings, each face's (onFace: u along the face)
  const grid = (us: readonly number[], ys: readonly number[]): WallOpening[] => ys.flatMap((y) => us.map((u) => ({ u, y, w: 1.12, h: 1.18 })));
  const U = [-2.65, -0.9, 0.9, 2.65];
  const shopWindow: WallOpening = { u: 0.25, y: 1.6, w: 3.0, h: 1.9 };
  const frontWins = [...(form.shop ? [shopWindow] : grid([-0.9, 0.9], [2.25])), ...grid([2.65], [2.25]), ...grid(U, [4.75])];
  const door: WallOpening = { u: -2.55, y: pl + 1.1, w: 1.5, h: 2.2 };
  const FACES: Array<{ axis: 'x' | 'z'; side: 1 | -1; half: number; wins: WallOpening[]; doors: WallOpening[] }> = [
    { axis: 'z', side: 1, half: w / 2, wins: frontWins, doors: [door] },
    { axis: 'x', side: 1, half: d / 2 - t, wins: grid(U, [2.25, 4.75]), doors: [] },
    { axis: 'z', side: -1, half: w / 2, wins: grid(U, [2.25, 4.75]), doors: [] },
    { axis: 'x', side: -1, half: d / 2 - t, wins: grid(U.slice(1), [2.25, 4.75]), doors: [] },
  ];
  const rel = (o: WallOpening): WallOpening => ({ ...o, y: o.y - pl });
  for (const face of FACES) {
    const at = face.axis === 'z' ? d / 2 : w / 2;
    const top: Array<[number, number]> = [[face.half, h - pl], [-face.half, h - pl]];
    colored(out, cutWallSlab(face.axis, face.side, at, face.half, top, face.doors.map(rel), face.wins.map(rel), t).translate(0, pl, 0), p[0], r, 0.035);
  }
  // the floor inside between the storeys, seen through the windows
  colored(out, box(w - 2 * t, 0.22, d - 2 * t).translate(0, 3.5, 0), toneOf(p[0], 0.7), r, 0.02);
  // the glass set back in each cut (sheeted over in the siege's back and blind side), the sill under it
  FACES.forEach((face, fi) => {
    const at = face.axis === 'z' ? d / 2 : w / 2, f = onFace(face.axis, face.side, at);
    const normal: [number, number, number] = face.axis === 'z' ? [0, 0, face.side] : [face.side, 0, 0];
    for (const o of face.wins) {
      const sheeted = form.siege === true && fi >= 2 && (Math.round(o.u * 10 + o.y * 7) % 3 !== 0);
      const plane = new THREE.PlaneGeometry(o.w, o.h);
      if (face.axis === 'x') plane.rotateY(face.side * Math.PI / 2); else if (face.side < 0) plane.rotateY(Math.PI);
      plane.translate(face.axis === 'x' ? face.side * (at - set) : o.u, o.y, face.axis === 'z' ? face.side * (at - set) : o.u);
      const paneColor = sheeted ? 0xd2d6d2 : (Math.round(o.u * 10 + o.y * 7) % 3 === 0) ? 0xa49b7c : 0x58737b;
      colored(out, sheeted ? plane : markWorldAperture(plane, normal), paneColor, r, 0.03);
      if (sheeted) colored(out, f(o.w, 0.05, 0.03, o.u, o.y, -set + 0.03), 0x7a6a52, r, 0.02);
      colored(out, f(o.w + 0.16, 0.07, set + 0.16, o.u, o.y - o.h / 2 - 0.035, 0.16 - (set + 0.16) / 2), p[2], r, 0.02);
      if (form.heads === 'stone') colored(out, f(o.w + 0.24, 0.16, 0.1, o.u, o.y + o.h / 2 + 0.08, 0.05), toneOf(0xb8a888, 1), r, 0.03);
      if (form.heads === 'shutters' && o.y > 4) colored(out, f(o.w + 0.12, 0.22, 0.18, o.u, o.y + o.h / 2 + 0.11, 0.09), 0xb8b4a8, r, 0.02);
    }
  });
  // the floor bands round the block
  for (const y of [1.49, 3.99]) {
    for (const s of [-1, 1]) {
      colored(out, box(w + 0.1, 0.18, 0.18).translate(0, y, s * (d / 2 + 0.04)), p[1], r, 0.02);
      colored(out, box(0.18, 0.18, d + 0.1).translate(s * (w / 2 + 0.04), y, 0), p[1], r, 0.02);
    }
  }
  // the roof slab, the parapet's coping, the corner pilasters, the downpipes
  colored(out, mslab(w + 0.5, 0.24, d + 0.5).translate(0, h + 0.1, 0), p[2], r, 0.03);
  for (const sz of [-1, 1]) colored(out, box(w + 0.5, 0.12, 0.3).translate(0, h + 0.28, sz * (d / 2 + 0.08)), p[1], r, 0.02);
  for (const sx of [-1, 1]) colored(out, box(0.3, 0.12, d + 0.5).translate(sx * (w / 2 + 0.08), h + 0.28, 0), p[1], r, 0.02);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) colored(out, mbox(0.36, h, 0.36).translate(sx * (w / 2 - 0.1), h / 2, sz * (d / 2 - 0.1)), p[1], r, 0.02);
  for (const [x, z] of [[w / 2 + 0.08, -d / 2 + 0.3], [-w / 2 - 0.08, -d / 2 + 0.3]] as const) colored(out, mbox(0.11, h, 0.11).translate(x, h / 2, z), p[2], r, 0.02);
  // the street door set back in its cut, its frame, the canopy on two posts, the sign box over it
  const fz = d / 2;
  colored(out, onFace('z', 1, fz)(1.48, 2.19, 0.05, door.u, pl + 1.095, -set), p[2], r, 0.03);
  for (const s of [-1, 1]) colored(out, box(0.12, 2.32, 0.12).translate(door.u + s * 0.81, pl + 1.16, fz + 0.06), p[1], r, 0.02);
  colored(out, box(1.74, 0.12, 0.12).translate(door.u, pl + 2.26, fz + 0.06), p[1], r, 0.02);
  colored(out, pitchSkillionRoof(mroof(3.2, 0.14, canopy), 'z', 1, 0.07).translate(-2.55, 3.10, fz + canopy / 2 - 0.09), p[1], r, 0.03);
  for (const x of [-3.85, -1.25]) colored(out, mbox(0.13, 3.0, 0.13).translate(x, 1.5, fz + canopy - 0.21), p[2], r, 0.02);
  colored(out, mbox(3.4, 0.5, 0.14).translate(-2.55, 3.55, fz + 0.12), 0x6b2f28, r, 0.02);
  // the rooftop unit, its louvres and the flue
  colored(out, mbox(2.5, 0.74, 2.2).translate(1.65, h + 0.49, -1.5), p[1], r, 0.03);
  for (let k = 0; k < 6; k++) colored(out, box(0.04, 0.08, 2.0).translate(1.65 + 1.27, h + 0.26 + k * 0.1, -1.5), p[2], r, 0.02);
  colored(out, cylinder(0.12, 0.12, 0.6, 8).translate(0.85, h + 0.55, -2.2), p[2], r, 0.02);
  // the region's own work on it
  if (form.shop) {
    // the shopfront: the fascia board over the display window, its stall riser's plinth before it
    colored(out, mbox(3.5, 0.42, 0.14).translate(shopWindow.u, shopWindow.y + shopWindow.h / 2 + 0.3, fz + 0.07), toneOf(p[2], 1.2), r, 0.02);
    colored(out, mbox(3.3, 0.24, 0.24).translate(shopWindow.u, pl + 0.12, fz + 0.12), 0x8a8780, r, 0.02);
  }
  if (form.extra === 'bladesign') {
    // the blade sign off the front by its +x corner, on its two brackets
    colored(out, mbox(0.14, 2.4, 0.7).translate(3.55, 4.3, fz + 0.5), 0xa8322a, r, 0.02);
    for (const y of [3.4, 5.2]) colored(out, box(0.08, 0.08, 0.16).translate(3.55, y, fz + 0.08), p[2], r, 0.02);
  }
  if (form.aircon) {
    // the air-conditioners hung on the +x side under its upper windows
    for (const z of [-2.65, -0.9, 0.9, 2.65]) {
      colored(out, box(0.34, 0.5, 0.78).translate(w / 2 + 0.19, 3.75, z), 0xd2d2cc, r, 0.02);
      colored(out, box(0.36, 0.05, 0.6).translate(w / 2 + 0.18, 3.475, z), p[2], r, 0.02);
    }
  }
  if (form.extra === 'balcony') {
    // the balcony on the +x side's upper floor before its middle windows: the slab, its rail on posts
    colored(out, mslab(0.6, 0.15, 3.4).translate(w / 2 + 0.3, 3.93, 0), p[1], r, 0.02);
    colored(out, box(0.05, 0.06, 3.4).translate(w / 2 + 0.57, 4.92, 0), p[2], r, 0.02);
    for (const z of [-1.675, 0, 1.675]) colored(out, box(0.05, 0.92, 0.05).translate(w / 2 + 0.57, 4.465, z), p[2], r, 0.02);
    for (const z of [-1.675, 1.675]) colored(out, box(0.55, 0.06, 0.05).translate(w / 2 + 0.3, 4.92, z), p[2], r, 0.02);
  }
  if (form.siege) {
    // the front's ground-floor windows bagged up to their sills
    for (const o of frontWins.filter((o) => o.y < 3)) for (let k = 0; k < 3; k++) {
      colored(out, mbox(o.w + 0.4, 0.4, 0.4, 0.07).translate(o.u, pl + 0.2 + k * 0.4, fz + 0.22), toneOf(0x8e7f5e, 1 - (k % 2) * 0.05), r, 0.06);
    }
  }
  return mergeConnectedStructure('corneroffice', out);
}

// ---------------------------------------------------------------------------
// Mars bases (owner 2026-09-18: "add mars map mode ... make it have space bases"): six destructible
// station pieces in the same grounded-part idiom as the field huts — a domed habitat with its airlock, a
// cylindrical module on landing legs with a roof panel, a comms mast with its dish, a tilted solar array, a
// pair of cradled fuel spheres and a lit landing pad. Accent orange marks doors and warning bands.
const MARS_ACCENT = 0xd8712a, MARS_GLASS = 0x86b9d8, MARS_CELL = 0x1f2f4a;

function makeHabDome(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.orbital, r = 6.4;
  colored(out, cylinder(r + 0.5, r + 0.7, 0.7, 24).translate(0, 0.35, 0), p[2], rng, 0.04);
  const dome = new THREE.SphereGeometry(r, 20, 9, 0, Math.PI * 2, 0, Math.PI * 0.5);
  colored(out, dome.translate(0, 0.62, 0), p[1], rng, 0.05);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const rib = box(0.18, 0.18, r * 1.02); rib.rotateX(Math.PI / 2);
    // a curved seam approximated by a short tangent bar at the dome's shoulder
    const bar = box(0.22, 0.22, 2.6).translate(0, r * 0.62 + 0.62, r * 0.74).rotateY(a);
    colored(out, bar, p[2], rng, 0.03);
    rib.dispose();
  }
  // airlock tunnel with an orange door at the front
  colored(out, box(2.6, 2.6, 3.2).translate(0, 1.3, r + 0.9), p[0], rng, 0.05);
  colored(out, markWorldAperture(box(1.5, 1.9, 0.12), [0, 0, 1]).translate(0, 1.2, r + 2.56), MARS_ACCENT, rng, 0.02);
  for (const side of [-1, 1]) colored(out, markWorldAperture(box(0.10, 1.1, 1.4), [side, 0, 0])
    .translate(side * (r * 0.72), 3.6, 0), MARS_GLASS, rng, 0.02);
  colored(out, cylinder(0.12, 0.16, 2.4, 8).translate(0, r + 0.62 + 1.1, 0), p[2], rng, 0.02);
  return mergeConnectedStructure('habdome', out);
}

function makeHabModule(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.orbital, r = 2.3, len = 9.0;
  for (const x of [-1.5, 1.5]) for (const z of [-3.2, 3.2]) {
    colored(out, box(0.5, 1.1, 0.5).translate(x, 0.55, z), p[2], rng, 0.03);
  }
  const body = cylinder(r, r, len, 16); body.rotateX(Math.PI / 2);
  colored(out, body.translate(0, r + 0.6, 0), p[0], rng, 0.05);
  for (const z of [-len / 2 - 0.15, len / 2 + 0.15]) {
    const cap = cylinder(r + 0.12, r + 0.12, 0.3, 16); cap.rotateX(Math.PI / 2);
    colored(out, cap.translate(0, r + 0.6, z), p[2], rng, 0.03);
  }
  colored(out, markWorldAperture(box(1.3, 1.7, 0.14), [0, 0, 1]).translate(0, r + 0.2, len / 2 + 0.36), MARS_ACCENT, rng, 0.02);
  for (const side of [-1, 1]) for (const z of [-2.4, 0, 2.4]) {
    colored(out, markWorldAperture(box(0.10, 0.7, 0.9), [side, 0, 0]).translate(side * (r + 0.02), r + 1.2, z), MARS_GLASS, rng, 0.02);
  }
  colored(out, box(0.32, 0.7, 0.32).translate(0, 2 * r + 0.6 + 0.35, 0), p[2], rng, 0.03);
  colored(out, slab(5.6, 0.12, 3.0).translate(0, 2 * r + 0.6 + 0.76, 0), MARS_CELL, rng, 0.03);
  return mergeConnectedStructure('habmodule', out);
}

function makeCommsMast(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.orbital, h = 14.0;
  colored(out, box(3.2, 1.1, 3.2).translate(0, 0.55, 0), p[2], rng, 0.03);
  colored(out, cylinder(0.32, 0.46, h, 10).translate(0, 1.1 + h / 2, 0), p[0], rng, 0.04);
  for (const y of [5.0, 9.0, 13.0]) colored(out, box(2.8, 0.14, 0.14).translate(0, y, 0), p[2], rng, 0.03);
  colored(out, box(0.28, 0.28, 1.4).translate(0, 10.6, 0.9), p[2], rng, 0.03);
  const dish = cylinder(1.9, 0.5, 0.55, 14); dish.rotateX(Math.PI / 2);
  colored(out, dish.translate(0, 10.6, 1.85), p[1], rng, 0.04);
  colored(out, cylinder(0.12, 0.12, 0.8, 8).translate(0, 1.1 + h + 0.4, 0), MARS_ACCENT, rng, 0.02);
  return mergeConnectedStructure('commsmast', out);
}

function makeSolarArray(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.orbital;
  for (const z of [-3.1, 0, 3.1]) {
    for (const x of [-3.6, 0, 3.6]) colored(out, box(0.22, 2.2, 0.22).translate(x, 1.1, z), p[2], rng, 0.03);
    const panel = slab(9.2, 0.10, 2.5); panel.rotateX(-0.42);
    colored(out, panel.translate(0, 2.62, z), MARS_CELL, rng, 0.03);
    colored(out, box(9.2, 0.12, 0.16).translate(0, 2.2, z), p[0], rng, 0.03);
  }
  colored(out, box(0.6, 0.8, 0.6).translate(4.6, 0.4, 3.1), p[0], rng, 0.03);
  return mergeConnectedStructure('solararray', out);
}

function makeFuelTanks(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.orbital, r = 2.1;
  for (const z of [-2.7, 2.7]) {
    colored(out, box(3.0, 0.8, 3.0).translate(0, 0.4, z), p[2], rng, 0.03);
    colored(out, new THREE.SphereGeometry(r, 18, 12).translate(0, r + 0.3, z), p[1], rng, 0.04);
    colored(out, box(3.2, 0.24, 0.24).translate(0, r + 0.3, z), MARS_ACCENT, rng, 0.02);
    colored(out, cylinder(0.16, 0.16, 0.9, 8).translate(0, 2 * r + 0.3 + 0.4, z), p[2], rng, 0.03);
  }
  colored(out, box(0.26, 0.26, 3.4).translate(0, r + 0.3, 0), p[2], rng, 0.03);
  colored(out, box(1.2, 1.1, 0.9).translate(2.6, 0.55, 0), p[0], rng, 0.03);
  return mergeConnectedStructure('fueltanks', out);
}

function makeLandingPad(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = PAL.orbital, r = 9.0;
  colored(out, cylinder(r, r + 0.4, 0.5, 8).translate(0, 0.25, 0), p[2], rng, 0.03);
  colored(out, cylinder(3.2, 3.2, 0.08, 20).translate(0, 0.53, 0), MARS_ACCENT, rng, 0.02);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    colored(out, box(0.4, 0.3, 0.4).translate(Math.cos(a) * (r - 0.7), 0.64, Math.sin(a) * (r - 0.7)), p[1], rng, 0.02);
  }
  // pad control kiosk with its beacon mast on the apron edge
  colored(out, box(2.6, 2.4, 3.2).translate(r - 2.4, 1.7, 0), p[0], rng, 0.04);
  colored(out, markWorldAperture(box(0.10, 0.8, 2.0), [-1, 0, 0]).translate(r - 3.72, 2.1, 0), MARS_GLASS, rng, 0.02);
  colored(out, cylinder(0.12, 0.15, 3.6, 8).translate(r - 2.4, 2.9 + 1.8, -1.0), p[2], rng, 0.03);
  colored(out, cylinder(0.2, 0.2, 0.3, 8).translate(r - 2.4, 2.9 + 3.6 + 0.15, -1.0), MARS_ACCENT, rng, 0.02);
  return mergeConnectedStructure('landingpad', out);
}

function lightMeta(
  id: string,
  family: string,
  hw: number,
  hl: number,
  h: number,
  pal: Palette,
  build: LightStructureBuilder,
  debrisMaterial: DebrisMaterial = 'wood',
  brokenBuild: LightStructureBuilder | null = null,
): DestructibleBuildingType {
  const surfaceMaterial: DestructibleBuildingType['surfaceMaterial'] = debrisMaterial === 'canvas'
    ? 'structureCanvas'
    : debrisMaterial === 'metal' ? 'structureMetal' : 'structureWood';
  const instanceTintStrength = debrisMaterial === 'metal'
    ? 0.035 : debrisMaterial === 'canvas' ? 0.045 : 0.07;
  const base = {
    id, family, cls: 'break' as const, mat: surfaceMaterial, surfaceMaterial,
    contact: 'ob' as const, collider: true as const,
    hw, hl, r: Math.hypot(hw, hl), h, keep: 0.84, crushMin: 4.5,
    // (props #1: the build reads its pieces as it merges, withCraftCapture)
    // (the space and polar stations are their own family, #12: they keep their broken builds until each is rebuilt
    // member by member, spaceKit.ts)
    build: family === 'orbital' && !SPACE_KINDS.includes(id) ? (rng: Rng) => withPartTagScope(() => build(rng)) : (rng: Rng) => withCraftCapture({ bucket: surfaceMaterial, material: debrisMaterial === 'metal' ? 'metal' : debrisMaterial === 'canvas' ? 'canvas' : 'timber' }, () => build(rng)),
    instanceTintStrength,
  };
  return {
    ...base,
    // (the facades lane, 2026-10-08) a structure with its own broken state (the Quonset's buckled arch, the greenhouse's
    // stripped ribs) keeps it; the rest the shared debris
    broken: brokenBuild ?? ((rng: Rng) => debris(base, pal, rng, debrisMaterial)),
    ...(brokenBuild ? { ownBroken: true as const } : {}),
  };
}

const orbital = createOrbitalStructures({ box, cylinder, colored, mergeConnectedStructure,
  merge: (parts) => merge(parts.map(ensureWorldNightEmissionMask)) });

export const DESTRUCTIBLE_BUILDING_TYPES: Record<string, DestructibleBuildingType> = {
  fieldhut: lightMeta('fieldhut', 'rural', 2.3, 3.5, 4.1, PAL.timber, makeFieldHut),
  leanto: lightMeta('leanto', 'rural', 2.9, 2.50, 3.1, PAL.paleWood, (rng) => { makeLeanTo(rng).dispose(); return makeLeanToCraft(kindStream('leanto')); }),
  huntingblind: lightMeta('huntingblind', 'woodland', 1.84, 1.68, 5.5, PAL.timber, (rng) => { makeHuntingBlind(rng).dispose(); return makeHuntingBlindCraft(kindStream('huntingblind')); }),
  fishershack: lightMeta('fishershack', 'coastal', 2.7, 4.2, 4.7, PAL.nordic, makeFisherShack),
  saunahut: lightMeta('saunahut', 'nordic', 2.5, 3.2, 4.4, PAL.nordic, makeSaunaHut),
  alpinerefuge: lightMeta('alpinerefuge', 'alpine', 3.3, 4.29, 5.8, PAL.nordic, makeAlpineRefuge),
  stilthouse: lightMeta('stilthouse', 'wetland', 3.36, 4.46, 6.5, PAL.paleWood, makeStiltHouse),
  longhouse: lightMeta('longhouse', 'tribal', 3.7, 6.8, 6.6, PAL.timber, makeLonghouse),
  deserttent: lightMeta('deserttent', 'desert-camp', 3.10, 4.4, 3.4, PAL.desert, (rng) => { makeDesertTent(rng).dispose(); return makeDesertTentCraft(kindStream('deserttent')); }, 'canvas'),
  commandtent: lightMeta('commandtent', 'military-camp', 3.5, 4.43, 5.2, PAL.khaki, (rng) => { makeCommandTent(rng).dispose(); return makeCommandTentCraft(kindStream('commandtent')); }, 'canvas'),
  fieldhospital: lightMeta('fieldhospital', 'military-camp', 4.98, 4.75, 3.4, PAL.canvas, (rng) => { makeFieldHospital(rng).dispose(); return makeFieldHospitalCraft(kindStream('fieldhospital')); }, 'canvas'),
  // (the looks lane, 2026-10-13: the old builder's draws spent, the post built member by member on its own stream)
  guardpost: lightMeta('guardpost', 'military', 2.02, 1.98, 4.1, PAL.steel, (rng) => { makeGuardPost(rng).dispose(); return makeGuardPostCraft(kindStream('guardpost')); }, 'metal'),
  motorpool: lightMeta('motorpool', 'military', 4.91, 6.18, 4.2, PAL.steel, (rng) => { makeMotorPool(rng).dispose(); return makeMotorPoolCraft(kindStream('motorpool')); }, 'metal'),
  quonsethut: lightMeta('quonsethut', 'industrial', 3.49, 5.86, 4.0, PAL.steel, (rng) => { makeQuonsetHut(rng).dispose(); return makeQuonsetHutCraft(kindStream('quonsethut')); }, 'metal', makeQuonsetHutBroken),
  transformershed: lightMeta('transformershed', 'industrial', 3.0, 2.8, 4.7, PAL.steel, (rng) => { makeTransformerShed(rng).dispose(); return makeTransformerShedCraft(kindStream('transformershed')); }, 'metal'),
  checkpointhut: lightMeta('checkpointhut', 'military', 2.40, 3.7, 3.3, PAL.steel, (rng) => { makeCheckpointHut(rng).dispose(); return makeCheckpointHutCraft(kindStream('checkpointhut')); }, 'metal'),
  securityoffice: lightMeta('securityoffice', 'urban', 3.95, 5.1, 5.2, PAL.urbanSteel, (rng) => { makeSecurityOffice(rng).dispose(); return makeSecurityOfficeCraft(kindStream('securityoffice')); }, 'metal'),
  servicegarage: lightMeta('servicegarage', 'urban-industrial', 5.23, 6.3, 6.2, PAL.urbanSteel, (rng) => { makeServiceGarage(rng).dispose(); return makeServiceGarageCraft(kindStream('servicegarage')); }, 'metal'),
  relaystation: lightMeta('relaystation', 'urban-industrial', 3.38, 3.68, 12.9, PAL.urbanSteel, makeRelayStation, 'metal', makeRelayStationBroken),
  corneroffice: lightMeta('corneroffice', 'urban', 4.48, 4.73, 7.5, PAL.urbanSteel, makeCornerOffice, 'metal'),
  // Mars bases (round 23, 2026-09-18) — footprints follow the visible geometry (propPlacement receipt); the stations'
  // footprints are spaceKit's, which lays each apron to its own
  missioncontrol: lightMeta('missioncontrol', 'orbital', ...SPACE_FOOTPRINT.missioncontrol, 12.6, PAL.orbital, (rng) => { orbital.missioncontrol(rng).dispose(); return spaceCraftBuild('missioncontrol', 'moon'); }, 'metal'),
  // (props #12: Mars's greenhouse is the only one placed; its film pillows and ribs break in its settled wreck)
  greenhouse: lightMeta('greenhouse', 'orbital', ...SPACE_FOOTPRINT.greenhouse, 5.9, PAL.orbital, (rng) => { orbital.greenhouse(rng).dispose(); return spaceCraftBuild('greenhouse', 'mars'); }, 'metal'),
  ascentlander: lightMeta('ascentlander', 'orbital', ...SPACE_FOOTPRINT.ascentlander, 13.0, PAL.orbital, (rng) => { orbital.ascentlander(rng).dispose(); return spaceCraftBuild('ascentlander', 'moon'); }, 'metal'),
  rovergarage: lightMeta('rovergarage', 'orbital', ...SPACE_FOOTPRINT.rovergarage, 7.1, PAL.orbital, (rng) => { orbital.rovergarage(rng).dispose(); return spaceCraftBuild('rovergarage', 'moon'); }, 'metal'),
  habdome: lightMeta('habdome', 'orbital', ...SPACE_FOOTPRINT.habdome, 9.4, PAL.orbital, (rng) => { makeHabDome(rng).dispose(); return spaceCraftBuild('habdome', 'moon'); }, 'metal'),
  habmodule: lightMeta('habmodule', 'orbital', ...SPACE_FOOTPRINT.habmodule, 6.05, PAL.orbital, (rng) => { makeHabModule(rng).dispose(); return spaceCraftBuild('habmodule', 'moon'); }, 'metal'),
  commsmast: lightMeta('commsmast', 'orbital', ...SPACE_FOOTPRINT.commsmast, 15.9, PAL.orbital, (rng) => { makeCommsMast(rng).dispose(); return spaceCraftBuild('commsmast', 'moon'); }, 'metal'),
  solararray: lightMeta('solararray', 'orbital', ...SPACE_FOOTPRINT.solararray, 3.2, PAL.orbital, (rng) => { makeSolarArray(rng).dispose(); return spaceCraftBuild('solararray', 'moon'); }, 'metal'),
  fueltanks: lightMeta('fueltanks', 'orbital', ...SPACE_FOOTPRINT.fueltanks, 5.4, PAL.orbital, (rng) => { makeFuelTanks(rng).dispose(); return spaceCraftBuild('fueltanks', 'moon'); }, 'metal'),
  landingpad: lightMeta('landingpad', 'orbital', ...SPACE_FOOTPRINT.landingpad, 6.9, PAL.orbital, (rng) => { makeLandingPad(rng).dispose(); return spaceCraftBuild('landingpad', 'moon'); }, 'metal'),
};

// ------------------------------------------------------------------------------------------ regional light variants
// Regional-buildings lane (2026-10-03; gauntlet wave 15: "the American plank barn with the shingle roof and ranch rail
// fence is still in [Jade River Delta's] street", Kohima's "bare plank barn on posts"). A map that adopts an
// architecture kit (maps/regional) builds these in place of the generic light families under the same key (props.ts
// LOCAL_TYPES): the footprint (hw, hl, h), class, hit points, crush threshold and debris shape stay the family's; the
// build and its palette are the region's. Every build stands inside the family's footprint box.

const REGIONAL_PAL = {
  goralLog: [0x5a4330, 0x6f5640, 0x5e5a52],
  tin: [0x8f9699, 0xb8bfc1, 0x4b5053],
  mud: [0x7b6650, 0x9c8669, 0x4f4335],
  rorbu: [0x8c3326, 0xe8e6de, 0x34373a],
  bamboo: [0x9f8a62, 0xbfa97e, 0x5d4f37],
  thatch: [0x7c6b4d, 0x9f8c65, 0x3e3327],
  // map revival lane 2 (round 2): the Serranía's limewash, its canal tiles, the grey of a dado
  cal: [0xe6e1d6, 0xa65a36, 0x8a8478],
  nagaWood: [0x5b4735, 0x856b51, 0x2f251b],
  nipa: [0x6e6447, 0x8f8460, 0x3a3426],
  mekongPlank: [0x6f6150, 0x8d7c66, 0x3c342b],
  // the Mount Lyell works' corrugated iron: weathered galvanised, the rusted roofs, the dark of a doorway
  lyellIron: [0x8c8478, 0x6e4a38, 0x3a3634],
  // Siwa's kershef (salt-crusted mud): the wall, its paler crust, the palm-trunk timber
  kershef: [0x9a8a74, 0xb3a58d, 0x5e5243],
  concrete: [0x8f8d86, 0xa9a79f, 0x55544f],
  // the Maurienne's larch, weathered silver-brown (the Savoyard kit's mazot)
  larch: [0x6b5a48, 0x857055, 0x3d3329],
  // the Virgin Lands: the settlers' vagonchik (painted boards, its sheet roof, the chassis' black) and the saman (sun-dried
  // clay brick, its paler clay plaster, the poles' grey)
  vagon: [0x6c7a64, 0x8e928c, 0x2e302e],
  saman: [0x9c8464, 0xb59e7a, 0x5e5446],
} as const satisfies Record<string, Palette>;

/** A light gable roof built at the origin and moved: the shared roof helper lays its planes out centred on x = 0. */
function shiftedGableRoof(out: THREE.BufferGeometry[], x: number, w: number, d: number, wallH: number, roofH: number,
  y0: number, colour: number, rng: Rng): void {
  const roof: THREE.BufferGeometry[] = [];
  addLightGableRoof(roof, w, d, wallH, roofH, y0, colour, rng);
  for (const part of roof) out.push(part.translate(x, 0, 0));
}

/**
 * The char homestead (Jamuna, Bangladesh): a galvanised-sheet house on its raised earthen plinth above the flood line,
 * a two-slope tin roof, a bamboo-posted veranda under a tin awning along the yard side, mud steps.
 */
function makeBengalHomestead(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], tin = REGIONAL_PAL.tin, mud = REGIONAL_PAL.mud, bam = REGIONAL_PAL.bamboo;
  colored(out, mbox(7.0, 0.9, 13.0).translate(0, 0.45, 0), mud[0], rng, 0.06);
  colored(out, mbox(7.3, 0.32, 13.3).translate(0, 0.16, 0), mud[2], rng, 0.05);
  const x0 = -0.8, y0 = 0.9, w = 5.4, d = 10.6, wallH = 2.5, roofH = 1.5;
  colored(out, mbox(w, wallH, d).translate(x0, y0 + wallH / 2, 0), tin[0], rng, 0.1);
  for (const z of [d / 2 - 0.06, -d / 2 + 0.06]) colored(out, gable(w, roofH, 0.12).translate(x0, y0 + wallH, z), tin[0], rng);
  shiftedGableRoof(out, x0, w, d, wallH, roofH, y0, tin[2], rng);
  // the veranda on the yard side: bamboo posts standing on the plinth under a tin awning leaning on the wall
  const xv = x0 + w / 2;
  for (const z of [-4.0, -1.35, 1.35, 4.0]) colored(out, cylinder(0.07, 0.08, 2.32).translate(xv + 1.25, y0 + 1.16, z), bam[2], rng);
  const awning = pitchSkillionRoof(mroof(1.55, 0.06, 9.6), 'x', 1, 0.2);
  colored(out, awning.translate(xv + 0.74, y0 + 2.36, 0), tin[1], rng);
  colored(out, mbox(0.06, 1.95, 1.0).translate(xv + 0.03, y0 + 0.98, 0), 0x3a2e24, rng, 0.04);
  for (const z of [-3.2, 3.2]) colored(out, markWorldAperture(box(0.06, 0.78, 0.9), [1, 0, 0]).translate(xv + 0.03, y0 + 1.52, z), 0x52656a, rng, 0.04);
  colored(out, mbox(0.5, 0.45, 1.3).translate(xv + 1.45, 0.22, 0), mud[1], rng, 0.05);
  return mergeConnectedStructure('longhouse', out);
}

/** A flood-season house on bamboo stilts: woven-mat walls on a bamboo platform, a tin roof, a ladder of rungs. */
function makeBengalStiltHouse(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], tin = REGIONAL_PAL.tin, bam = REGIONAL_PAL.bamboo;
  const lift = 1.7, w = 4.6, d = 6.2, wallH = 2.3, roofH = 1.35;
  for (const x of [-w / 2 + 0.2, w / 2 - 0.2]) for (const z of [-d / 2 + 0.2, 0, d / 2 - 0.2]) {
    colored(out, cylinder(0.08, 0.1, lift + 0.1).translate(x, (lift + 0.1) / 2, z), bam[2], rng);
  }
  colored(out, mslab(w + 0.6, 0.12, d + 0.6).translate(0, lift + 0.06, 0), bam[1], rng);
  const y0 = lift + 0.12;
  colored(out, mbox(w, wallH, d).translate(0, y0 + wallH / 2, 0), bam[0], rng, 0.1);
  for (const z of [d / 2 - 0.06, -d / 2 + 0.06]) colored(out, gable(w, roofH, 0.12).translate(0, y0 + wallH, z), bam[0], rng);
  addLightGableRoof(out, w, d, wallH, roofH, y0, tin[0], rng);
  colored(out, mbox(0.06, 1.8, 0.85).translate(w / 2 + 0.03, y0 + 0.9, 1.4), 0x3a2e24, rng, 0.04);
  colored(out, markWorldAperture(box(0.06, 0.7, 0.8), [1, 0, 0]).translate(w / 2 + 0.03, y0 + 1.35, -1.4), 0x52656a, rng, 0.04);
  // the ladder: two bamboo rails leaning from the ground to the platform edge, rungs lashed across them
  const foot = w / 2 + 1.1, head = w / 2 + 0.32, run = foot - head;
  const railLen = Math.hypot(run, lift), lean = Math.atan2(run, lift);
  for (const dz of [-0.45, 0.45]) {
    const rail = mbox(0.07, railLen, 0.07); rail.rotateZ(lean);
    colored(out, rail.translate((foot + head) / 2, lift / 2, 1.4 + dz), bam[2], rng);
  }
  for (let i = 0; i < 5; i++) {
    const y = 0.3 + i * 0.32;
    colored(out, mbox(0.07, 0.07, 0.98).translate(foot - run * (y / lift), y, 1.4), bam[1], rng);
  }
  return mergeConnectedStructure('stilthouse', out);
}

/** A fisherman's shed on the char: woven-mat walls under a low tin roof, a net drying on a bamboo frame. */
function makeBengalFisherShed(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], tin = REGIONAL_PAL.tin, bam = REGIONAL_PAL.bamboo;
  const w = 4.2, d = 5.6, wallH = 2.0, roofH = 0.9, z0 = -0.9;
  const shed: THREE.BufferGeometry[] = [];
  colored(shed, mbox(w, wallH, d).translate(0, wallH / 2, 0), bam[0], rng, 0.1);
  for (const z of [d / 2 - 0.06, -d / 2 + 0.06]) colored(shed, gable(w, roofH, 0.12).translate(0, wallH, z), bam[0], rng);
  addLightGableRoof(shed, w, d, wallH, roofH, 0, tin[0], rng);
  colored(shed, mbox(1.0, 1.7, 0.06).translate(0.6, 0.85, d / 2 + 0.03), 0x3a2e24, rng, 0.04);
  for (const part of shed) out.push(part.translate(0, 0, z0));
  // the net frame off the open end: two bamboo poles and the net hung between them, touching the shed's gable
  const zn = z0 + d / 2 + 0.75;
  for (const x of [-1.6, 1.6]) colored(out, cylinder(0.05, 0.06, 2.3).translate(x, 1.15, zn), bam[2], rng);
  colored(out, mslab(3.3, 1.5, 0.04).translate(0, 1.35, zn), 0x55604f, rng, 0.08);
  colored(out, mbox(3.4, 0.06, 0.06).translate(0, 2.25, zn), bam[2], rng);
  colored(out, mbox(0.06, 0.06, 0.9).translate(-1.6, 2.2, zn - 0.45), bam[2], rng);
  return mergeConnectedStructure('fishershack', out);
}

/**
 * A casemate of the Vallo Alpino (the Savoyard kit's mountain refuge, map revival lane 2, 2026-10-05): a concrete block
 * under a thick roof slab with stones bedded on it, two splayed embrasures and their slits to the front, one to the
 * side, the entrance at the back behind its blast wall with a steel door.
 */
/**
 * (the r2 sweep, 2026-10-16) The casemate's first build, kept for the draws it takes from the props stream (the kit's
 * refuge builds on that stream: spentDraws spends them exactly, so every pool placed after it on Mont-Cenis keeps its
 * seat); never drawn.
 */
function makeSavoyardCasemateLegacy(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], c = REGIONAL_PAL.concrete;
  const w = 5.8, d = 6.0, h = 2.6, z0 = 0;
  colored(out, mbox(w, h, d).translate(0, h / 2, z0), c[0], rng, 0.05);
  colored(out, mslab(w + 0.5, 0.6, d + 0.5).translate(0, h + 0.3, z0), c[1], rng, 0.05);
  for (let k = 0; k < 9; k++) {
    const x = (rng() - 0.5) * (w - 0.6), z = z0 + (rng() - 0.5) * (d - 0.6), s = 0.35 + rng() * 0.35;
    colored(out, mbox(s * 1.4, 0.18 + rng() * 0.2, s).translate(x, h + 0.68, z), 0x6f6c66, rng, 0.12);
  }
  // the front embrasures: a splay frame proud of the wall and the dark slit in it
  for (const x of [-1.5, 1.5]) {
    colored(out, mbox(1.4, 0.8, 0.22).translate(x, 1.65, z0 + d / 2 + 0.11), c[1], rng, 0.04);
    colored(out, mbox(1.0, 0.22, 0.06).translate(x, 1.65, z0 + d / 2 + 0.25), 0x1b1c1d, rng, 0.02);
  }
  colored(out, mbox(0.22, 0.8, 1.4).translate(w / 2 + 0.11, 1.65, z0 + 0.6), c[1], rng, 0.04);
  colored(out, mbox(0.06, 0.22, 1.0).translate(w / 2 + 0.25, 1.65, z0 + 0.6), 0x1b1c1d, rng, 0.02);
  // the entrance at the back: the steel door and the blast wall before it
  colored(out, mbox(0.95, 1.9, 0.06).translate(-1.2, 0.95, z0 - d / 2 - 0.03), 0x44494a, rng, 0.04);
  colored(out, mbox(3.2, 2.2, 0.5).translate(-1.0, 1.1, z0 - d / 2 - 1.05), c[0], rng, 0.05);
  colored(out, mbox(0.5, 2.2, 1.1).translate(-2.85, 1.1, z0 - d / 2 - 0.55), c[0], rng, 0.05);
  return mergeConnectedStructure('alpinerefuge', out);
}

/**
 * (the r2 sweep, 2026-10-16: its embrasures and door read as dark plates stuck on the faces) The casemate built as the
 * Vallo Alpino cast it: the body on its footing course under the oversailing roof slab and its rock cover, each
 * embrasure a stepped throat — the splayed outer frame round the opening, the inner step, the steel embrasure plate with
 * its slit at the back — the entrance's armoured door set in its reveal behind the frame, the blast wall before it, the
 * air intake's hood and the periscope's tube on the roof. On a stream of its own after the old build's draws.
 */
function makeSavoyardCasemate(rng: Rng): THREE.BufferGeometry {
  const r = spentDraws(makeSavoyardCasemateLegacy, rng, 0xca5e);
  const out: THREE.BufferGeometry[] = [], c = REGIONAL_PAL.concrete, steel = 0x44494a, dark = 0x1b1c1d;
  const w = 5.8, d = 6.0, h = 2.6;
  const dress = <T extends THREE.BufferGeometry>(geo: T): T => { geo.userData.noCollision = true; return geo; };
  // the body on its footing course (sunk into the scree), the roof slab oversailing it, the rock cover over the slab
  colored(out, mbox(w + 0.3, 0.42, d + 0.3, 0.06).translate(0, 0.16, 0), c[2], r, 0.05);
  colored(out, mbox(w, h - 0.37, d, 0.03).translate(0, 0.37 + (h - 0.37) / 2, 0), c[0], r, 0.05);
  colored(out, mslab(w + 0.5, 0.6, d + 0.5).translate(0, h + 0.3, 0), c[1], r, 0.05);
  // (dome-detail-275) the rock cover bedded in a low mound of earth and scree on the slab (they lay on its bare top)
  const v = kindStream('alpinerefuge@savoyard:cover'), slabTop = h + 0.6, moundH = 0.22;
  const mound = new THREE.CylinderGeometry(0.82, 1, moundH, 4, 1).rotateY(Math.PI / 4).scale((w - 0.1) / 2 / Math.SQRT1_2, 1, (d - 0.1) / 2 / Math.SQRT1_2);
  colored(out, scaleUV(mound.translate(0, slabTop + moundH / 2 - 0.01, 0), 1.2, 0.6), 0x8a8674, r, 0.1);
  for (let k = 0; k < 9; k++) {
    const x = (r() - 0.5) * (w - 0.6), z = (r() - 0.5) * (d - 0.6), s = 0.35 + r() * 0.35;
    const sh = 0.18 + r() * 0.2, stone = mbox(s * 1.4, sh, s);
    stone.rotateY((v() - 0.5) * 1.6).rotateZ((v() - 0.5) * 0.3);
    colored(out, stone.translate(x, slabTop + moundH * 0.55 + sh * 0.25, z), toneOf(0x8a867c, 0.85 + v() * 0.3), r, 0.12);
  }
  // an embrasure on a face: the splayed outer frame (four cast members round its throat, 26 cm proud), the inner step
  // inside it on the wall, the steel plate at the back with its slit
  const embrasure = (axis: 'x' | 'z', side: 1 | -1, at: number, u: number, y: number): void => {
    const lay = (lu: number, lh: number, ld: number, uu: number, yy: number, n: number, colour: number, j = 0.04) => {
      const g = axis === 'z' ? mbox(lu, lh, ld, 0.02).translate(uu, yy, side * (at + n)) : mbox(ld, lh, lu, 0.02).translate(side * (at + n), yy, uu);
      colored(out, g, colour, r, j);
    };
    const ow = 1.4, oh = 0.86, tw = 0.92, th = 0.42, deep = 0.26;
    lay(ow, (oh - th) / 2, deep, u, y + th / 2 + (oh - th) / 4, deep / 2, c[1]);
    lay(ow, (oh - th) / 2, deep, u, y - th / 2 - (oh - th) / 4, deep / 2, c[1]);
    for (const s of [-1, 1]) lay((ow - tw) / 2, th, deep, u + s * (tw / 2 + (ow - tw) / 4), y, deep / 2, c[1]);
    // the inner step: its throat 70 x 24 cm, 12 cm deep on the wall
    const sw = 0.7, sh = 0.24, sd = 0.12;
    lay(tw, (th - sh) / 2, sd, u, y + sh / 2 + (th - sh) / 4, sd / 2, c[0]);
    lay(tw, (th - sh) / 2, sd, u, y - sh / 2 - (th - sh) / 4, sd / 2, c[0]);
    for (const s of [-1, 1]) lay((tw - sw) / 2, sh, sd, u + s * (sw / 2 + (tw - sw) / 4), y, sd / 2, c[0]);
    // the steel embrasure plate at the throat's back, its slit dark behind its lips
    lay(sw, sh, 0.03, u, y, 0.015, steel, 0.03);
    lay(sw * 0.72, 0.07, 0.02, u, y, 0.04, dark, 0.02);
  };
  for (const x of [-1.5, 1.5]) embrasure('z', 1, d / 2, x, 1.65);
  embrasure('x', 1, w / 2, 0.6, 1.65);
  // (dome-detail-275) each embrasure's visor: a cast hood on its frame's head, oversailing it against the rain and the
  // plunging fire (drawn, no collision part)
  const visor = (axis: 'x' | 'z', at: number, u: number, y: number): void => {
    const g = axis === 'z' ? mbox(1.75, 0.12, 0.44, 0.03).translate(u, y + 0.49, at + 0.22) : mbox(0.44, 0.12, 1.75, 0.03).translate(at + 0.22, y + 0.49, u);
    dress(colored(out, g, c[1], r, 0.04));
  };
  for (const x of [-1.5, 1.5]) visor('z', d / 2, x, 1.65);
  visor('x', w / 2, 0.6, 1.65);
  // the entrance at the back: the armoured door set back in its reveal (the frame's jambs and lintel 28 cm proud), its
  // hinges and bar, the step; the blast wall before it on its footing
  const dz = -d / 2, dw = 0.95, dh = 1.9, fd = 0.28, dx = -1.2, sole = 0.37;
  for (const s of [-1, 1]) colored(out, mbox(0.32, dh + 0.3, fd, 0.03).translate(dx + s * (dw / 2 + 0.16), sole + (dh + 0.3) / 2 - 0.0, dz - fd / 2), c[1], r, 0.04);
  colored(out, mbox(dw + 0.64, 0.34, fd + 0.04, 0.03).translate(dx, sole + dh + 0.17, dz - (fd + 0.04) / 2), c[1], r, 0.04);
  colored(out, mbox(dw, dh, 0.06, 0.01).translate(dx, sole + dh / 2, dz - 0.03), steel, r, 0.04);
  for (const yy of [0.25, 1.65]) colored(out, box(0.06, 0.14, 0.08).translate(dx - dw / 2 + 0.06, sole + yy, dz - 0.09), dark, r, 0.02);
  colored(out, box(dw * 0.7, 0.06, 0.05).translate(dx, sole + 1.0, dz - 0.085), dark, r, 0.02);
  colored(out, mbox(dw + 0.64, sole, 0.5, 0.03).translate(dx, sole / 2, dz - 0.25), c[2], r, 0.04);
  colored(out, mbox(3.2, 2.2, 0.5, 0.04).translate(-1.0, 1.1, dz - 1.05), c[0], r, 0.05);
  colored(out, mbox(0.5, 2.2, 1.1, 0.04).translate(-2.85, 1.1, dz - 0.55), c[0], r, 0.05);
  // on the roof: the air intake's hood on its stack and the periscope's tube with its cap
  colored(out, cylinder(0.16, 0.16, 0.9, 10).translate(1.6, h + 0.6 + 0.45, -1.4), steel, r, 0.03);
  colored(out, mbox(0.5, 0.12, 0.5, 0.02).translate(1.6, h + 0.6 + 0.96, -1.4), steel, r, 0.03);
  colored(out, cylinder(0.08, 0.08, 0.6, 8).translate(-1.4, h + 0.6 + 0.3, 1.2), steel, r, 0.03);
  colored(out, mbox(0.22, 0.14, 0.12, 0.02).translate(-1.4, h + 0.6 + 0.67, 1.24), steel, r, 0.03);
  // (dome-detail-275) the body's board-formed lifts: a cast joint round it at each lift, a shade darker (drawn, no collision
  // part)
  for (const y of [0.93, 1.49, 2.05]) {
    for (const sz of [-1, 1]) dress(colored(out, box(w + 0.02, 0.05, 0.03).translate(0, y, sz * (d / 2 + 0.005)), toneOf(c[0], 0.8), r, 0.03));
    for (const sx of [-1, 1]) dress(colored(out, box(0.03, 0.05, d + 0.02).translate(sx * (w / 2 + 0.005), y, 0), toneOf(c[0], 0.8), r, 0.03));
  }
  // (dome-detail-275) the casemate set into the pass: the scree glacis banked against its front to under the embrasures, the
  // earth banked along both flanks; each a profile drawn out along its face, its crest a little ragged (drawn, no
  // collision part: the bands keep the cast body's)
  const bank = (profile: Array<[number, number]>, length: number): THREE.ExtrudeGeometry => {
    const shape = new THREE.Shape(profile.map(([o, y], i) => new THREE.Vector2(o, i < 2 ? y : Math.max(0.02, y + (v() - 0.5) * 0.08))));
    const g = new THREE.ExtrudeGeometry(shape, { depth: length, bevelEnabled: false });
    return scaleUV(g.translate(0, -0.03, -length / 2), 0.6, 0.6);
  };
  const glacis = bank([[0, 0], [1.55, 0], [1.25, 0.2], [0.85, 0.46], [0.45, 0.72], [0, 0.95]], w + 0.3);
  dress(colored(out, glacis.rotateY(-Math.PI / 2).translate(0, 0, d / 2), 0x8e8a7e, r, 0.1));
  for (const sx of [-1, 1] as const) {
    const flank = bank([[0, 0], [0.72, 0], [0.55, 0.22], [0.32, 0.55], [0, 0.85]], d - 0.2);
    if (sx < 0) flank.rotateY(Math.PI);
    dress(colored(out, flank.translate(sx * w / 2, 0, 0), 0x86826e, r, 0.1));
  }
  return mergeConnectedStructure('alpinerefuge', out);
}

/**
 * The mazot on its staddle stones (the Savoyard kit's hunting blind, map revival lane 2, round 4; gauntlet wave 188:
 * the base blind read as "a tall plank box on four long timber stilts ... a hunting hide or water tower" where the
 * hamlet's granary should stand): a squat box of larch logs, their ends crossing at the corners, raised on four stone
 * mushrooms (a post and a round cap slab against the rats), a plank door with iron straps, a stone step, a lauze roof
 * with deep verges under the snow. The family's footprint and class as the blind's; 3.6 m to the ridge.
 */
function makeSavoyardMazot(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], wd = REGIONAL_PAL.larch;
  const w = 2.9, d = 2.6, lift = 0.6, course = 0.25, courses = 8, top = lift + course * courses;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    colored(out, mbox(0.26, lift - 0.1, 0.26).translate(sx * 1.1, (lift - 0.1) / 2, sz * 0.95), 0x7b7d7e, rng, 0.06);
    colored(out, cylinder(0.36, 0.36, 0.1, 10).translate(sx * 1.1, lift - 0.05, sz * 0.95), 0x8a8c8c, rng, 0.05);
  }
  // the logs, course on course, the ends crossing at the corners (a course long in x, the next in z)
  for (let k = 0; k < courses; k++) {
    const y = lift + course * (k + 0.5);
    colored(out, (k % 2 ? box(w, course * 0.96, d + 0.4) : box(w + 0.4, course * 0.96, d)).translate(0, y, 0), wd[k % 3 === 2 ? 2 : k % 2], rng, 0.1);
  }
  // the door with its strap hinges, the step before it
  colored(out, mbox(0.8, 1.4, 0.06).translate(0, lift + 0.75, d / 2 + 0.03), 0x3a2f25, rng, 0.04);
  for (const t of [0.35, 1.1]) colored(out, mbox(0.55, 0.05, 0.02).translate(-0.1, lift + t, d / 2 + 0.07), 0x2b2c2d, rng, 0.02);
  colored(out, mbox(0.9, lift - 0.15, 0.5).translate(0, (lift - 0.15) / 2, d / 2 + 0.25), 0x7b7d7e, rng, 0.06);
  // the lauzes in a thick slab roof, the snow lying on them, the slabs' dark edge showing at the eaves
  colored(out, gable(3.8, 0.95, 3.5).translate(0, top, 0), 0x5c5f63, rng, 0.05);
  colored(out, gable(3.7, 0.9, 3.4).translate(0, top + 0.12, 0), 0xe6eaee, rng, 0.02);
  return mergeConnectedStructure('huntingblind', out);
}

/**
 * The Angami house (Kohima, Naga Hills): low plank walls under a deep thatch swept nearly to the ground, the front
 * gable crowned with the crossed house-horn boards (kika) of a feast-giver's house, a plank porch wall with its door.
 */
function makeAngamiHouse(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], th = REGIONAL_PAL.thatch, wd = REGIONAL_PAL.nagaWood;
  const w = 5.6, d = 11.2, wallH = 1.8;
  colored(out, mbox(w, wallH, d).translate(0, wallH / 2, 0), wd[0], rng, 0.08);
  // the thatch: a thick prism from 1.1 m to the ridge, its eaves low over the walls
  colored(out, gable(7.2, 4.4, 12.4).translate(0, 1.1, 0), th[0], rng, 0.1);
  colored(out, mbox(0.32, 0.26, 12.6).translate(0, 5.42, 0), th[2], rng, 0.06);
  // the front: a plank wall under the gable with its door, and the crossed horns at the apex
  colored(out, mbox(w - 0.4, 1.7, 0.12).translate(0, 0.85, d / 2 + 0.06), wd[1], rng, 0.08);
  colored(out, mbox(0.9, 1.5, 0.06).translate(0.7, 0.75, d / 2 + 0.14), 0x221a12, rng, 0.04);
  for (const side of [-1, 1]) {
    const horn = mbox(0.16, 2.3, 0.1); horn.rotateZ(side * 0.62);
    colored(out, horn.translate(side * 0.42, 5.55, 6.22), wd[2], rng, 0.05);
  }
  return mergeConnectedStructure('longhouse', out);
}

/**
 * The fishermen's cabin on the shore (rorbu; the nordland kit, map revival lane 2, 2026-10-05): a falu-red board cabin
 * on granite piers, white corner boards and window casings, a dark slate roof, the landing before its door with the
 * steps down to the stones.
 */
function makeNordlandRorbu(rng: Rng): THREE.BufferGeometry {
  const p = REGIONAL_PAL.rorbu, w = 4.4, d = 6.2, raised = 0.6, wallH = 2.4;
  const out = gableLight({ w, d, wallH, roofH: 1.5, pal: p, raised, windows: 2 }, rng);
  for (const x of [-w / 2 + 0.05, w / 2 - 0.05]) for (const z of [-d / 2 + 0.05, d / 2 - 0.05]) {
    colored(out, box(0.16, wallH, 0.16).translate(x, raised + wallH / 2, z), p[1], rng, 0.03);
  }
  for (const x of [-w / 2 + 0.3, w / 2 - 0.3]) for (const z of [-d / 2 + 0.3, 0, d / 2 - 0.3]) {
    colored(out, box(0.5, raised + 0.05, 0.5).translate(x, (raised + 0.05) / 2, z), 0x77736b, rng, 0.08);
  }
  // the landing against the door's wall and two stone steps down from it, each standing on the ground
  colored(out, slab(1.9, 0.1, 0.8).translate(0, raised - 0.05, d / 2 + 0.4), 0x6e5d4b, rng);
  colored(out, box(1.6, raised - 0.1, 0.3).translate(0, (raised - 0.1) / 2, d / 2 + 0.95), 0x77736b, rng, 0.06);
  colored(out, box(1.6, (raised - 0.1) / 2, 0.3).translate(0, (raised - 0.1) / 4, d / 2 + 1.25), 0x77736b, rng, 0.06);
  return mergeConnectedStructure('fishershack', out);
}

/** A Naga granary on posts: a plank and bamboo store raised on timber legs under a steep thatch, a notched-log ladder. */
function makeNagaGranary(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], th = REGIONAL_PAL.thatch, wd = REGIONAL_PAL.nagaWood, bam = REGIONAL_PAL.bamboo;
  const lift = 1.4, w = 4.2, d = 5.8, wallH = 1.9;
  for (const x of [-w / 2 + 0.15, w / 2 - 0.15]) for (const z of [-d / 2 + 0.15, 0, d / 2 - 0.15]) {
    colored(out, mbox(0.18, lift + 0.08, 0.18).translate(x, (lift + 0.08) / 2, z), wd[2], rng);
  }
  colored(out, mslab(w + 0.4, 0.12, d + 0.4).translate(0, lift + 0.06, 0), wd[1], rng);
  colored(out, mbox(w, wallH, d).translate(0, lift + 0.12 + wallH / 2, 0), bam[0], rng, 0.1);
  colored(out, gable(5.8, 2.9, 7.2).translate(0, lift + 0.12 + wallH - 0.5, 0), th[0], rng, 0.1);
  const log = mbox(0.3, 2.1, 0.3); log.rotateX(-0.5);
  colored(out, log.translate(0.8, 1.0, d / 2 + 0.55), wd[1], rng);
  return mergeConnectedStructure('stilthouse', out);
}

/**
 * The Mekong long house (Ca Mau): weathered plank walls on a low deck over posts, a nipa-palm thatch, a front porch on
 * posts and a plank step down to the mud.
 */
function makeMekongLongHouse(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], th = REGIONAL_PAL.nipa, wd = REGIONAL_PAL.mekongPlank;
  const lift = 0.9, w = 5.6, d = 10.0, wallH = 2.4, roofH = 2.2;
  for (const x of [-w / 2 + 0.2, 0, w / 2 - 0.2]) for (const z of [-d / 2 + 0.2, -d / 6, d / 6, d / 2 - 0.2]) {
    colored(out, mbox(0.16, lift + 0.06, 0.16).translate(x, (lift + 0.06) / 2, z), wd[2], rng);
  }
  colored(out, mslab(w + 0.3, 0.12, d + 1.6).translate(0, lift + 0.06, 0.65), wd[1], rng);
  const y0 = lift + 0.12;
  colored(out, mbox(w, wallH, d).translate(0, y0 + wallH / 2, 0), wd[0], rng, 0.1);
  for (const z of [d / 2 - 0.06, -d / 2 + 0.06]) colored(out, gable(w, roofH, 0.12).translate(0, y0 + wallH, z), wd[0], rng);
  colored(out, gable(w + 1.2, roofH + 0.35, d + 2.0).translate(0, y0 + wallH - 0.25, 0.6), th[0], rng, 0.1);
  for (const x of [-w / 2 + 0.25, w / 2 - 0.25]) colored(out, mbox(0.14, wallH, 0.14).translate(x, y0 + wallH / 2, d / 2 + 1.25), wd[2], rng);
  colored(out, mbox(0.9, 1.9, 0.06).translate(0.6, y0 + 0.95, d / 2 + 0.03), 0x2a2018, rng, 0.04);
  colored(out, markWorldAperture(box(0.06, 0.7, 0.9), [1, 0, 0]).translate(w / 2 + 0.03, y0 + 1.35, -1.5), 0x52656a, rng, 0.04);
  colored(out, mbox(1.0, 0.1, 0.5).translate(0.6, 0.45, d / 2 + 1.75), wd[1], rng);
  colored(out, mbox(0.14, 0.45, 0.14).translate(0.6, 0.225, d / 2 + 1.75), wd[2], rng);
  return mergeConnectedStructure('longhouse', out);
}

/**
 * The Andalusian kit's light family (map revival lane 2, round 2; gauntlet wave 108b: "leftover grey modern warehouses"):
 * the guard post is a town entrance's toll booth (caseta de consumos) — limewash over a grey dado, a hipped roof of canal
 * tiles, its door and a grilled window — and the field hut a farm's tool house (caseta de aperos) under a tile gable.
 * Each stands inside its type's footprint and height (the destructible's collision is the type's, not the mesh's).
 */
function makeAndalusianCaseta(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = REGIONAL_PAL.cal;
  const w = 3.5, d = 3.4, wallH = 2.85;
  colored(out, mbox(w, wallH, d).translate(0, wallH / 2, 0), p[0], rng, 0.03);
  colored(out, mbox(w + 0.05, 0.6, d + 0.05).translate(0, 0.3, 0), p[2], rng, 0.05);
  // the hipped roof: two tile slopes along x and the hips closed by the end slopes, over a whitewashed eave course
  colored(out, mbox(w + 0.16, 0.14, d + 0.16).translate(0, wallH + 0.04, 0), p[0], rng, 0.03);
  const roof = new THREE.ConeGeometry(Math.hypot(w + 0.5, d + 0.5) / 2, 1.05, 4, 1);
  roof.rotateY(Math.PI / 4);
  roof.scale(1, 1, (d + 0.5) / (w + 0.5));
  colored(out, roof.translate(0, wallH + 0.11 + 0.525, 0), p[1], rng, 0.06);
  // the door (front), the grilled window (side), the toll board over the door
  colored(out, mbox(0.92, 2.0, 0.06).translate(0.6, 1.0, d / 2 + 0.02), 0x355a3c, rng, 0.05);
  colored(out, markWorldAperture(box(0.06, 0.8, 0.72), [1, 0, 0]).translate(w / 2 + 0.02, 1.65, 0), 0x2b3236, rng, 0.04);
  for (let k = 0; k < 4; k++) colored(out, mbox(0.04, 0.88, 0.035).translate(w / 2 + 0.07, 1.65, -0.27 + k * 0.18), 0x1d1e20, rng, 0.02);
  colored(out, mbox(1.25, 0.32, 0.04).translate(0.6, 2.38, d / 2 + 0.03), 0xc8a050, rng, 0.04);
  colored(out, mbox(1.0, 0.1, 0.3).translate(-0.9, 0.42, d / 2 + 0.17), p[2], rng, 0.05);
  return mergeConnectedStructure('guardpost', out);
}

function makeAndalusianAperos(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = REGIONAL_PAL.cal;
  const w = 4.0, d = 6.2, wallH = 2.55;
  colored(out, mbox(w, wallH, d).translate(0, wallH / 2, 0), p[0], rng, 0.04);
  colored(out, mbox(w + 0.05, 0.5, d + 0.05).translate(0, 0.25, 0), p[2], rng, 0.05);
  colored(out, gable(w + 0.5, 1.3, d + 0.4).translate(0, wallH - 0.03, 0), p[1], rng, 0.06);
  colored(out, mbox(1.1, 1.9, 0.06).translate(0, 0.95, d / 2 + 0.02), 0x5a3e2a, rng, 0.05);
  colored(out, markWorldAperture(box(0.06, 0.55, 0.55), [1, 0, 0]).translate(w / 2 + 0.02, 1.7, -1.2), 0x2b3236, rng, 0.04);
  return mergeConnectedStructure('fieldhut', out);
}

/**
 * A Ca Mau house on stilts by its canal (the facades lane, 2026-10-08; gauntlet wave 260 on Mangrove Reach: "Western
 * clapboard bungalows with brown shingle gable roofs", the generic wetland stilt house): a plank room raised on posts over
 * the bank, under a low roof of corrugated iron gone grey and rusty; a veranda on the canal side under the roof's run, its
 * ladder down the side to the bund, and the glazed water jars by its foot. Inside the stilt house family's box (the
 * destructible's collision is the family's).
 */
function makeMekongStiltHouse(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], wd = REGIONAL_PAL.mekongPlank, iron = REGIONAL_PAL.lyellIron;
  const lift = 1.7, w = 5.4, d = 6.6, wallH = 2.45, roofH = 1.05, cz = -1.1, vz = 1.6;
  // the posts under the room and the veranda, the deck over them
  for (const x of [-w / 2 + 0.2, 0, w / 2 - 0.2]) {
    for (const z of [cz - d / 2 + 0.2, cz - d / 6, cz + d / 6, cz + d / 2 - 0.2, cz + d / 2 + vz - 0.1]) {
      colored(out, mbox(0.16, lift + 0.06, 0.16).translate(x, (lift + 0.06) / 2, z), wd[2], rng);
    }
  }
  colored(out, mslab(w + 0.3, 0.12, d + vz).translate(0, lift + 0.06, cz + vz / 2), wd[1], rng);
  const y0 = lift + 0.12;
  // the plank room, its gable ends, the iron roof low over it and its run over the veranda
  colored(out, mbox(w, wallH, d).translate(0, y0 + wallH / 2, cz), wd[0], rng, 0.1);
  for (const z of [cz + d / 2 - 0.06, cz - d / 2 + 0.06]) colored(out, gable(w, roofH, 0.12).translate(0, y0 + wallH, z), wd[0], rng);
  colored(out, gable(w + 1.25, roofH + 0.22, d + vz + 0.7).translate(0, y0 + wallH - 0.14, cz + vz / 2 + 0.1), iron[0], rng, 0.16);
  for (const x of [-w / 2 + 0.25, w / 2 - 0.25]) colored(out, mbox(0.14, wallH, 0.14).translate(x, y0 + wallH / 2, cz + d / 2 + vz - 0.1), wd[2], rng);
  colored(out, mbox(w + 0.2, 0.08, 0.08).translate(0, y0 + 0.9, cz + d / 2 + vz - 0.1), wd[1], rng); // the veranda's rail
  // the door and the shuttered windows on the veranda, a window on the side
  colored(out, mbox(0.9, 1.9, 0.06).translate(-0.9, y0 + 0.95, cz + d / 2 + 0.03), 0x2a2018, rng, 0.04);
  colored(out, markWorldAperture(box(1.0, 0.8, 0.06), [0, 0, 1]).translate(1.2, y0 + 1.35, cz + d / 2 + 0.03), 0x52656a, rng, 0.04);
  colored(out, markWorldAperture(box(0.06, 0.8, 1.0), [1, 0, 0]).translate(w / 2 + 0.03, y0 + 1.35, cz - 1.0), 0x52656a, rng, 0.04);
  // the ladder down the veranda's side to the bund: a stringer from the ground to the deck's edge, rungs across it
  const lx = w / 2 + 0.35, lz = cz + d / 2 + vz * 0.5;
  const stringer = mbox(0.1, lift + 0.5, 0.1);
  stringer.rotateZ(-0.28);
  colored(out, stringer.translate(lx, (lift + 0.5) / 2 - 0.02, lz - 0.32), wd[2], rng); // (its foot on the bund, not in it)
  colored(out, stringer.clone().translate(0, 0, 0.64), wd[2], rng);
  for (let i = 0; i < 5; i++) colored(out, mbox(0.1, 0.07, 0.74).translate(lx + 0.38 - i * 0.1, 0.3 + i * 0.33, lz), wd[1], rng);
  // the glazed water jars by the ladder's foot
  for (const [x, z, k] of [[w / 2 - 0.5, lz + 1.05, 1], [w / 2 - 1.15, lz + 1.1, 0.82]] as const) {
    colored(out, cylinder(0.3 * k, 0.22 * k, 0.72 * k, 10).translate(x, 0.36 * k, z), 0x6e4128, rng, 0.06);
  }
  return mergeConnectedStructure('stilthouse', out);
}

/** A shrimp-pond guard hut on tall stilts: a small plank room on posts under nipa, its ladder down to the bund. */
function makeMekongPondHut(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], th = REGIONAL_PAL.nipa, wd = REGIONAL_PAL.mekongPlank;
  const lift = 1.4, w = 3.6, d = 4.6, wallH = 1.8, roofH = 1.0;
  for (const x of [-w / 2 + 0.15, w / 2 - 0.15]) for (const z of [-d / 2 + 0.15, d / 2 - 0.15]) {
    colored(out, mbox(0.16, lift + 0.06, 0.16).translate(x, (lift + 0.06) / 2, z), wd[2], rng);
  }
  colored(out, mslab(w + 0.5, 0.12, d + 0.5).translate(0, lift + 0.06, 0), wd[1], rng);
  const y0 = lift + 0.12;
  colored(out, mbox(w, wallH, d).translate(0, y0 + wallH / 2, 0), wd[0], rng, 0.1);
  colored(out, gable(w + 0.9, roofH + 0.3, d + 0.9).translate(0, y0 + wallH - 0.15, 0), th[0], rng, 0.1);
  colored(out, mbox(0.06, 1.6, 0.8).translate(w / 2 + 0.03, y0 + 0.8, 0.8), 0x2a2018, rng, 0.04);
  const foot = w / 2 + 1.2, head = w / 2 + 0.25, run = foot - head;
  for (const dz of [0.4, 1.2]) {
    const rail = mbox(0.07, Math.hypot(run, lift), 0.07); rail.rotateZ(Math.atan2(run, lift));
    colored(out, rail.translate((foot + head) / 2, lift / 2, dz), wd[2], rng);
  }
  for (let i = 0; i < 5; i++) { const y = 0.3 + i * 0.32; colored(out, mbox(0.07, 0.07, 0.9).translate(foot - run * (y / lift), y, 0.8), wd[1], rng); }
  return mergeConnectedStructure('fishershack', out);
}

/**
 * The shepherds' hut on the Podhale's high meadows (bacówka; the goral kit, map revival lane 2, 2026-10-05): one room
 * of spruce logs laid with their ends crossing out at the corners, under a steep shingle roof with no chimney (the smoke
 * leaves under the ridge), the low plank door in the gable end, its threshold stone and the bench beside it.
 */
function makeGoralBacowka(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = REGIONAL_PAL.goralLog;
  const w = 3.8, d = 4.6, course = 0.25, n = 8, wallH = course * n, roofH = 2.15;
  // the log courses: the side logs run past the corners on even courses, the end logs on odd ones
  for (let k = 0; k < n; k++) {
    const y = k * course + course / 2, h = course * 0.94, tone = k % 2 ? p[0] : p[1], sides = k % 2 === 0;
    for (const s of [-1, 1]) {
      colored(out, box(0.24, h, sides ? d + 0.44 : d - 0.48).translate(s * (w / 2 - 0.12), y, 0), tone, rng, 0.06);
      colored(out, box(sides ? w - 0.48 : w + 0.44, h, 0.24).translate(0, y, s * (d / 2 - 0.12)), tone, rng, 0.06);
    }
  }
  // the steep shingle roof, its eaves and verges out over the walls
  colored(out, gable(w + 0.9, roofH, d + 0.7).translate(0, wallH - 0.05, 0), p[2], rng, 0.08);
  colored(out, box(0.78, 1.42, 0.06).translate(0.55, 0.71, d / 2 + 0.02), 0x2a2018, rng, 0.04);
  colored(out, box(1.1, 0.16, 0.5).translate(0.55, 0.08, d / 2 + 0.3), 0x77736b, rng, 0.08);
  colored(out, box(1.3, 0.08, 0.34).translate(-0.95, 0.45, d / 2 + 0.22), p[0], rng, 0.06);
  for (const x of [-1.5, -0.4]) colored(out, box(0.1, 0.41, 0.3).translate(x, 0.205, d / 2 + 0.22), p[0], rng, 0.06);
  return mergeConnectedStructure('saunahut', out);
}

/**
 * The Podhale's log house for the alpine refuge (map revival lane 2, round 2; gauntlet wave 110b: "American round-log
 * cabins mixed into the village"): square-hewn spruce courses notched at the corners, the side logs and the end logs
 * running past them in turn, a steep shingle gable over a deep verge, the door and its threshold, a small window.
 * Inside the refuge type's footprint and height.
 */
function makeGoralChata(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = REGIONAL_PAL.goralLog;
  // the courses stand on a granite footing course; the build keeps inside the family's height band (0 to 5.8 m)
  const w = 5.6, d = 7.2, course = 0.26, n = 10, foot = 0.22, wallH = foot + course * n, roofH = 2.95;
  colored(out, box(w + 0.1, foot, d + 0.1).translate(0, foot / 2, 0), 0x77736b, rng, 0.06);
  for (let k = 0; k < n; k++) {
    const y = foot + k * course + course / 2, h = course * 0.94, tone = k % 2 ? p[0] : p[1], sides = k % 2 === 0;
    for (const s of [-1, 1]) {
      colored(out, box(0.26, h, sides ? d + 0.5 : d - 0.52).translate(s * (w / 2 - 0.13), y, 0), tone, rng, 0.06);
      colored(out, box(sides ? w - 0.52 : w + 0.5, h, 0.26).translate(0, y, s * (d / 2 - 0.13)), tone, rng, 0.06);
    }
  }
  colored(out, gable(w + 1.0, roofH, d + 0.8).translate(0, wallH - 0.05, 0), p[2], rng, 0.08);
  colored(out, box(0.9, 1.75, 0.06).translate(-1.0, foot + 0.88, d / 2 + 0.02), 0x2a2018, rng, 0.04);
  colored(out, box(1.2, foot, 0.6).translate(-1.0, foot / 2, d / 2 + 0.33), 0x77736b, rng, 0.08);
  colored(out, markWorldAperture(box(0.7, 0.62, 0.06), [0, 0, 1]).translate(1.3, foot + 1.45, d / 2 + 0.02), 0x2b3236, rng, 0.04);
  return mergeConnectedStructure('alpinerefuge', out);
}

/**
 * The Mount Lyell works' open shed (the motor pool's family; the gauntlet's wave 117 read the steel shelter as "a dark-grey
 * box-section gantry crane"): timber posts under a rusting corrugated-iron skillion, its back and one end walled in
 * iron, an ore wagon and drums under it. Inside the family's footprint and height (4.91 x 6.18 x 4.2).
 */
function makeLyellShed(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = REGIONAL_PAL.lyellIron, w = 9.0, d = 11.5;
  const roofAngle = 0.11, roofCenterY = 3.5, roofBottomOffset = 0.09;
  for (const x of [-w / 2, 0, w / 2]) for (const z of [-d / 2, 0, d / 2]) {
    const postH = roofCenterY + Math.tan(roofAngle) * x - roofBottomOffset;
    colored(out, mbox(0.2, postH, 0.2).translate(x, postH / 2, z), PAL.timber[0], rng);
  }
  colored(out, pitchRoofPlane(mroof(w + 0.8, 0.12, d + 0.8), 'x', -1, roofAngle, 'skillion').translate(0, roofCenterY, 0), p[1], rng, 0.14);
  const lowH = roofCenterY - Math.tan(roofAngle) * w / 2 - roofBottomOffset - 0.02;
  colored(out, mbox(w, lowH, 0.08).translate(0, lowH / 2, -d / 2 - 0.04), p[0], rng, 0.12);
  colored(out, mbox(0.08, lowH, d).translate(-w / 2 - 0.04, lowH / 2, 0), p[0], rng, 0.12);
  // an ore wagon on its four wheels, drums by the open end
  colored(out, mbox(1.8, 1.0, 3.0).translate(1.2, 0.85, 0.5), 0x5e4434, rng, 0.1);
  for (const x of [0.5, 1.9]) for (const z of [-0.6, 1.6]) colored(out, cylinder(0.3, 0.3, 0.12, 10).rotateZ(Math.PI / 2).translate(x, 0.3, z), 0x2e2a28, rng);
  for (const z of [-3.6, -2.9, 3.4]) colored(out, cylinder(0.3, 0.3, 0.88, 10).translate(-3.2, 0.44, z), 0x6a3a2a, rng, 0.12);
  return mergeConnectedStructure('motorpool', out);
}

/**
 * The Mount Lyell works' workshop (the service garage's family; wave 117: "an oversized grey stone-block texture" where
 * Queenstown would have corrugated iron): a gabled shed of weathered galvanised iron under a rusted roof, its big plank
 * door and a row of small windows, a brick forge chimney at one corner. Inside the family's footprint and height
 * (5.23 x 6.3 x 6.2).
 */
function makeLyellWorkshop(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = REGIONAL_PAL.lyellIron, w = 9.6, d = 11.4, wallH = 4.1, roofH = 1.55;
  colored(out, mbox(w, wallH, d).translate(0, wallH / 2, 0), p[0], rng, 0.12);
  colored(out, gable(w + 0.5, roofH, d + 0.5).translate(0, wallH - 0.05, 0), p[1], rng, 0.14);
  colored(out, mbox(3.4, 3.4, 0.06).translate(-1.2, 1.7, d / 2 + 0.03), 0x5a4a3a, rng, 0.08);
  for (const x of [1.6, 3.4]) colored(out, mbox(0.9, 0.7, 0.06).translate(x, 2.9, d / 2 + 0.03), p[2], rng, 0.04);
  for (const z of [-3.6, -1.2, 1.2, 3.6]) colored(out, mbox(0.06, 0.7, 1.0).translate(w / 2 + 0.03, 2.9, z), p[2], rng, 0.04);
  colored(out, mbox(0.7, 6.0, 0.7).translate(-w / 2 + 0.6, 3.0, -d / 2 + 0.6), 0x7a3e30, rng, 0.08);
  return mergeConnectedStructure('servicegarage', out);
}

/**
 * The Siwan guard post (the checkpoint hut's family; the gauntlet's wave 125 on Sunscar Oasis: "blue corrugated sheds"
 * at the caravan toll): a kershef hut with battered walls and a parapet over palm-beam ends, a palm-rib shade on two
 * palm posts before its plank door, two small dark windows, a water jar by the door. Inside the family's footprint and
 * height (2.40 x 3.7 x 3.3).
 */
function makeSiwaGuardHut(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = REGIONAL_PAL.kershef, w = 4.2, d = 5.4, h = 2.65;
  colored(out, mbox(w, h, d).translate(0, h / 2, 0), p[0], rng, 0.08);
  // the battered foot and the parapet with rounded corners standing over the roof
  colored(out, mbox(w + 0.24, 0.6, d + 0.24).translate(0, 0.3, 0), p[0], rng, 0.06);
  for (const side of [-1, 1]) {
    colored(out, mbox(0.24, 0.42, d).translate(side * (w / 2 - 0.12), h + 0.21, 0), p[1], rng, 0.06);
    colored(out, mbox(w - 0.48, 0.42, 0.24).translate(0, h + 0.21, side * (d / 2 - 0.12)), p[1], rng, 0.06);
  }
  // palm-beam ends under the parapet along the long sides
  for (const side of [-1, 1]) for (const z of [-1.8, -0.6, 0.6, 1.8]) colored(out, mbox(0.2, 0.1, 0.1).translate(side * (w / 2 + 0.08), h - 0.2, z), p[2], rng, 0.1);
  // the door and the windows: dark openings in the walls
  colored(out, mbox(0.95, 1.9, 0.06).translate(0, 0.95, d / 2 + 0.02), 0x3b2f24, rng, 0.04);
  for (const x of [-1.35, 1.35]) colored(out, mbox(0.42, 0.5, 0.06).translate(x, 1.75, d / 2 + 0.02), 0x2a241e, rng, 0.04);
  for (const side of [-1, 1]) colored(out, mbox(0.06, 0.5, 0.42).translate(side * (w / 2 + 0.02), 1.75, -0.8), 0x2a241e, rng, 0.04);
  // the palm-rib shade before the door: two palm posts, a beam and the mat
  for (const x of [-1.25, 1.25]) colored(out, mbox(0.16, 2.3, 0.16).translate(x, 1.15, d / 2 + 1.0), p[2], rng, 0.08);
  colored(out, mbox(2.8, 0.14, 0.16).translate(0, 2.33, d / 2 + 1.0), p[2], rng, 0.08);
  colored(out, mslab(2.9, 0.06, 1.15).translate(0, 2.42, d / 2 + 0.55), 0xa8956f, rng, 0.12);
  // a water jar by the door
  colored(out, mbox(0.36, 0.62, 0.36).translate(0.85, 0.31, d / 2 + 0.3), 0xa8673e, rng, 0.08);
  return mergeConnectedStructure('checkpointhut', out);
}

/** structureKit's members and paint for a hut built by hutKit into `out` on `rng`. */
function hutTools(out: THREE.BufferGeometry[], rng: Rng): HutTools {
  // (every part named as it is put: its piece of the wreck, kept by the merge's anatomy)
  let named: { role: FractureRole; group: string | null; material: FractureMaterial } = { role: 'fitting', group: null, material: 'timber' };
  return {
    mbox: (w, h, d, chamfer) => mbox(w, h, d, chamfer ?? 0.02),
    msym: (w, h, d, chamfer) => mbox(w, h, d, chamfer ?? 0.015, 0.45, true),
    mbeam: (a, b, w, d) => mbeam(a, b, w, d),
    box: (w, h, d) => box(w, h, d),
    cylinder: (rt, rb, h, segments) => cylinder(rt, rb, h, segments),
    pitch: (geo, axis, outward, angle, kind) => pitchRoofPlane(geo, axis, outward, angle, kind),
    aperture: (geo, normal) => markWorldAperture(geo, normal),
    beacon: (geo) => markWorldBeacon(geo),
    put: (geo, color, jitter = 0.04) => piece(colored(out, geo, color, rng, jitter), { role: named.role, material: named.material }, named.group),
    tag: (role, group, material) => { named = { role, group, material }; },
    rng,
  };
}

/** (props #12) A station's kind as `world` builds it (spaceKit.ts): member by member, on its own stream, its pieces
 *  named for the wreck (the receipt builds Mars's). */
export function spaceCraft(kind: string, world: SpaceWorld): THREE.BufferGeometry {
  return withCraftCapture({ bucket: 'structureMetal', material: 'metal' }, () => spaceCraftBuild(kind, world));
}
function spaceCraftBuild(kind: string, world: SpaceWorld): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  buildSpaceKind(hutTools(out, kindStream(`${kind}@${world}`)), kind, world);
  return mergeConnectedStructure(kind, out);
}

/** (props #12) The kits whose stations wait for their architecture to land: the integrator empties this when it does,
 *  and the map draws its own forms through its kit. (item/maps-olympus-227, 2026-10-17: the Olympus kit landed from
 *  item/looks-mars; Mars's stations are its kit's variants, REGIONAL_DESTRUCTIBLE_TYPES.olympus.) */
const SPACE_KITS_PENDING: ReadonlySet<string> = new Set<string>();

/** A kit's hut (hutKit.ts): built member by member on its own stream. */
function regionalHut(kit: string, kind: string): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [];
  buildRegionalHut(hutTools(out, kindStream(`${kind}@${kit}`)), kit, kind);
  return mergeConnectedStructure(kind, out);
}

/** A straight member from a to b (the steppe crafts' struts and poles), `w` x `h` in section, its long axis a to b. */
function steppeStrut(a: readonly [number, number, number], b: readonly [number, number, number], w: number, h: number): THREE.BufferGeometry {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
  const geo = box(w, h, len);
  const dir = new THREE.Vector3(dx, dy, dz).normalize();
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir));
  return geo.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}

/** steppeStrut's member as a chamfered one (mbox): a pole, a board or an awning's sheet laid from a to b. */
function steppeMember(a: readonly [number, number, number], b: readonly [number, number, number], w: number, h: number): THREE.BufferGeometry {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
  const geo = mbox(w, h, len);
  const dir = new THREE.Vector3(dx, dy, dz).normalize();
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir));
  return geo.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
}

/** An opening in a craft's wall face: centred `u` along the face, from `y0` up `h`, `w` wide. */
interface CraftHole { u: number; y0: number; w: number; h: number }

/** The rectangles of a face (u0..u1, y0..y1) left round its openings: [u0, u1, y0, y1] each. */
function craftAround(u0: number, u1: number, y0: number, y1: number, holes: readonly CraftHole[]): Array<[number, number, number, number]> {
  const out: Array<[number, number, number, number]> = [];
  const hs = holes.filter((h) => h.u + h.w / 2 > u0 && h.u - h.w / 2 < u1 && h.y0 < y1 && h.y0 + h.h > y0).sort((a, b) => a.u - b.u);
  let cu = u0;
  for (const h of hs) {
    const a = Math.max(u0, h.u - h.w / 2), b = Math.min(u1, h.u + h.w / 2);
    if (a > cu + 0.01) out.push([cu, a, y0, y1]);
    if (h.y0 > y0 + 0.01) out.push([a, b, y0, h.y0]);
    if (h.y0 + h.h < y1 - 0.01) out.push([a, b, h.y0 + h.h, y1]);
    cu = Math.max(cu, b);
  }
  if (u1 > cu + 0.01) out.push([cu, u1, y0, y1]);
  return out;
}

/**
 * (the r2 sweep, 2026-10-16: the vagonchik read 93 % plain boxes, its door and windows dark plates on a box body) A
 * craft's board-and-batten wall face: the sheathing `t` thick inside the face's plane, as chamfered boards round its
 * openings — cut through, so a pane or a leaf has the room behind it, never a wall — and the battens over the joints on
 * a `step` grid running on across the pieces. `axis` is the face's normal axis, `side` its sign, `at` its plane.
 */
function boardFace(out: THREE.BufferGeometry[], axis: 'x' | 'z', side: 1 | -1, at: number, u0: number, u1: number,
  y0: number, y1: number, holes: readonly CraftHole[], t: number, tones: readonly number[], batten: number, rng: Rng, step = 0.5): void {
  const lay = (geo: THREE.BufferGeometry, u: number, y: number, n: number) => (axis === 'z'
    ? geo.translate(u, y, side * (at + n)) : geo.translate(side * (at + n), y, u));
  const member = (lu: number, h: number, d: number, chamfer = 0.012) => (axis === 'z' ? mbox(lu, h, d, chamfer) : mbox(d, h, lu, chamfer));
  const strip = (lu: number, h: number, d: number) => (axis === 'z' ? box(lu, h, d) : box(d, h, lu));
  craftAround(u0, u1, y0, y1, holes).forEach(([a, b, lo, hi], i) => {
    colored(out, lay(member(b - a, hi - lo, t), (a + b) / 2, (lo + hi) / 2, -t / 2), tones[i % tones.length], rng, 0.05);
  });
  for (let g = u0 + step; g < u1 - 0.1; g += step) {
    // a batten runs from the foot to the head of the face, broken where an opening cuts it
    const cut = holes.filter((h) => Math.abs(h.u - g) < h.w / 2 + 0.04);
    let lo = y0;
    for (const h of [...cut].sort((p, q) => p.y0 - q.y0)) {
      if (h.y0 - lo > 0.12) colored(out, lay(strip(0.05, h.y0 - lo - 0.02, 0.022), g, (lo + h.y0) / 2, 0.011), batten, rng, 0.04);
      lo = Math.max(lo, h.y0 + h.h);
    }
    if (y1 - lo > 0.12) colored(out, lay(strip(0.05, y1 - lo - 0.02, 0.022), g, (lo + y1) / 2, 0.011), batten, rng, 0.04);
  }
}

/**
 * A craft's window or door dressed in its cut opening (boardFace): the casing standing `proud` off the face round it, the
 * sill under a window, and the sash's glass (a night aperture) or the leaf set `back` inside the opening, the glazing
 * bars or the leaf's ledges on it, nothing behind but the room.
 */
function craftOpening(out: THREE.BufferGeometry[], axis: 'x' | 'z', side: 1 | -1, at: number, o: CraftHole, kind: 'window' | 'door',
  trim: number, fill: number, rng: Rng, back = 0.035, proud = 0.03): void {
  const normal: [number, number, number] = axis === 'z' ? [0, 0, side] : [side, 0, 0];
  const lay = (geo: THREE.BufferGeometry, u: number, y: number, n: number) => (axis === 'z'
    ? geo.translate(u, y, side * (at + n)) : geo.translate(side * (at + n), y, u));
  const along = (lu: number, h: number, d: number, m = false) => (axis === 'z' ? (m ? mbox(lu, h, d, 0.01) : box(lu, h, d)) : (m ? mbox(d, h, lu, 0.01) : box(d, h, lu)));
  const cw = 0.07, yc = o.y0 + o.h / 2, jy0 = o.y0 - (kind === 'window' ? cw : 0);
  // the casing: two jambs and the head (proud of the face, its back on the face's plane)
  for (const s of [-1, 1]) colored(out, lay(along(cw, o.y0 + o.h + cw - jy0, proud, true), o.u + s * (o.w / 2 + cw / 2), (jy0 + o.y0 + o.h + cw) / 2, proud / 2), trim, rng, 0.03);
  colored(out, lay(along(o.w + 2 * cw + 0.04, cw, proud + 0.012, true), o.u, o.y0 + o.h + cw / 2, (proud + 0.012) / 2), trim, rng, 0.03);
  if (kind === 'window') {
    // the sill proud of the casing, the frame's jambs lining the opening's reveal, the pane set back, its mullion
    colored(out, lay(along(o.w + 2 * cw + 0.1, 0.045, proud + 0.05, true), o.u, o.y0 - cw - 0.0225, (proud + 0.05) / 2), trim, rng, 0.03);
    for (const s of [-1, 1]) colored(out, lay(along(0.035, o.h, back + 0.01), o.u + s * (o.w / 2 - 0.0175), yc, -(back + 0.01) / 2), trim, rng, 0.02);
    colored(out, markWorldAperture(lay(along(o.w - 0.07, o.h - 0.07, 0.012), o.u, yc, -back), normal), fill, rng, 0.03);
    colored(out, lay(along(0.03, o.h - 0.07, 0.025), o.u, yc, -back + 0.018), trim, rng, 0.02);
    return;
  }
  // the door: the leaf of boards set back in its opening, its ledges inside it, the handle and the threshold
  colored(out, lay(along(o.w - 0.01, o.h - 0.01, 0.035, true), o.u, yc, -back - 0.0175), fill, rng, 0.05);
  for (const yy of [0.15, 0.5, 0.85]) colored(out, lay(along(o.w - 0.1, 0.09, 0.02), o.u, o.y0 + o.h * yy, -back + 0.01), shadeHex(fill, 0.9), rng, 0.04);
  colored(out, lay(along(0.05, 0.05, 0.08), o.u + o.w * 0.36, o.y0 + o.h * 0.48, -back + 0.04), 0x2e302e, rng, 0.02);
  colored(out, lay(along(o.w + 0.1, 0.04, 0.12, true), o.u, o.y0 + 0.02, -0.04), trim, rng, 0.03);
}

/**
 * The tselinniki's vagonchik (the props census, 2026-10-14: the steppe's field hut, which landed on Tarkhan Steppe in
 * its generic form): the settlers' living wagon of the Virgin Lands brigades — a board body painted green-grey on a
 * steel chassis with two axles, its roof of sheet arched over the body in planks, the door at the front end up its
 * steps, two windows a side in their frames, the stove's pipe through the roof, the drawbar on its jack stand; a plank
 * awning on two poles over a bench along one side, a water barrel on its cradle along the other. Inside the field hut's
 * footprint and height (4.6 x 7.0 x 4.1).
 * (the r2 sweep, 2026-10-16) Built as the wagon is: the floor of boards on its bearers over the chassis, the walls board
 * and batten round their openings (cut through: the door's leaf and the windows' sashes stand in their reveals, the room
 * behind them), the corner posts and the belt rail chamfered, the running gear's beams and the awning as members.
 */
function makeTselinaVagonchik(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = REGIONAL_PAL.vagon, wood = PAL.timber;
  const W = 2.5, L = 6.0, floor = 0.75, wallH = 2.1, top = floor + wallH, t = 0.04, trim = 0xd8d4c8, glass = 0x52656a;
  const tones = [p[0], shadeHex(p[0], 0.95), shadeHex(p[0], 1.04)], batten = shadeHex(p[0], 0.88);
  // the running gear: two axles on their wheels (each its tyre and its rim), the chassis beams on them, the drawbar's
  // two arms and its jack stand on a pad
  for (const z of [-1.7, 1.7]) {
    colored(out, box(2.3, 0.1, 0.1).translate(0, 0.42, z), p[2], rng, 0.03);
    for (const x of [-1.05, 1.05]) {
      colored(out, cylinder(0.42, 0.42, 0.2, 10).rotateZ(Math.PI / 2).translate(x, 0.42, z), 0x262624, rng, 0.03);
      colored(out, cylinder(0.24, 0.24, 0.22, 6).rotateZ(Math.PI / 2).translate(x, 0.42, z), 0x4a4c48, rng, 0.03);
    }
  }
  for (const x of [-0.8, 0.8]) colored(out, box(0.12, 0.2, L + 0.2).translate(x, 0.63, 0), p[2], rng, 0.03);
  for (const x of [-0.8, 0.8]) colored(out, steppeMember([x, 0.6, -L / 2 - 0.05], [0, 0.55, -L / 2 - 0.42], 0.1, 0.12), p[2], rng, 0.03);
  colored(out, cylinder(0.05, 0.05, 0.55, 6).translate(0, 0.29, -L / 2 - 0.38), p[2], rng, 0.03);
  colored(out, box(0.2, 0.04, 0.2).translate(0, 0.02, -L / 2 - 0.38), p[2], rng, 0.03);
  // the floor: its bearers across the chassis over the axles, the boards along it (their edges eased)
  for (const z of [-2.4, 2.4]) colored(out, box(W, 0.08, 0.1).translate(0, floor - 0.12 - 0.04, z), wood[2], rng, 0.05);
  colored(out, box(W + 0.1, 0.06, L + 0.1).translate(0, floor - 0.05, 0), wood[2], rng, 0.05);
  // the walls: board and batten round their openings — two windows a side, the door at the front end, a small window in
  // the back end (the long sides run between the end walls, which lap them at the corners)
  const winY = floor + 1.14, sideHoles: CraftHole[] = [{ u: -1.4, y0: winY, w: 0.76, h: 0.62 }, { u: 1.2, y0: winY, w: 0.76, h: 0.62 }];
  const doorHole: CraftHole = { u: -0.5, y0: floor + 0.05, w: 0.8, h: 1.9 }, backHole: CraftHole = { u: 0.3, y0: winY + 0.08, w: 0.56, h: 0.46 };
  for (const s of [-1, 1] as const) {
    boardFace(out, 'x', s, W / 2, -L / 2 + t, L / 2 - t, floor + 0.05, top, sideHoles, t, tones, batten, rng, 0.6);
    for (const o of sideHoles) craftOpening(out, 'x', s, W / 2, o, 'window', trim, glass, rng);
  }
  boardFace(out, 'z', 1, L / 2, -W / 2, W / 2, floor + 0.05, top, [doorHole], t, tones, batten, rng, 0.6);
  craftOpening(out, 'z', 1, L / 2, doorHole, 'door', trim, shadeHex(p[0], 0.8), rng);
  boardFace(out, 'z', -1, L / 2, -W / 2, W / 2, floor + 0.05, top, [backHole], t, tones, batten, rng, 0.6);
  craftOpening(out, 'z', -1, L / 2, backHole, 'window', trim, glass, rng);
  // the corner posts and the belt rail under the windows, the head plate under the eaves
  for (const x of [-1, 1]) for (const z of [-1, 1]) colored(out, mbox(0.1, wallH, 0.1, 0.015).translate(x * (W / 2 + 0.01), floor + wallH / 2, z * (L / 2 + 0.01)), p[1], rng, 0.04);
  for (const x of [-1, 1]) {
    for (const [a, b] of [[-L / 2 + 0.06, -1.4 - 0.38 - 0.08], [-1.4 + 0.38 + 0.08, 1.2 - 0.38 - 0.08], [1.2 + 0.38 + 0.08, L / 2 - 0.06]]) {
      colored(out, box(0.04, 0.1, b - a).translate(x * (W / 2 + 0.02), floor + 0.95, (a + b) / 2), p[1], rng, 0.04);
    }
    colored(out, box(0.06, 0.1, L + 0.04).translate(x * (W / 2 + 0.03), top - 0.05, 0), p[1], rng, 0.04);
  }
  // the steps to the door: the landing on its two legs and two treads down to the ground on their strings
  colored(out, mbox(1.1, 0.08, 0.5, 0.012).translate(-0.5, floor - 0.04, L / 2 + 0.27), wood[1], rng, 0.05);
  for (const x of [-0.98, -0.02]) colored(out, box(0.08, floor - 0.08, 0.08).translate(x, (floor - 0.08) / 2, L / 2 + 0.47), wood[2], rng, 0.05);
  for (const [y, z] of [[0.24, L / 2 + 0.66], [0.49, L / 2 + 0.58]] as const) colored(out, box(1.0, 0.06, 0.26).translate(-0.5, y, z), wood[1], rng, 0.05);
  for (const x of [-1.02, 0.02]) colored(out, steppeMember([x, 0, L / 2 + 0.8], [x, floor - 0.08, L / 2 + 0.5], 0.06, 0.12), wood[2], rng, 0.05);
  // the roof: sheet arched over the body in five planks, oversailing it a little at the eaves and the ends
  const R = 2.0, half = W / 2 + 0.1, rise = R - Math.sqrt(R * R - half * half), cy = top + rise - R;
  const a0 = Math.asin(half / R);
  for (let k = 0; k < 5; k++) {
    const t0 = -a0 + (2 * a0) * k / 5, t1 = -a0 + (2 * a0) * (k + 1) / 5, tm = (t0 + t1) / 2;
    const chord = 2 * R * Math.sin((t1 - t0) / 2) + 0.02;
    const plank = mbox(chord, 0.05, L + 0.3, 0.012);
    plank.rotateZ(-tm);
    colored(out, plank.translate(Math.sin(tm) * (R * Math.cos((t1 - t0) / 2) + 0.03), cy + Math.cos(tm) * (R * Math.cos((t1 - t0) / 2) + 0.03), 0), k % 2 ? p[1] : shadeHex(p[1], 0.94), rng, 0.05);
  }
  // the end walls carried up into the arch (a board each end under the roof, on the head of the end wall)
  for (const z of [-1, 1]) colored(out, mbox(W - 0.3, rise * 0.8, 0.04, 0.01).translate(0, top + rise * 0.4 - 0.02, z * (L / 2 - 0.02)), p[0], rng, 0.05);
  // the stove's pipe through the roof, its collar on the sheet, its cap
  colored(out, cylinder(0.07, 0.07, 1.25, 6).translate(0.55, top + 0.45, -1.9), 0x3a3a38, rng, 0.03);
  colored(out, cylinder(0.14, 0.1, 0.12, 8).translate(0.55, top + 1.12, -1.9), 0x3a3a38, rng, 0.03);
  // the awning along +x on two poles over the bench: its boards on a bearer, the bench on its legs
  const ax = W / 2 + 0.95;
  for (const z of [-1.35, 1.35]) colored(out, cylinder(0.05, 0.05, 2.3, 6).translate(ax, 1.15, z), wood[2], rng, 0.04);
  colored(out, mbox(0.08, 0.1, 2.9, 0.012).translate(ax, 2.27, 0), wood[2], rng, 0.04);
  for (let k = 0; k < 4; k++) {
    const z0 = -1.45 + k * 0.725;
    colored(out, steppeMember([W / 2 + 0.02, top - 0.12, z0 + 0.36], [ax + 0.05, 2.34, z0 + 0.36], 0.71, 0.04), shadeHex(wood[1], k % 2 ? 1 : 0.94), rng, 0.05);
  }
  colored(out, mbox(0.32, 0.05, 2.2, 0.01).translate(W / 2 + 0.6, 0.45, 0), wood[1], rng, 0.05);
  for (const z of [-0.95, 0.95]) colored(out, mbox(0.06, 0.43, 0.06, 0.01).translate(W / 2 + 0.6, 0.215, z), wood[2], rng, 0.05);
  // the water barrel on its cradle along -x
  colored(out, cylinder(0.42, 0.42, 1.15, 10).rotateX(Math.PI / 2).translate(-W / 2 - 0.58, 0.82, 1.2), 0x5a6a5e, rng, 0.04);
  for (const z of [0.8, 1.6]) colored(out, mbox(0.9, 0.4, 0.1, 0.015).translate(-W / 2 - 0.58, 0.2, z), wood[2], rng, 0.05);
  return mergeConnectedStructure('fieldhut', out);
}

/**
 * The steppe's lean-to (the props census, 2026-10-14: the lean-to landed on Tarkhan Steppe in its generic form): a
 * shelter of saman — sun-dried clay brick laid in courses and plastered in clay — a back wall with its two returns
 * stepping down, poles laid from the back wall to a log beam on three round posts under a roof of reed and clay; the
 * winter's kizyak (dung bricks) stacked under it, a cart wheel against the return. Inside the lean-to's footprint and
 * height (5.8 x 5.0 x 3.1).
 */
function makeTselinaSamanLeanto(rng: Rng): THREE.BufferGeometry {
  const out: THREE.BufferGeometry[] = [], p = REGIONAL_PAL.saman;
  const backZ = -2.05, t = 0.42, wallH = 2.45, half = 2.75;
  // the back wall in four courses of saman (each a little proud of the one over it), its clay coping
  for (let k = 0; k < 4; k++) {
    const y0 = k * wallH / 4, h = wallH / 4;
    colored(out, mbox(2 * half, h, t - k * 0.02, 0.03).translate(0, y0 + h / 2, backZ), k % 2 ? p[0] : shadeHex(p[0], 0.94), rng, 0.05);
  }
  colored(out, mbox(2 * half + 0.1, 0.1, t + 0.06, 0.03).translate(0, wallH + 0.05, backZ), p[1], rng, 0.04);
  // the returns: from the back wall forward, stepping down in two lengths
  for (const side of [-1, 1]) {
    const x = side * (half - t / 2);
    colored(out, mbox(t, wallH, 1.2, 0.03).translate(x, wallH / 2, backZ + t / 2 + 0.6), p[0], rng, 0.05);
    colored(out, mbox(t, wallH * 0.62, 0.9, 0.03).translate(x, wallH * 0.31, backZ + t / 2 + 1.65), p[0], rng, 0.05);
    colored(out, mbox(t + 0.06, 0.08, 0.9, 0.02).translate(x, wallH * 0.62 + 0.04, backZ + t / 2 + 1.65), p[1], rng, 0.04);
  }
  // the front: three round posts on stone pads carrying the log beam
  const frontZ = 1.85, beamY = 2.0;
  for (const x of [-2.4, 0, 2.4]) {
    colored(out, box(0.36, 0.1, 0.36).translate(x, 0.05, frontZ), 0x7a756a, rng, 0.04);
    colored(out, cylinder(0.09, 0.1, beamY - 0.1, 8).translate(x, 0.1 + (beamY - 0.1) / 2, frontZ), p[2], rng, 0.05);
  }
  colored(out, cylinder(0.12, 0.12, 5.3, 8).rotateZ(Math.PI / 2).translate(0, beamY + 0.12, frontZ), p[2], rng, 0.05);
  // the poles from the coping to the beam, and the reed-and-clay roof over them, falling to the front
  const rise = wallH + 0.1 - (beamY + 0.24), run = frontZ - backZ, angle = Math.atan2(rise, run);
  for (let x = -2.5; x <= 2.51; x += 0.62) colored(out, steppeStrut([x, wallH + 0.14, backZ], [x, beamY + 0.25, frontZ + 0.12], 0.1, 0.1), p[2], rng, 0.05);
  const roof = pitchSkillionRoof(mroof(5.8, 0.16, Math.hypot(rise, run) + 1.0), 'z', 1, angle);
  colored(out, roof.translate(0, (wallH + 0.14 + beamY + 0.25) / 2 + 0.12 - 0.15 * Math.tan(angle), (backZ + frontZ) / 2 + 0.32), 0x8c7a56, rng, 0.08);
  // the kizyak stacked against the back wall, a cart wheel against the left return
  for (let k = 0; k < 3; k++) colored(out, mbox(1.4 - k * 0.3, 0.32, 0.9 - k * 0.15, 0.04).translate(-1.2 + k * 0.05, 0.16 + k * 0.32, backZ + t / 2 + 0.47), 0x6a5a44, rng, 0.08);
  colored(out, mbox(1.3, 0.64, 0.8, 0.04).translate(1.0, 0.32, backZ + t / 2 + 0.42), 0x6a5a44, rng, 0.08);
  const wheel = cylinder(0.62, 0.62, 0.1, 14).rotateZ(Math.PI / 2);
  wheel.rotateY(0.25);
  colored(out, wheel.translate(-half + t + 0.08, 0.62, 0.15), p[2], rng, 0.05);
  return mergeConnectedStructure('leanto', out);
}

/** A hex colour shaded by k (the steppe crafts' battens and courses). */
function shadeHex(hex: number, k: number): number {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * k)), g = Math.min(255, Math.round(((hex >> 8) & 255) * k)), b = Math.min(255, Math.round((hex & 255) * k));
  return (r << 16) | (g << 8) | b;
}

/**
 * A kit's variant that spends its family's own build first (props.ts's stream keeps every draw the generic form takes,
 * so nothing placed after it moves) and paints from a stream forked off that build's first colour.
 */
function spentVariant(key: string, craft: LightStructureBuilder): LightStructureBuilder {
  return (rng) => {
    const generic = DESTRUCTIBLE_BUILDING_TYPES[key].build(rng);
    const fork = forkedRng(generic.getAttribute('color')?.getX(0) ?? 0.5);
    generic.dispose();
    return craft(fork);
  };
}

/**
 * (props #12) Mars's stations (Olympus, 2100) as light-family variants: each spends its family's build (the Moon's
 * craft, which spends the legacy builder's draws), then builds as Mars does — the family's footprint, class and debris.
 */
function marsSpaceTypes(): Record<string, DestructibleBuildingType> {
  const B = DESTRUCTIBLE_BUILDING_TYPES;
  return Object.fromEntries(SPACE_KINDS.map((kind) => {
    const b = B[kind];
    return [kind, lightMeta(b.id, b.family, b.hw, b.hl, b.h, PAL.orbital,
      (rng) => { B[kind].build(rng).dispose(); return spaceCraftBuild(kind, 'mars'); }, 'metal')];
  }));
}

/** The architecture kits' light-family variants (maps/regional): kit id -> family key -> the variant. */
export const REGIONAL_DESTRUCTIBLE_TYPES: Readonly<Record<string, Readonly<Record<string, DestructibleBuildingType>>>> = (() => {
  const B = DESTRUCTIBLE_BUILDING_TYPES;
  const variant = (key: string, pal: Palette, build: LightStructureBuilder, debrisMaterial: DebrisMaterial = 'wood',
    brokenBuild: LightStructureBuilder | null = null) => {
    const b = B[key];
    return lightMeta(b.id, b.family, b.hw, b.hl, b.h, pal, build, debrisMaterial, brokenBuild);
  };
  // (props #1, the huts' r2 round, 2026-10-14) the kits' huts, member by member in their region's dialect (hutKit.ts).
  // Each spends what the props stream drew for its place before — the kit's old massing build where it had one, else
  // its family's own — so nothing placed after it moves, then builds on its own stream.
  const LEGACY: Readonly<Record<string, LightStructureBuilder>> = {
    'bengal/longhouse': makeBengalHomestead, 'bengal/stilthouse': makeBengalStiltHouse, 'bengal/fishershack': makeBengalFisherShed,
    'kohima/longhouse': makeAngamiHouse, 'kohima/stilthouse': makeNagaGranary,
    'mekong/longhouse': makeMekongLongHouse, 'mekong/fishershack': makeMekongPondHut, 'mekong/stilthouse': makeMekongStiltHouse,
    'andalusian/fieldhut': makeAndalusianAperos, 'savoyard/huntingblind': makeSavoyardMazot, 'andalusian/guardpost': makeAndalusianCaseta,
    'queenstown/motorpool': makeLyellShed, 'queenstown/servicegarage': makeLyellWorkshop, 'siwa/checkpointhut': makeSiwaGuardHut,
    // (integ/225: the kitless kits land with the hut kit) the Goral bacówka and chata, the Nordland rorbu
    'goral/saunahut': makeGoralBacowka, 'goral/alpinerefuge': makeGoralChata, 'nordland/fishershack': makeNordlandRorbu,
  };
  // (each keeps the bucket its place drew in: the kit's old variant's, else its family's — no new material on a map)
  const OLD_BUCKET: Readonly<Record<string, DebrisMaterial>> = {
    'bengal/longhouse': 'metal', 'queenstown/motorpool': 'metal', 'queenstown/servicegarage': 'metal',
  };
  const bucketOf = (kit: string, kind: string): DebrisMaterial => OLD_BUCKET[`${kit}/${kind}`]
    ?? (B[kind].surfaceMaterial === 'structureMetal' ? 'metal' : B[kind].surfaceMaterial === 'structureCanvas' ? 'canvas' : 'wood');
  const huts = (kit: string): Record<string, DestructibleBuildingType> => Object.fromEntries(Object.keys(REGIONAL_HUTS[kit]).map((kind) => {
    const legacy = LEGACY[`${kit}/${kind}`], dp = HUT_DIALECTS[kit].paint;
    const build: LightStructureBuilder = (rng) => {
      (legacy ? legacy(rng) : B[kind].build(rng)).dispose();
      return regionalHut(kit, kind);
    };
    return [kind, variant(kind, [dp.wall[0], dp.trim, dp.frame], build, bucketOf(kit, kind))];
  }));
  const table: Record<string, Record<string, DestructibleBuildingType>> = {
    // (Wadi Rum's barrack and post are the map's own structure variants on its plaster since the Redrock lane's round 10:
    // maps/regional/wadiRumPosts.ts, named in badlands.ts props.structureVariants)
    // the Col du Mont-Cenis, 1945: the pass's refuge is a casemate of the Vallo Alpino
    savoyard: { alpinerefuge: variant('alpinerefuge', REGIONAL_PAL.concrete, makeSavoyardCasemate, 'metal') },
  };
  for (const kit of Object.keys(REGIONAL_HUTS)) if (!HUT_KITS_PENDING.has(kit)) table[kit] = { ...(table[kit] ?? {}), ...huts(kit) };
  // (props #12) Mars's stations (Olympus, 2100): each spends its family's build, then builds as Mars does
  if (!SPACE_KITS_PENDING.has('olympus')) table.olympus = { ...(table.olympus ?? {}), ...marsSpaceTypes() };
  // (the props census, 2026-10-14; integ/225 with props #1) the Virgin Lands: the field hut is the brigade's vagonchik,
  // the lean-to of saman (item/looks-tselina), beside the hut kit's tselina long house and motor pool
  table.tselina = {
    ...(table.tselina ?? {}),
    fieldhut: variant('fieldhut', REGIONAL_PAL.vagon, spentVariant('fieldhut', makeTselinaVagonchik)),
    leanto: variant('leanto', REGIONAL_PAL.saman, spentVariant('leanto', makeTselinaSamanLeanto)),
  };
  // the tents in their kit's army canvas: each spends its family's build, then pitches on its own stream
  const TENT_KINDS: Readonly<Record<string, readonly string[]>> = {
    kolkhoz: ['commandtent'], lorrain: ['commandtent'], andalusian: ['commandtent'], ksar: ['commandtent', 'deserttent'],
    hessian: ['commandtent'], kohima: ['commandtent', 'fieldhospital'], siwa: ['commandtent', 'deserttent'],
    navajo: ['commandtent', 'deserttent'], shanghai: ['commandtent'], savoyard: ['fieldhospital'], bengal: ['fieldhospital'],
    mekong: ['fieldhospital'], sarajevo: ['fieldhospital'], franconian: ['fieldhospital'], goral: ['fieldhospital'], tselina: ['deserttent'],
  };
  const TENT_CRAFT: Readonly<Record<string, (rng: Rng, style: TentStyle) => THREE.BufferGeometry>> = {
    commandtent: makeCommandTentCraft, fieldhospital: makeFieldHospitalCraft, deserttent: makeDesertTentCraft,
  };
  // (props #1) the offices and the relay hut in their kit's walls: the corner office and the relay draw as their family
  // does (the same builder, its walls repainted), the security office spends its family's build first
  const URBAN_STYLES: Readonly<Record<string, Palette>> = {
    // Franconia's 1984 prefab beige, Kyushu's cream panels, the Saar's brick, Sarajevo's plaster, Glen Canyon's block,
    // Shanghai's grey brick, Hostomel's silicate brick, the arctic station's red
    franconian: [0xc4bfae, 0x9a9890, 0x4a4a48], kyushu: [0xc9c7b8, 0x8a8c8e, 0x5a5c5e], saar: [0x7a4232, 0x9a9890, 0x3a3a38],
    sarajevo: [0xc8bba2, 0x8a8478, 0x5a4a3a], glencanyon: [0xb4ad9f, 0x8a8c88, 0x5a5650], shanghai: [0x6e6c68, 0x8a8a84, 0x3a3a38],
    hostomel: [0xcfcac0, 0x8a8c88, 0x4a4a46], arctic: [0xa23a2c, 0xd8d8d0, 0x3a3a3a],
  };
  const URBAN_KINDS: Readonly<Record<string, readonly string[]>> = {
    franconian: ['securityoffice', 'corneroffice', 'relaystation'], kyushu: ['securityoffice', 'relaystation'],
    saar: ['securityoffice', 'corneroffice', 'relaystation'], sarajevo: ['securityoffice', 'corneroffice', 'relaystation'],
    glencanyon: ['securityoffice', 'relaystation'], shanghai: ['corneroffice', 'relaystation'], hostomel: ['relaystation'],
    arctic: ['relaystation'],
  };
  for (const [kit, kinds] of Object.entries(URBAN_KINDS)) {
    const style = URBAN_STYLES[kit];
    for (const kind of kinds) {
      const meta = kind === 'relaystation'
        ? variant(kind, style, (rng) => makeRelayStation(rng, style, RELAY_FORMS[kit]), 'metal', (rng) => makeRelayStationBroken(rng, style, RELAY_FORMS[kit]))
        : kind === 'corneroffice'
          ? variant(kind, style, (rng) => makeCornerOffice(rng, style, CORNER_FORMS[kit]), 'metal')
          : variant(kind, style, (rng) => { B.securityoffice.build(rng).dispose(); return makeSecurityOfficeCraft(kindStream(`securityoffice@${kit}`), style, SECURITY_FORMS[kit]); }, 'metal');
      table[kit] = { ...(table[kit] ?? {}), [kind]: meta };
    }
  }
  // the Quonsets in their kit's sheet and ends, each keeping the arch's own wreck
  for (const [kit, style] of Object.entries(QUONSET_STYLES)) {
    if (HUT_KITS_PENDING.has(kit)) continue;
    const build: LightStructureBuilder = (rng) => { B.quonsethut.build(rng).dispose(); return makeQuonsetHutCraft(kindStream(`quonsethut@${kit}`), style); };
    table[kit] = { ...(table[kit] ?? {}), quonsethut: variant('quonsethut', style.sheet, build, 'metal', (rng) => makeQuonsetHutBroken(rng, style)) };
  }
  for (const [kit, kinds] of Object.entries(TENT_KINDS)) {
    if (HUT_KITS_PENDING.has(kit)) continue;
    const style = TENT_ARMIES[kit];
    for (const kind of kinds) {
      const build: LightStructureBuilder = (rng) => { B[kind].build(rng).dispose(); return TENT_CRAFT[kind](kindStream(`${kind}@${kit}`), style); };
      table[kit] = { ...(table[kit] ?? {}), [kind]: variant(kind, style.canvas, build, 'canvas') };
    }
  }
  return Object.freeze(Object.fromEntries(Object.entries(table).map(([kit, kinds]) => [kit, Object.freeze(kinds)])));
})();


/**
 * (the r2 sweep, 2026-10-16: Mars and the Moon drew one station form, the Moon's) A map's own light-family variants where
 * it has no architecture kit: map id -> family key -> the variant (props.ts LOCAL_TYPES, after the kits'). Mars drew
 * its stations as Olympus Basin built them in 2100 here until the Olympus kit landed (item/maps-olympus-227,
 * 2026-10-17): they are now its kit's (REGIONAL_DESTRUCTIBLE_TYPES.olympus, the same builds); the Moon keeps the
 * generic forms (Earthrise Basin, 1972).
 */
export const MAP_DESTRUCTIBLE_TYPES: Readonly<Record<string, Readonly<Record<string, DestructibleBuildingType>>>> = Object.freeze({});

export const STRUCTURE_CATALOG = [
  ...Object.keys(STRUCTURE_BUILDERS).map((id) => ({ id, mode: 'merged' })),
  ...Object.values(DESTRUCTIBLE_BUILDING_TYPES).map(({ id, family }) => ({ id, family, mode: 'destructible' })),
];
