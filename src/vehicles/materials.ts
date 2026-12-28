// src/vehicles/materials.ts — HD procedural camo + surface materials for tankFactory.
// Vehicles-internal (ARCHITECTURE §3.3.3). All albedo canvases are sRGB; every lit
// material passes through engineCtx.setupShadowMaterial.
// 2048px albedo with panel lines / weld seams / bolt rows / chips / rust streaks,
// plus a 1024px detail heightfield that generates matching normal + roughness maps.
// Expensive canvases are cached per spec id (shared between instances, refcounted).
// No top-level side effects — canvases are created inside createTankMaterials.

import * as THREE from 'three';
import { stockCamoPatternIdFor,
  CUSTOM_CAMO_ID,
  customCamoPatternId,
  defaultCamoPatternId,
  hasSignatureCamo,
  isBuiltInCamoId,
  networkCamoId,
  normalizeCustomCamo,
  parseCustomCamoPatternId,
  sharedCamoPreset,
  signatureCamoPatternId,
} from './camoPolicy.ts';
import type { CamoPatternId, CustomCamo } from './camoPolicy.ts';
import { ALBEDO_SIZE, MAP_SIZE, createMaterialPainter } from './materialPainter.ts';
import { CAMO_UV_REPEATS_PER_M } from './camoWorldScale.ts';
import { MANTLET_FORWARD_NZ, ZONE_FACING_MIN, ZONE_FACING_WEIGHT, ZONE_OUTSIDE_WEIGHT } from '../sim/armorZoneWeights.ts';
import { tankSeedId } from './tankIdAliases.ts';
import { catalogCamoArtId, fleetCamoArtId } from './catalogCamoPainter.ts';
import type { MaterialBasePaintRequest, MaterialVisual, PlateFeatures } from './materialPainter.ts';
import {
  canPaintMaterialBaseInWorker, tryPaintMaterialBase,
} from './materialPainterWorkerClient.ts';
import type { MaterialPainterResult } from './materialPainterWorkerClient.ts';
export {
  CLAUDE_CODE_MARK, CLAUDE_SPARK_MARK, fillHeightNormalRows, applyPatchRoughnessPixels,
} from './materialPainter.ts';
import { bindVehicleReadabilityUniform } from './vehicleReadability.ts';
import { mapTintHex } from '../fx/mapPalette.ts';
import { VEHICLE_ALPHA_TAG, tagUnlitVehiclePixels } from '../engine/vehicleOcclusion.ts';
import { bindNightOwnGunUniforms, NIGHT_OWN_GUN_GLSL } from '../engine/nightLightingRuntime.ts';

export {
  CAMO_CATALOG_PATTERN_IDS, CAMO_PATTERN_IDS, CAMO_PATTERN_LABEL, CUSTOM_CAMO_ID,
} from './camoPolicy.ts';
import { tagVehicleMaterial } from './appearanceAudit.ts';
import { liftSrgbToWheelFloor, linearLuminance } from './wheelPaintFloor.ts';
import {
  drawNationalInsignia, drawTacticalNumber, glacisMarkingOutline, GLACIS_MARKING_TRACKING, SHELL_MIDDLE_CAP_LIFT,
  vehicleMarkingRecord,
} from './vehicleMarkings.ts';
import type { VehicleMarkingRecord } from './vehicleMarkings.ts';
import { glacisPath, glacisSetsMarking, glacisWidth } from '../ui/glacisText.ts';
import { isPostwarVehicleEra } from './taxonomy.ts';
import { paintRubberSurface } from './rubberSurface.ts';
// MOBILE r1: central texture-resolution lever (quality.ts). Every canvas bake
// below allocates through texSize(): desktop tiers get the authored size
// unchanged; the mobile tier halves it and clamps to the device texture cap.
// The painters are all canvas.width-relative, so this is a pure resolution
// change — identical feature plan, quarter the pixels at scale 0.5.
import { texSize } from '../engine/quality.ts';
import { programVariantOrigin } from '../engine/programVariants.ts';
import type { RuntimeValue } from '../runtimeTypes.ts';

type Rng = () => number;
type Rgb = [number, number, number];
type MaterialTextureQuality = 'low' | 'ai' | 'preview' | 'high';
type ResolvedMaterialCamoPattern = Exclude<CamoPatternId, 'auto'> | 'urban';
type MaterialPatternId = CamoPatternId | 'urban' | typeof CUSTOM_CAMO_ID | string;
type BakeYield = () => Promise<void> | void;

export interface SharedTextureLease {
  release(): void;
}

export interface MaterialTankSpec {
  id: string;
  nation?: string;
  era?: string;
  visual: MaterialVisual;
}

function requireMaterialTankSpec(value: RuntimeValue): MaterialTankSpec {
  if (value === null || typeof value !== 'object') {
    throw new TypeError('Vehicle material spec must be an object');
  }
  const spec = value as Partial<MaterialTankSpec>;
  if (typeof spec.id !== 'string'
      || spec.visual === null
      || typeof spec.visual !== 'object'
      || typeof spec.visual.base !== 'string') {
    throw new TypeError('Vehicle material spec requires an id and visual base color');
  }
  return spec as MaterialTankSpec;
}

type PaintableKind = 'wheels' | 'wheelsDark' | 'detail' | 'canvas';
interface PaintableRecord { m: THREE.MeshStandardMaterial; kind: PaintableKind }

interface SharedTextureEntry {
  refs: number;
  cacheKey: string;
  fixedPattern: boolean;
  spec: MaterialTankSpec;
  seed: number;
  feats: PlateFeatures | null;
  patternId: MaterialPatternId;
  paintable: Set<PaintableRecord>;
  /** Equipment painted for this entry's scheme (followVehicleScheme): told the new scheme on every repaint. */
  schemeFollowers?: Set<(vis: MaterialVisual) => void>;
  quality: MaterialTextureQuality;
  camoCanvas: HTMLCanvasElement;
  normalCanvas: HTMLCanvasElement;
  roughCanvas: HTMLCanvasElement;
  trackCanvas: HTMLCanvasElement;
  camoTex?: THREE.CanvasTexture;
  normalTex?: THREE.CanvasTexture;
  roughTex?: THREE.CanvasTexture;
  burntTex?: THREE.CanvasTexture | null;
  emberTex?: THREE.CanvasTexture | null;
  kitCanvas?: HTMLCanvasElement;
  kitTex?: THREE.CanvasTexture | null;
}

interface SharedTextureIdentity {
  key: string;
  patternId: MaterialPatternId;
  fixed: boolean;
}

interface CanvasTextureOptions {
  srgb?: boolean;
  aniso?: number;
  repeat?: boolean;
}

interface CamoApplyOptions {
  priorityIds?: readonly string[];
  onlySpecIds?: readonly string[];
}

interface ShadowEngineContext {
  anisotropy?: number;
  setupShadowMaterial?: (
    material: THREE.Material,
    extraHook?: typeof vehicleAmbientFloorHook,
  ) => unknown;
  releaseShadowMaterial?: (material: THREE.Material) => boolean;
}

type MaterialShader = Parameters<THREE.Material['onBeforeCompile']>[0];

type BurnUniforms = ReturnType<typeof makeBurnUniforms>;

function canvas2d(
  canvas: HTMLCanvasElement,
  options?: CanvasRenderingContext2DSettings,
): CanvasRenderingContext2D {
  const context = canvas.getContext('2d', options);
  if (!context) throw new Error('2D canvas context is unavailable');
  return context;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Instantiation allocates no canvases; the existing DOM factory remains lazy.
const materialPainter = createMaterialPainter(makeCanvas);
const { mulberry32, hexToRgb, mix, scale3, paintCamo, paintRoughness, paintPatchRoughness, exposureTrim } = materialPainter;

// One track texture: 4 link rows per repeat.
// Fleet lane round 1 (2026-10-08; the fleet audit's Garage running gear): the band's visible face is the track's INNER
// run, the face the road wheels roll on (the shoes' pads cover its outer face), yet it carried the outer chevron
// grousers, so the bottom run read as pale chevron planks. Each link now shows the inner surface: the joint and its pin
// bosses, bolted end connectors at both edges, two road-wheel paths worn bright along the travel either side of the
// guide-horn row, and the horn's shadow. Same warm manganese ramp (r3: never polished silver).
function paintTrack(rng: Rng): HTMLCanvasElement {
  const S = texSize(512); // shared/repeating track tile keeps the world-scale budget
  const c = makeCanvas(S, S);
  const ctx = canvas2d(c);
  ctx.fillStyle = '#2a2824';
  ctx.fillRect(0, 0, S, S);
  const rows = 4, rh = S / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    // link body: dark oily steel, a touch lighter across the middle of the link
    const g = ctx.createLinearGradient(0, y, 0, y + rh);
    g.addColorStop(0, '#2e2b25');
    g.addColorStop(0.5, '#3a362f');
    g.addColorStop(1, '#2c2924');
    ctx.fillStyle = g;
    ctx.fillRect(0, y + 5, S, rh - 10);
    // the joint between two links and the pin's round bosses at both ends of it
    ctx.fillStyle = '#0c0b09';
    ctx.fillRect(0, y, S, 7);
    ctx.fillStyle = '#56514a';
    for (const bx of [0.11, 0.89]) { ctx.beginPath(); ctx.arc(S * bx, y + 3.5, rh * 0.085, 0, Math.PI * 2); ctx.fill(); }
    // bolted end connectors over the pin ends
    ctx.fillStyle = '#433f37';
    ctx.fillRect(0, y + 8, S * 0.075, rh - 16);
    ctx.fillRect(S * 0.925, y + 8, S * 0.075, rh - 16);
    ctx.fillStyle = '#5b564b';
    ctx.fillRect(0, y + 8, S * 0.075, 3);
    ctx.fillRect(S * 0.925, y + 8, S * 0.075, 3);
    // the road-wheel paths, worn bright along the travel either side of the guide-horn row
    for (const [x0, x1] of [[0.16, 0.42], [0.58, 0.84]]) {
      const w = ctx.createLinearGradient(S * x0, 0, S * x1, 0);
      w.addColorStop(0, '#36332c');
      w.addColorStop(0.5, '#59544a');
      w.addColorStop(1, '#36332c');
      ctx.fillStyle = w;
      ctx.fillRect(S * x0, y + 8, S * (x1 - x0), rh - 16);
      ctx.fillStyle = 'rgba(168,158,136,0.20)';
      for (let i = 0; i < 10; i++) ctx.fillRect(S * (x0 + rng() * (x1 - x0)), y + 9, 2, (rh - 18) * (0.4 + rng() * 0.6));
    }
    // the guide horn's shadow in the middle of the link, its lit leading edge
    ctx.fillStyle = '#0e0d0a';
    ctx.fillRect(S * 0.455, y + rh * 0.18, S * 0.09, rh * 0.56);
    ctx.fillStyle = '#4a453b';
    ctx.fillRect(S * 0.455, y + rh * 0.18, S * 0.09, 3);
    // mud and rust in the joints and along the edges, lighter on the polished paths
    ctx.fillStyle = 'rgba(92,70,44,0.30)';
    for (let i = 0; i < 40; i++) {
      const edge = rng() < 0.6;
      const x = edge ? (rng() < 0.5 ? rng() * 0.16 : 0.84 + rng() * 0.16) * S : rng() * S;
      ctx.beginPath(); ctx.arc(x, y + rng() * rh, 2 + rng() * 7, 0, Math.PI * 2); ctx.fill();
    }
  }
  return c;
}

// Lettering Glacis cannot set as written (a stencil's CTEx) keeps 'Cot UI': it bakes once in the face at hand and again
// when the bold face arrives. Glacis lettering is outlines and never waits for a face.
const MARKING_UI_FACE = "bold 16px 'Cot UI'";

/** What a lettering painter drew: the string it lettered and how to draw its canvas again. */
interface DecalLettering {
  readonly text: string;
  readonly redraw: () => void;
}

/**
 * A decal's canvas and its bake (2026-11-08 round 8 s5-09). A decal is final at once (Glacis outlines, or a drawn mark
 * that letters nothing) or provisional: lettered in the face at hand, then redrawn and uploaded once 'Cot UI' loads
 * (final), or dropped when the load brings no face. Its material set's dispose does not end it: a copied material
 * (cloneTankVisual) still draws the texture. paintDecal answers for its own lettering; createTankMaterials' decal()
 * owns the one wait (one predicate, one waiter). Before, the painter redrew on its own waiter and decal() uploaded on a
 * second one under its own guess at what the painter lettered.
 */
interface PaintedDecal {
  readonly canvas: HTMLCanvasElement;
  /** The lettering is provisional: Glacis cannot set it as written, so it bakes again in 'Cot UI'. */
  readonly needsUiFace: boolean;
  /** Draws the canvas again in the face now at hand (null: the decal letters nothing). */
  readonly redraw: (() => void) | null;
}

/** The share of a 256 px text decal its lettering may span, outline included (8 px margins). */
const MARKING_TEXT_SPAN = 240;

/**
 * A text decal's lettering (DECISIONS 2026-11-03): Glacis's outlines, spaced as painted markings are, at the decal's
 * size rule brought down where the measured run would pass MARKING_TEXT_SPAN, an outlined marking's outline
 * (glacisMarkingOutline: 6 % of the size, never under the old face's 6-texel stencil halo nor over the old face's halo on
 * that marking) stroked under the fill with mitred corners clipped short so the chamfers stay crisp. `outlineWidth` is the
 * old face's halo (and says the marking has one). Hull lettering's caps stand where the shell face's did over (x, y) (SHELL_MIDDLE_CAP_LIFT); a plate's or a
 * disc's centre on it. Text Glacis cannot set keeps 'Cot UI' bold at the rule's size.
 */
function letterMarking(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number, ruleSize: number,
  fill: string, outlineWidth = 0, outline = '', seat: 'hull' | 'plate' = 'hull',
): void {
  ctx.save();
  if (glacisSetsMarking(text)) {
    const options = { tracking: GLACIS_MARKING_TRACKING, align: 'center', baseline: 'middle' } as const;
    const size = Math.min(ruleSize,
      (MARKING_TEXT_SPAN - outlineWidth) / Math.max(1e-6, glacisWidth(text, { ...options, size: 1 })));
    const path = glacisPath(text, x, seat === 'hull' ? y - size * SHELL_MIDDLE_CAP_LIFT : y, { ...options, size });
    if (outlineWidth) {
      ctx.lineWidth = glacisMarkingOutline(size, outlineWidth);
      ctx.lineJoin = 'miter'; ctx.miterLimit = 2; ctx.strokeStyle = outline;
      ctx.stroke(path);
    }
    ctx.fillStyle = fill;
    ctx.fill(path);
  } else {
    ctx.font = `bold ${ruleSize}px 'Cot UI', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const anchorY = seat === 'hull' ? y : y + ruleSize * SHELL_MIDDLE_CAP_LIFT;
    if (outlineWidth) { ctx.lineWidth = outlineWidth; ctx.strokeStyle = outline; ctx.strokeText(text, x, anchorY); }
    ctx.fillStyle = fill;
    ctx.fillText(text, x, anchorY);
  }
  ctx.restore();
}

function paintDesignationDecal(
  ctx: CanvasRenderingContext2D,
  marking: VehicleMarkingRecord,
): DecalLettering {
  const draw = (): void => {
    ctx.clearRect(0, 0, 256, 256);
    drawTacticalNumber(ctx, marking, { x: 2, y: 34, width: 252, height: 188 });
  };
  draw();
  return { text: marking.tacticalNumber, redraw: draw };
}

function paintStarDecal(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = 'rgba(238,238,230,0.92)';
  ctx.beginPath();
  for (let index = 0; index < 10; index++) {
    const angle = -Math.PI / 2 + (index * Math.PI) / 5;
    const radius = index % 2 === 0 ? 110 : 44;
    const x = 128 + Math.cos(angle) * radius;
    const y = 128 + Math.sin(angle) * radius;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

function paintCrossDecal(ctx: CanvasRenderingContext2D): void {
  const white = 'rgba(201,197,186,0.94)';
  const black = 'rgba(30,30,28,0.92)';
  const spanStart = 38;
  const spanEnd = 218;
  const bandStart = 97;
  const bandEnd = 159;
  const border = 15;
  ctx.fillStyle = white;
  ctx.fillRect(spanStart, bandStart, spanEnd - spanStart, bandEnd - bandStart);
  ctx.fillRect(bandStart, spanStart, bandEnd - bandStart, spanEnd - spanStart);
  ctx.fillStyle = black;
  ctx.fillRect(
    spanStart + border,
    bandStart + border,
    spanEnd - spanStart - 2 * border,
    bandEnd - bandStart - 2 * border,
  );
  ctx.fillRect(
    bandStart + border,
    spanStart + border,
    bandEnd - bandStart - 2 * border,
    spanEnd - spanStart - 2 * border,
  );
  ctx.globalCompositeOperation = 'destination-out';
  for (let index = 0; index < 20; index++) {
    const x = spanStart + ((index * 73) % 97) / 97 * (spanEnd - spanStart);
    const y = spanStart + ((index * 41) % 89) / 89 * (spanEnd - spanStart);
    ctx.globalAlpha = 0.3 + ((index * 29) % 45) / 100;
    ctx.beginPath();
    ctx.arc(x, y, 1.2 + ((index * 17) % 26) / 10, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

function paintSootDecal(ctx: CanvasRenderingContext2D): void {
  const gradient = ctx.createRadialGradient(128, 108, 8, 128, 116, 118);
  gradient.addColorStop(0, 'rgba(22,20,17,0.72)');
  gradient.addColorStop(0.55, 'rgba(26,23,19,0.36)');
  gradient.addColorStop(1, 'rgba(26,23,19,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 256);
  for (let index = 0; index < 12; index++) {
    const x = 34 + index * 17 + ((index * 37) % 9);
    const length = 60 + ((index * 53) % 78);
    const streak = ctx.createLinearGradient(0, 110, 0, 110 + length);
    streak.addColorStop(0, 'rgba(20,18,15,0.5)');
    streak.addColorStop(1, 'rgba(20,18,15,0)');
    ctx.fillStyle = streak;
    ctx.fillRect(x, 110, 4 + (index % 3) * 3, length);
  }
}

function paintGreyCrossDecal(ctx: CanvasRenderingContext2D): void {
  ctx.strokeStyle = 'rgba(40,40,40,0.9)';
  ctx.lineWidth = 20;
  ctx.strokeRect(48, 108, 160, 40);
  ctx.strokeRect(108, 48, 40, 160);
}

function paintTextDecal(ctx: CanvasRenderingContext2D, text: string): DecalLettering {
  const length = Math.max(1, text.length);
  const draw = (): void => {
    ctx.clearRect(0, 0, 256, 256);
    letterMarking(ctx, text, 128, 128, Math.min(120, Math.floor(380 / length)), 'rgba(174,172,162,0.92)', 10, 'rgba(20,20,20,0.55)');
  };
  draw();
  return { text, redraw: draw };
}

/** Stencilled black lettering with a thin pale edge (the United Nations' "UN" on white vehicles). */
function paintMlcDecal(ctx: CanvasRenderingContext2D, text: string): DecalLettering {
  const draw = (): void => {
    ctx.clearRect(0, 0, 256, 256);
    ctx.beginPath();
    ctx.arc(128, 128, 118, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(214,170,46,0.97)';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(20,20,18,0.9)';
    ctx.stroke();
    letterMarking(ctx, text, 128, 128, text.length > 2 ? 100 : 130, 'rgba(18,18,18,0.95)', 0, '', 'plate');
  };
  draw();
  return { text, redraw: draw };
}

function paintStencilDecal(ctx: CanvasRenderingContext2D, text: string, white = false): DecalLettering {
  const length = Math.max(1, text.length);
  const draw = (): void => {
    ctx.clearRect(0, 0, 256, 256);
    letterMarking(ctx, text, 128, 128, Math.min(150, Math.floor(400 / length)),
      white ? 'rgba(236,234,226,0.95)' : 'rgba(18,18,18,0.94)', 6, white ? 'rgba(24,24,22,0.45)' : 'rgba(232,230,222,0.55)');
  };
  draw();
  return { text, redraw: draw };
}

// A registration plate: black lettering on a white plate with a thin black border, the plate a strip across the square
// canvas (the Bundeswehr's "Y" plates)
function paintPlateDecal(ctx: CanvasRenderingContext2D, text: string): DecalLettering {
  const length = Math.max(1, text.length);
  const draw = (): void => {
    ctx.clearRect(0, 0, 256, 256);
    ctx.fillStyle = 'rgba(18,18,18,0.96)';
    ctx.fillRect(2, 98, 252, 60);
    ctx.fillStyle = 'rgba(238,236,228,0.98)';
    ctx.fillRect(6, 102, 244, 52);
    letterMarking(ctx, text, 128, 128, Math.min(46, Math.floor(330 / length)), 'rgba(18,18,18,0.96)', 0, '', 'plate');
  };
  draw();
  return { text, redraw: draw };
}

// Transparent marking decal canvases: the drawn marks letter nothing; the rest say what they lettered.
function paintDecal(
  kind: string,
  text: string | null | undefined,
  marking: VehicleMarkingRecord,
): PaintedDecal {
  const canvas = makeCanvas(256, 256);
  const ctx = canvas2d(canvas);
  ctx.clearRect(0, 0, 256, 256);
  let lettering: DecalLettering | null = null;
  if (kind === 'insignia') drawNationalInsignia(ctx, marking.insignia, 128, 128, 210);
  else if (kind === 'designation') lettering = paintDesignationDecal(ctx, marking);
  else if (kind === 'star') paintStarDecal(ctx);
  else if (kind === 'cross') paintCrossDecal(ctx);
  else if (kind === 'soot') paintSootDecal(ctx);
  else if (kind === 'crossgrey') paintGreyCrossDecal(ctx);
  else if (kind === 'stencil') lettering = paintStencilDecal(ctx, text ?? '');
  else if (kind === 'stencilWhite') lettering = paintStencilDecal(ctx, text ?? '', true);
  else if (kind === 'plate') lettering = paintPlateDecal(ctx, text ?? '');
  // a NATO bridge-classification disc: black number on a yellow disc
  else if (kind === 'mlc') lettering = paintMlcDecal(ctx, text ?? '');
  // a flag on its pole (the text names the insignia painter, e.g. 'dk-dannebrog'): drawn as itself, never re-seated as
  // the vehicle's national insignia
  else if (kind === 'flag') drawNationalInsignia(ctx, text ?? '', 128, 128, 250);
  else lettering = paintTextDecal(ctx, text ?? '');
  return { canvas, needsUiFace: !!lettering && !glacisSetsMarking(lettering.text), redraw: lettering?.redraw ?? null };
}

/**
 * The spare links' weathering (VEH-13): one 128 px tile mapped onto every face of a link (each primitive's own 0..1
 * UVs). Dark oily steel, rust bloom toward the face's middle, oil darkening in streaks, the edges worn to bare steel.
 * Deterministic: the same tile on every build.
 */
function spareLinkWearTexture(aniso: number): THREE.CanvasTexture {
  const n = 128;
  const c = makeCanvas(n, n);
  const g = c.getContext('2d')!;
  const rng = mulberry32(0x5eed1c);
  g.fillStyle = '#3b3934';
  g.fillRect(0, 0, n, n);
  // rust bloom: soft rust-brown clouds, denser toward the middle of the face
  for (let i = 0; i < 46; i++) {
    const r = 6 + rng() * 22, x = n * (0.15 + rng() * 0.7), y = n * (0.15 + rng() * 0.7);
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    const tone = rng() < 0.5 ? '96,62,38' : '112,74,44';
    grad.addColorStop(0, `rgba(${tone},${0.30 + rng() * 0.25})`);
    grad.addColorStop(1, `rgba(${tone},0)`);
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // oil and grime: dark streaks along the face
  for (let i = 0; i < 14; i++) {
    g.strokeStyle = `rgba(18,17,15,${0.18 + rng() * 0.22})`;
    g.lineWidth = 2 + rng() * 6;
    const y = rng() * n;
    g.beginPath(); g.moveTo(0, y); g.lineTo(n, y + (rng() - 0.5) * 24); g.stroke();
  }
  // bare steel worn bright along every edge of the face
  const edge = g.createLinearGradient(0, 0, 0, n);
  edge.addColorStop(0, 'rgba(120,118,110,0.55)'); edge.addColorStop(0.08, 'rgba(120,118,110,0)');
  edge.addColorStop(0.92, 'rgba(120,118,110,0)'); edge.addColorStop(1, 'rgba(120,118,110,0.55)');
  g.fillStyle = edge; g.fillRect(0, 0, n, n);
  const side = g.createLinearGradient(0, 0, n, 0);
  side.addColorStop(0, 'rgba(120,118,110,0.45)'); side.addColorStop(0.07, 'rgba(120,118,110,0)');
  side.addColorStop(0.93, 'rgba(120,118,110,0)'); side.addColorStop(1, 'rgba(120,118,110,0.45)');
  g.fillStyle = side; g.fillRect(0, 0, n, n);
  return canvasTex(c, { srgb: true, aniso });
}

// The fleet rubber's detail maps (rubberSurface.ts), painted once per process; each material set uploads its own textures.
let rubberSurfaceCanvases: { albedo: HTMLCanvasElement; roughness: HTMLCanvasElement; normal: HTMLCanvasElement } | null = null;
function rubberSurfaceMaps(): { albedo: HTMLCanvasElement; roughness: HTMLCanvasElement; normal: HTMLCanvasElement } {
  if (rubberSurfaceCanvases) return rubberSurfaceCanvases;
  const pixels = paintRubberSurface();
  const upload = (data: Uint8ClampedArray): HTMLCanvasElement => {
    const canvas = makeCanvas(pixels.width, pixels.height);
    const context = canvas2d(canvas);
    const image = context.createImageData(pixels.width, pixels.height);
    image.data.set(data);
    context.putImageData(image, 0, 0);
    return canvas;
  };
  rubberSurfaceCanvases = { albedo: upload(pixels.albedo), roughness: upload(pixels.roughness), normal: upload(pixels.normal) };
  return rubberSurfaceCanvases;
}

function canvasTex(canvas: HTMLCanvasElement, { srgb = true, aniso = 4, repeat = false }: CanvasTextureOptions = {}): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

interface SootTextureEntry { texture: THREE.CanvasTexture; refs: number; }
interface SootTextureLease extends SharedTextureLease { texture: THREE.CanvasTexture; }

// The fixed soot painter has no vehicle/seed/text inputs. Share only its
// immutable texture; per-visual materials still own their own burn uniforms.
// Entries exist only while leased, never before a visual requests this decal.
const SOOT_TEXTURES = new WeakMap<ShadowEngineContext, Map<number, SootTextureEntry>>();
function acquireSootTexture(
  engineCtx: ShadowEngineContext,
  aniso: number,
  create: () => THREE.CanvasTexture,
): SootTextureLease {
  const entries = SOOT_TEXTURES.get(engineCtx) ?? new Map<number, SootTextureEntry>();
  let entry = entries.get(aniso);
  if (!entry) {
    entry = { texture: create(), refs: 0 };
    entries.set(aniso, entry);
    SOOT_TEXTURES.set(engineCtx, entries);
  }
  const owned = entry;
  owned.refs++;
  let held = true;
  return {
    texture: owned.texture,
    release() {
      if (!held) return;
      held = false;
      if (--owned.refs > 0) return;
      entries.delete(aniso);
      if (entries.size === 0) SOOT_TEXTURES.delete(engineCtx);
      owned.texture.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Per-spec texture cache: painting 2048px canvases + the Sobel pass is the
// expensive part, and every instance of a tank type can share the results.
// Refcounted so dispose() only frees GPU memory when the last user is gone.
// ---------------------------------------------------------------------------

// r8 exposure trim for the SHARED procedural albedo: full-brightness
// procedural paint rendered a milky pastel next to the trimmed Abrams
// under the garage spots — the core of the roster-cohesion critique.
const TEX_CACHE = new Map<string, SharedTextureEntry>();
// Pending owners protect an existing entry while an in-place bake yields and
// the last visual may release it. Completed leases use ordinary entry refs.
const TEXTURE_LEASE_PENDING = new Map<string, number>();

interface EntryPaintState {
  /** Moves each time a writer takes the entry: the newest writer owns it. */
  revision: number;
  active: number;
  idle: Promise<void> | null;
  resolveIdle: (() => void) | null;
  /**
   * 2026-11-02 audit R5: true from the moment a writer starts on the live canvases until the newest writer completes.
   * While it holds, `patternId` (the last completed pattern) does not name what the canvases show: a chunked repaint of
   * B aborted after its albedo pass left B on the hull with `patternId` still A, so a sweep back to A skipped it.
   */
  dirty: boolean;
}

/** One writer's claim on an entry's live canvases (takeEntryPaint). */
interface EntryPaintToken {
  readonly state: EntryPaintState;
  readonly revision: number;
}

// A pattern can change A -> B -> A while a worker is in flight. Pattern IDs
// alone cannot identify that newer paint owner, especially between chunked
// albedo and roughness writes. Weak ownership does not retain evicted entries.
const ENTRY_PAINT_STATE = new WeakMap<SharedTextureEntry, EntryPaintState>();

function entryPaintState(entry: SharedTextureEntry): EntryPaintState {
  let state = ENTRY_PAINT_STATE.get(entry);
  if (!state) {
    state = { revision: 0, active: 0, idle: null, resolveIdle: null, dirty: false };
    ENTRY_PAINT_STATE.set(entry, state);
  }
  return state;
}

/**
 * The one paint-owner gate (2026-11-02 audit R5). Every writer of a published entry's canvases takes the entry here
 * first: the sync repaint, the memoized restore, the chunked repaint, the sync and chunked quality promotions and the
 * worker's promotion. The newest writer owns it; an older chunked writer checks ownsEntryPaint after each yield and
 * stops without writing again (its partial work leaves the entry dirty for the next sweep). Only the owner's completion
 * records its pattern and clears dirty.
 */
function takeEntryPaint(entry: SharedTextureEntry): EntryPaintToken {
  const state = entryPaintState(entry);
  state.revision++;
  state.dirty = true;
  if (state.active++ === 0) {
    state.idle = new Promise<void>((resolve) => { state.resolveIdle = resolve; });
  }
  return { state, revision: state.revision };
}

function ownsEntryPaint(token: EntryPaintToken): boolean {
  return token.state.revision === token.revision;
}

/** End a writer's claim; `completed` is the pattern it finished painting in full, or null for an aborted write. */
function releaseEntryPaint(entry: SharedTextureEntry, token: EntryPaintToken, completed: MaterialPatternId | null): void {
  const { state } = token;
  if (completed !== null && ownsEntryPaint(token)) {
    entry.patternId = completed;
    state.dirty = false;
  }
  if (--state.active !== 0) return;
  state.resolveIdle?.();
  state.idle = null;
  state.resolveIdle = null;
}

/** Whether the entry's canvases may hold part of a pattern its `patternId` does not name. */
function entryPaintDirty(entry: SharedTextureEntry): boolean {
  return ENTRY_PAINT_STATE.get(entry)?.dirty === true;
}

function pendingEntryRepaint(key: string): Promise<void> | null {
  const entry = TEX_CACHE.get(key);
  return entry ? ENTRY_PAINT_STATE.get(entry)?.idle ?? null : null;
}

/**
 * The bake seed of a texture cache key (`<specId>` or `<specId>::<pattern>`). The vehicle part hashes its schema-1
 * spelling (tankIdAliases.ts), so an id rename never repaints a hull; the cache key itself stays the live id.
 */
function textureSeedFor(key: string): number {
  const split = key.indexOf('::');
  const seedKey = split < 0 ? tankSeedId(key) : `${tankSeedId(key.slice(0, split))}${key.slice(split)}`;
  return 0x5eed ^ seedKey.split('').reduce((a, ch) => (a * 33 + ch.charCodeAt(0)) | 0, 7);
}

function sharedTextureIdentity(specId: string, selection: string | null = null): SharedTextureIdentity {
  if (selection == null || selection === STORED_CAMO_SELECTION) return { key: specId, patternId: resolveCamoPattern(specId), fixed: false };
  const patternId = resolveMultiplayerCamoPattern(specId, selection);
  return { key: `${specId}::${patternId}`, patternId, fixed: true };
}

// PERF (performance_budget r3): per-spec bake quality tiers. The generated
// set (2048² albedo + 2x 1024² data maps ≈ 35 MB with mips) is hero-grade
// texel density for a vehicle the camera orbits at 4-6 m — the final garage
// pedestal upgrade. Player previews use the next tier during battle entry;
// AI roster vehicles are viewed at
// 20-500 m where even a 512²/256² set exceeds their normal projected size, yet a
// full battle held 5-7 hero sets (scene texture estimate 666-685 MB vs the
// FROZEN 512 MB gate) and each boot-path bake burned 250-350 ms of 2048²
// canvas painting. The painters are all canvas.width-relative, so lower
// tiers retain the identical feature plan; if the player later selects a
// cached spec, bakeSharedCanvases repaints the SAME canvases in place at full
// size — live materials update through texture.needsUpdate, exactly like
// the camo repaint path below.
const QUALITY_SIZES: Readonly<Record<MaterialTextureQuality, { albedo: number; map: number }>> = {
  high: { albedo: ALBEDO_SIZE, map: MAP_SIZE },
  // Garage previews and authored close-up contracts retain the former AI
  // tier. Ordinary battle bots rarely exceed ~150 screen pixels, so their
  // backing maps use the lower tier below; 1024/512 there oversampled the
  // projection while making every roster build a visible long task.
  preview: { albedo: ALBEDO_SIZE / 2, map: MAP_SIZE / 2 },
  ai: { albedo: ALBEDO_SIZE / 4, map: MAP_SIZE / 4 },
  // World dressing bakes a live tank only long enough to collapse its posed
  // geometry into vertex-coloured static wreck meshes; none of these maps
  // ever render. wrecks.ts has requested `low` since its introduction, but
  // the missing tier silently fell through to hero 2048/1024. Keep the
  // painter contract with a tiny transient set; wrecks.ts discards every
  // texture after collapsing the posed model to vertex-coloured geometry.
  low: { albedo: 256, map: 128 },
};

export function normalizeMaterialTextureQuality<Value>(quality: Value): MaterialTextureQuality {
  return typeof quality === 'string' && Object.prototype.hasOwnProperty.call(QUALITY_SIZES, quality)
    ? quality as MaterialTextureQuality
    : 'high';
}

export function materialTextureDimensions<Value>(quality: Value): { albedo: number; map: number } {
  const sizes = QUALITY_SIZES[normalizeMaterialTextureQuality(quality)];
  return { albedo: sizes.albedo, map: sizes.map };
}

/** What a base bake paints into: a published entry, or a private draft of one (upgradeEntryChunked). */
type SharedPaintTarget = Pick<SharedTextureEntry,
  'spec' | 'seed' | 'patternId' | 'feats' | 'camoCanvas' | 'normalCanvas' | 'roughCanvas' | 'quality'>;

function bakeSharedCanvases(entry: SharedPaintTarget, quality: MaterialTextureQuality): void {
  const g = bakeSharedCanvasesSteps(entry, quality);
  let r = g.next();
  while (!r.done) r = g.next();
}

// perf-r4b (play-session 'Painting vehicles' rows): the one-call family bake
// was a 0.3-4.7 s painter atom behind the loading bar. The generator yields
// between painter stages so the pre-battle prebake path can breathe; the sync
// wrapper above drains it whole — every existing caller (acquire, hero
// upgrade) is byte-identical, same rng draw order.
function sharedMaterialPaintRequest(
  entry: Pick<SharedTextureEntry, 'spec' | 'seed' | 'patternId'>,
  quality: MaterialTextureQuality,
): MaterialBasePaintRequest {
  // Tier scale is applied at the one place every shared vehicle bake sizes
  // itself; burnt/ember/camo repaints all derive from these canvases.
  const szq = QUALITY_SIZES[normalizeMaterialTextureQuality(quality)];
  // Preserve extra texels only for the selected/close vehicle. Distant AI is
  // already authored at its own compact tier and remains on the stricter
  // world scale so a 14-tank entry does not multiply paint time or residency.
  const textureClass = quality === 'high' || quality === 'preview'
    ? 'vehicle' : 'world';
  const sz = {
    albedo: texSize(szq.albedo, textureClass),
    map: texSize(szq.map, textureClass),
  };
  const { spec, seed } = entry;
  // Welded-composite hulls draw no rivet/bolt rows.
  const vis = { ...resolveCamoVisual(spec, entry.patternId), modernWelds: isPostwarVehicleEra(spec.era) };
  return {
    visual: vis, seed, dimensions: sz,
    plateLines: vis.plateLines !== false && spec.visual.plateLines !== false,
    // Round 35: the first bake paints the pattern from the same hull-independent stream every later repaint uses,
    // so a shared preset lays out identically on every hull from the very first frame it is shown.
    camoStreamSeed: camoPatternStreamSeed(vis, camoPatternIdHash(entry.patternId)),
  };
}

function* bakeSharedCanvasesSteps(
  entry: SharedPaintTarget,
  quality: MaterialTextureQuality,
): Generator<void, void, void> {
  const request = sharedMaterialPaintRequest(entry, quality);
  yield* materialPainter.bakeBaseSteps(entry, request);
  // camo_spotting r4: per-patch paint response rides the pattern (see
  // paintPatchRoughness) — repainted with the albedo on pattern switches.
  paintPatchRoughness(entry.roughCanvas, entry.camoCanvas, request.visual);
  entry.quality = quality;
}

function acquireSharedTextures(
  spec: MaterialTankSpec,
  aniso: number,
  quality: MaterialTextureQuality = 'high',
  selection: string | null = null,
): SharedTextureEntry {
  const identity = sharedTextureIdentity(spec.id, selection);
  const { key } = identity;
  let entry = TEX_CACHE.get(key);
  if (!entry) {
    const { patternId } = identity;
    const seed = textureSeedFor(key);
    entry = {
      refs: 0,
      // CAMO PATTERN SECTION: kept so applyCamoPatterns() can repaint the
      // shared albedo in place (all live instances update through the texture).
      // paintable: per-instance solid-color materials (road-wheel dishes,
      // fittings) that must follow the scheme on repaint (r1: lime-green
      // wheels under winter whitewash).
      cacheKey: key, fixedPattern: identity.fixed, spec, seed, feats: null,
      patternId, paintable: new Set<PaintableRecord>(),
      quality,
      camoCanvas: makeCanvas(4, 4),
      normalCanvas: makeCanvas(4, 4),
      roughCanvas: makeCanvas(4, 4),
      trackCanvas: paintTrack(mulberry32(seed + 17)),
    };
    bakeSharedCanvases(entry, quality);
    entry.camoTex = canvasTex(entry.camoCanvas, { aniso, repeat: true });
    entry.normalTex = canvasTex(entry.normalCanvas, { srgb: false, aniso, repeat: true });
    entry.roughTex = canvasTex(entry.roughCanvas, { srgb: false, aniso, repeat: true });
    TEX_CACHE.set(key, entry);
  } else if (isMaterialTextureQualityUpgrade(entry.quality, quality)) {
    // In-place quality promotion when a closer presentation reuses an entry.
    upgradeEntry(entry, quality);
  }
  entry.refs++;
  return entry;
}

// camo r8 REPAINT BUG (audit finding: "tiger1 never repaints — hull kept the
// factory bake through every picker click while its wheels re-tinted"): the
// ai->high upgrade RESIZES the backing canvases (1024->2048 albedo,
// 512->1024 maps). The WebGL2 texture was allocated with IMMUTABLE storage
// (texStorage2D) at the old dimensions, so every post-resize needsUpdate
// re-upload fails silently (GL error, GPU keeps the stale bake) — the
// upgrade itself AND every later repaintEntry appeared to do nothing on any
// spec that had been AI-baked first (pedestal LRU heroes, staged bots).
// dispose() drops the GL object so the next bind re-allocates at the new
// size; the THREE.Texture object identity is untouched, so every live
// material keeps working.
const QUALITY_RANK: Readonly<Record<MaterialTextureQuality, number>> = { low: -1, ai: 0, preview: 1, high: 2 };
export function isMaterialTextureQualityUpgrade<Current, Requested>(current: Current, requested: Requested): boolean {
  return QUALITY_RANK[normalizeMaterialTextureQuality(requested)]
    > QUALITY_RANK[normalizeMaterialTextureQuality(current)];
}

// A garage Battle-intent warm can overlap the real transition by a few
// milliseconds (especially touchstart -> click). Keep one painter per shared
// texture identity so both callers join the same canvas work instead of
// racing duplicate 512/1024 px bakes on the main thread. A later higher-tier
// request re-enters after the first job settles and performs only the required
// in-place promotion.
const PREBAKE_PENDING = new Map<string, Promise<void>>();
function upgradeEntry(entry: SharedTextureEntry, quality: MaterialTextureQuality = 'high'): void {
  // a synchronous writer: it owns the entry for its whole bake, so a chunked repaint in flight stops at its next check
  const token = takeEntryPaint(entry);
  let completed: MaterialPatternId | null = null;
  try {
    bakeSharedCanvases(entry, quality);
    finalizeEntryResize(entry);
    completed = entry.patternId;
  } finally {
    releaseEntryPaint(entry, token, completed);
  }
}

/**
 * A chunked quality promotion of a published entry (2026-11-02 audit R5). It paints on private canvases between its
 * yields and installs them in one synchronous step under the paint owner, so the live canvases (and the GPU's
 * immutable storage) never hold a half-promoted bake and no repaint interleaves with its stages. A repaint that
 * landed another pattern while it painted sends it round again; a selection that keeps moving ends in one synchronous
 * promotion.
 */
async function upgradeEntryChunked(
  entry: SharedTextureEntry,
  quality: MaterialTextureQuality,
  run: (steps: Generator<void, void, void>) => Promise<void>,
): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (!isMaterialTextureQualityUpgrade(entry.quality, quality)) return;
    const draft: SharedPaintTarget = {
      spec: entry.spec, seed: entry.seed, patternId: entry.patternId, feats: null, quality: entry.quality,
      camoCanvas: makeCanvas(4, 4), normalCanvas: makeCanvas(4, 4), roughCanvas: makeCanvas(4, 4),
    };
    const drafts = [draft.camoCanvas, draft.normalCanvas, draft.roughCanvas];
    try {
      await run(bakeSharedCanvasesSteps(draft, quality));
      // promoted meanwhile (a synchronous acquire): nothing left to do
      if (!isMaterialTextureQualityUpgrade(entry.quality, quality)) return;
      // a repaint completed another pattern while this one painted: paint the promotion again for it
      if (entry.patternId !== draft.patternId) continue;
      const token = takeEntryPaint(entry);
      let completed: MaterialPatternId | null = null;
      try {
        for (const [live, painted] of [[entry.camoCanvas, draft.camoCanvas], [entry.normalCanvas, draft.normalCanvas],
          [entry.roughCanvas, draft.roughCanvas]] as const) {
          live.width = painted.width;
          live.height = painted.height;
          canvas2d(live).drawImage(painted, 0, 0);
        }
        entry.feats = draft.feats;
        entry.quality = quality;
        finalizeEntryResize(entry);
        completed = draft.patternId;
      } finally {
        releaseEntryPaint(entry, token, completed);
      }
      return;
    } finally {
      releaseWorkerPaintCanvases(drafts);
    }
  }
  if (isMaterialTextureQualityUpgrade(entry.quality, quality)) upgradeEntry(entry, quality);
}

/** Post-resize texture ritual shared by synchronous acquisition and chunked
 * prebake promotion (see the camo r8 immutable-storage note above). */
function finalizeEntryResize(entry: SharedTextureEntry): void {
  entry.camoTex?.dispose();
  entry.normalTex?.dispose();
  entry.roughTex?.dispose();
  if (entry.camoTex) entry.camoTex.needsUpdate = true;
  if (entry.normalTex) entry.normalTex.needsUpdate = true;
  if (entry.roughTex) entry.roughTex.needsUpdate = true;
  // burnt/ember derive from the albedo — rebuild lazily at next wreck
  if (entry.burntTex) { entry.burntTex.dispose(); entry.burntTex = null; }
  if (entry.emberTex) { entry.emberTex.dispose(); entry.emberTex = null; }
}

interface WorkerPaintDraft {
  camoCanvas: HTMLCanvasElement;
  normalCanvas: HTMLCanvasElement;
  roughCanvas: HTMLCanvasElement;
  pixels: { albedo: ImageData; normal: ImageData; roughness: ImageData };
}

function releaseWorkerPaintCanvases(canvases: readonly HTMLCanvasElement[]): void {
  for (const canvas of canvases) {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/** Keep the native Window-side downsampling: OffscreenCanvas's downsample can
 * differ by one byte, changing the subsequent discrete roughness classification.
 * Complete all of that work on private canvases before touching a live texture. */
function prepareWorkerPaintDraft(
  result: MaterialPainterResult,
  visual: MaterialVisual,
  readPatchedPixels: boolean,
): WorkerPaintDraft {
  const { albedo, map } = result.dimensions;
  const pixels = {
    albedo: new ImageData(result.albedo, albedo, albedo),
    normal: new ImageData(result.normal, map, map),
    roughness: new ImageData(result.roughness, map, map),
  };
  const owned: HTMLCanvasElement[] = [];
  const createOwned = (size: number): HTMLCanvasElement => {
    const canvas = makeCanvas(size, size);
    owned.push(canvas);
    return canvas;
  };
  try {
    const draft = {
      camoCanvas: createOwned(albedo), normalCanvas: createOwned(map),
      roughCanvas: createOwned(map), pixels,
    };
    canvas2d(draft.camoCanvas).putImageData(pixels.albedo, 0, 0);
    canvas2d(draft.normalCanvas).putImageData(pixels.normal, 0, 0);
    const rough = canvas2d(draft.roughCanvas);
    rough.putImageData(pixels.roughness, 0, 0);
    paintPatchRoughness(draft.roughCanvas, draft.camoCanvas, visual);
    // New entries adopt these private canvases directly. Only an in-place
    // promotion needs a CPU copy of the corrected roughness for its old canvas.
    if (readPatchedPixels) pixels.roughness = rough.getImageData(0, 0, map, map);
    return draft;
  } catch (error) {
    releaseWorkerPaintCanvases(owned);
    throw error;
  }
}

function commitWorkerPaintPromotion(
  entry: SharedTextureEntry,
  draft: WorkerPaintDraft,
  result: MaterialPainterResult,
  quality: MaterialTextureQuality,
): void {
  const pairs = [
    [entry.camoCanvas, draft.pixels.albedo],
    [entry.normalCanvas, draft.pixels.normal],
    [entry.roughCanvas, draft.pixels.roughness],
  ] as const;
  // No yield during installation. Materials keep the same THREE.Texture and
  // canvas identities; the immutable GPU storage is renewed only after all maps.
  const token = takeEntryPaint(entry);
  let completed: MaterialPatternId | null = null;
  try {
    for (const [canvas, pixels] of pairs) {
      canvas.width = pixels.width;
      canvas.height = pixels.height;
      canvas2d(canvas).putImageData(pixels, 0, 0);
    }
    entry.feats = result.features;
    entry.quality = quality;
    finalizeEntryResize(entry);
    completed = entry.patternId;
  } finally {
    releaseEntryPaint(entry, token, completed);
  }
}

interface WorkerPaintSnapshot {
  initial: SharedTextureEntry | undefined;
  source: Pick<SharedTextureEntry, 'spec' | 'seed' | 'patternId'>;
  revision: number;
  fingerprint: string;
  selectionFingerprint: string | null;
}

function workerPaintSnapshotCurrent(
  identity: SharedTextureIdentity,
  quality: MaterialTextureQuality,
  snapshot: WorkerPaintSnapshot,
): boolean {
  const current = TEX_CACHE.get(identity.key);
  const { initial, source, revision, fingerprint, selectionFingerprint } = snapshot;
  if (current !== initial) return false;
  if (current && (entryPaintState(current).active
      || entryPaintState(current).revision !== revision)) return false;
  if (JSON.stringify(sharedMaterialPaintRequest(source, quality)) !== fingerprint
      || (!identity.fixed && mutablePaintFingerprint(source, quality) !== selectionFingerprint)) return false;
  return !current || (current.patternId === source.patternId
    && current.spec === source.spec && current.seed === source.seed);
}

async function tryPrebakeSharedTexturesInWorker(
  spec: MaterialTankSpec,
  identity: SharedTextureIdentity,
  quality: MaterialTextureQuality,
  aniso: number,
  tick: BakeYield | null,
): Promise<boolean> {
  const { key, patternId } = identity;
  const initial = TEX_CACHE.get(key);
  if (initial && entryPaintState(initial).active) return false;
  if (initial && !isMaterialTextureQualityUpgrade(initial.quality, quality)) return true;
  const seed = initial?.seed
    ?? textureSeedFor(key);
  // Snapshot scalars rather than aliasing the live entry. Preserve the mutable
  // specId key/seed and its current pattern; the repaint owner uses a separate
  // pattern-keyed RNG stream and must not be folded into this base bake.
  const source = { spec: initial?.spec ?? spec, seed, patternId: initial?.patternId ?? patternId };
  const request = sharedMaterialPaintRequest(source, quality);
  const snapshot: WorkerPaintSnapshot = {
    initial, source, fingerprint: JSON.stringify(request),
    revision: initial ? entryPaintState(initial).revision : 0,
    selectionFingerprint: identity.fixed ? null : mutablePaintFingerprint(source, quality),
  };
  const result = await tryPaintMaterialBase({ ...request, identity: key });
  // A lease's drainTick records owner cancellation while allowing joined owners
  // to finish. A legacy caller's rejection exits before any live-map mutation.
  if (tick) await tick();
  if (!result) return false;
  if (!workerPaintSnapshotCurrent(identity, quality, snapshot)) return false;
  const current = TEX_CACHE.get(key);
  if (current && !isMaterialTextureQualityUpgrade(current.quality, quality)) return true;
  let draft: WorkerPaintDraft;
  try { draft = prepareWorkerPaintDraft(result, request.visual, current !== undefined); }
  catch { return false; } // Unsupported Canvas/ImageData stays on the original painter.
  let adopted = false;
  let unpublished: SharedTextureEntry | null = null;
  try {
    if (current) {
      commitWorkerPaintPromotion(current, draft, result, quality);
      return true;
    }
    const entry: SharedTextureEntry = {
      refs: 0, cacheKey: key, fixedPattern: identity.fixed, spec: source.spec,
      seed, patternId: source.patternId, feats: result.features,
      quality, paintable: new Set<PaintableRecord>(),
      camoCanvas: draft.camoCanvas, normalCanvas: draft.normalCanvas,
      roughCanvas: draft.roughCanvas, trackCanvas: paintTrack(mulberry32(seed + 17)),
    };
    unpublished = entry;
    entry.camoTex = canvasTex(entry.camoCanvas, { aniso, repeat: true });
    entry.normalTex = canvasTex(entry.normalCanvas, { srgb: false, aniso, repeat: true });
    entry.roughTex = canvasTex(entry.roughCanvas, { srgb: false, aniso, repeat: true });
    TEX_CACHE.set(key, entry);
    adopted = true;
    return true;
  } finally {
    if (!adopted) {
      unpublished?.camoTex?.dispose();
      unpublished?.normalTex?.dispose();
      unpublished?.roughTex?.dispose();
      if (unpublished) releaseWorkerPaintCanvases([unpublished.trackCanvas]);
      releaseWorkerPaintCanvases([draft.camoCanvas, draft.normalCanvas, draft.roughCanvas]);
    }
  }
}

function mutablePaintFingerprint(
  source: Pick<SharedTextureEntry, 'spec' | 'seed' | 'patternId'>,
  quality: MaterialTextureQuality,
): string {
  return JSON.stringify(sharedMaterialPaintRequest({
    ...source, patternId: resolveCamoPattern(source.spec.id),
  }, quality));
}

/**
 * perf-r4b: bake (or upgrade) a spec's shared texture entry BEFORE the visual
 * build acquires it, yielding between painter stages — the pre-battle
 * 'Painting vehicles' loop awaits this per roster tank so a 2048² family bake
 * stops being a 0.3-4.7 s atomic task under the loading bar. The subsequent
 * acquireSharedTextures call is then a pure cache hit. Refcounts unchanged
 * (a prebaked-but-never-acquired entry behaves exactly like a released one).
 * @param {object} spec TankSpec
 * @param {number} aniso engineCtx.anisotropy
 * @param {string} quality 'ai' | 'preview' | 'high' — must match what the build will ask
 * @param {?function(): (Promise<void>|void)} tick awaited between stages
 */
export function prebakeSharedTextures(
  specValue: RuntimeValue,
  aniso: number,
  requestedQuality: string = 'ai',
  tick: BakeYield | null = null,
  selection: string | null = null,
): Promise<void> {
  const spec = requireMaterialTankSpec(specValue);
  const quality = normalizeMaterialTextureQuality(requestedQuality);
  const identity = sharedTextureIdentity(spec.id, selection);
  const { key } = identity;
  const active = PREBAKE_PENDING.get(key);
  if (active) {
    return active.then(() => prebakeSharedTextures(
      spec, aniso, quality, tick, selection,
    ));
  }
  const pending = (async () => {
    // Ordinary solo warming uses the mutable specId cache, not a fixed lease.
    // Both paths retain their exact key/seed. Unsupported browsers still start
    // synchronously; PREBAKE_PENDING remains the sole coalescing/cache owner.
    if (canPaintMaterialBaseInWorker()
        && await tryPrebakeSharedTexturesInWorker(spec, identity, quality, aniso, tick)) return;
    // A rejected/stale worker must not fall straight into a legacy promotion
    // over a half-painted live entry. Repaint never joins PREBAKE_PENDING, so
    // this idle join cannot cycle back into our own task. Re-read after each
    // completion in case a newer sweep or cache owner took over meanwhile.
    let repaint = pendingEntryRepaint(key);
    while (repaint) {
      await repaint;
      if (tick) await tick();
      repaint = pendingEntryRepaint(key);
    }
    const run = async (g: Generator<void, void, void>): Promise<void> => {
      let r = g.next();
      while (!r.done) {
        if (tick) await tick();
        r = g.next();
      }
    };
    let entry = TEX_CACHE.get(key);
    if (entry) {
      // mirror acquire's only upgrade case; anything else is already adequate
      if (isMaterialTextureQualityUpgrade(entry.quality, quality)) await upgradeEntryChunked(entry, quality, run);
      return;
    }
    const { patternId } = identity.fixed ? identity : sharedTextureIdentity(spec.id);
    const seed = textureSeedFor(key);
    entry = {
      refs: 0,
      cacheKey: key, fixedPattern: identity.fixed, spec, seed, feats: null,
      patternId, paintable: new Set<PaintableRecord>(),
      quality,
      camoCanvas: makeCanvas(4, 4),
      normalCanvas: makeCanvas(4, 4),
      roughCanvas: makeCanvas(4, 4),
      trackCanvas: paintTrack(mulberry32(seed + 17)),
    };
    await run(bakeSharedCanvasesSteps(entry, quality));
    // A synchronous createTank() can acquire this key while the chunked
    // pre-bake is between painter stages (battlefield wreck construction and
    // roster preparation intentionally overlap). Never overwrite that live,
    // ref-counted cache entry with our detached draft. Upgrade the acquired
    // entry in place if needed; otherwise let the draft canvases be collected.
    const acquiredDuringBake = TEX_CACHE.get(key);
    if (acquiredDuringBake) {
      if (isMaterialTextureQualityUpgrade(acquiredDuringBake.quality, quality)) {
        await upgradeEntryChunked(acquiredDuringBake, quality, run);
      }
      return;
    }
    entry.camoTex = canvasTex(entry.camoCanvas, { aniso, repeat: true });
    entry.normalTex = canvasTex(entry.normalCanvas, { srgb: false, aniso, repeat: true });
    entry.roughTex = canvasTex(entry.roughCanvas, { srgb: false, aniso, repeat: true });
    TEX_CACHE.set(key, entry);
  })();
  const tracked = pending.finally(() => {
    if (PREBAKE_PENDING.get(key) === tracked) PREBAKE_PENDING.delete(key);
  });
  PREBAKE_PENDING.set(key, tracked);
  return tracked;
}

/**
 * Own an exact match texture identity before its visuals exist. Selection must
 * already be concrete: mutable Garage defaults and map-relative AUTO are not
 * lease identities. The caller cancels between completed tasks, then releases
 * after visual acquisition or drains/releases every successful lease on exit.
 * This owner's tick failures reject only after its painter finishes: aborting
 * halfway through an existing entry's promotion would leave live maps incomplete.
 * Joining a rejected legacy prebake still propagates that operation's failure.
 */
export async function acquireSharedTextureLease(
  specValue: RuntimeValue,
  aniso: number,
  quality: MaterialTextureQuality,
  selection: string,
  tick: BakeYield | null = null,
): Promise<SharedTextureLease> {
  const spec = requireMaterialTankSpec(specValue);
  if ((selection !== 'urban' && !isBuiltInCamoId(selection)) || selection === 'auto') {
    throw new TypeError('Shared texture leases require a concrete built-in camouflage');
  }
  const { key } = sharedTextureIdentity(spec.id, selection);
  TEXTURE_LEASE_PENDING.set(key, (TEXTURE_LEASE_PENDING.get(key) || 0) + 1);
  const outcome: { failure?: { error: RuntimeValue } } = {};
  const drainTick = tick ? async (): Promise<void> => {
    try { await tick(); }
    catch (error) { outcome.failure ??= { error }; }
  } : null;
  try {
    await prebakeSharedTextures(spec, aniso, quality, drainTick, selection);
    if (outcome.failure) throw outcome.failure.error;
    const entry = TEX_CACHE.get(key);
    if (!entry) throw new Error(`vehicle material lease ${key} has no texture entry`);
    entry.refs++;
    let released = false;
    return { release() {
      if (released) return;
      released = true;
      if (TEX_CACHE.get(key) === entry) releaseSharedTextures(entry);
    } };
  } finally {
    const remaining = (TEXTURE_LEASE_PENDING.get(key) || 1) - 1;
    if (remaining) TEXTURE_LEASE_PENDING.set(key, remaining);
    else {
      TEXTURE_LEASE_PENDING.delete(key);
      const entry = TEX_CACHE.get(key);
      if (entry && entry.refs <= 0) disposeSharedTextureEntry(entry);
    }
  }
}

/**
 * PERF (perf-budget handoff): pre-upload every cached spec's burnt/ember maps
 * so the first kill of a battle doesn't pay a texture-upload stall inside a
 * combat frame (probe measured a 125 ms frame at first blood). Call once at
 * boot after all tanks are built; ~100 MB of uploads amortized off-battle.
 * @param {THREE.WebGLRenderer} renderer
 */
export function warmWreckTextures(renderer: THREE.WebGLRenderer): void {
  for (const entry of TEX_CACHE.values()) {
    if (entry.burntTex) renderer.initTexture(entry.burntTex);
    if (entry.emberTex) renderer.initTexture(entry.emberTex);
  }
}

function disposeSharedTextureEntry(entry: SharedTextureEntry): void {
  entry.camoTex?.dispose();
  entry.normalTex?.dispose();
  entry.roughTex?.dispose();
  entry.burntTex?.dispose();
  entry.emberTex?.dispose();
  entry.kitTex?.dispose();
  TEX_CACHE.delete(entry.cacheKey);
}

function releaseSharedTextures(shared: SharedTextureEntry | null | undefined): void {
  const entry = shared && TEX_CACHE.get(shared.cacheKey);
  // (2026-11-02 audit R5) by identity: a late release of a disposed entry never decrements the new entry that re-created
  // its key (which disposed the live tank's textures and orphaned it from every later camo sweep)
  if (!entry || entry !== shared) return;
  if (--entry.refs <= 0 && !TEXTURE_LEASE_PENDING.has(entry.cacheKey)) disposeSharedTextureEntry(entry);
}

/**
 * Drop a texture-only speculative bake when it is no longer adjacent to the
 * garage selection. Live visuals own positive refs and are never affected.
 */
export function discardPrebakedSharedTextures(specId: string): boolean {
  const entry = TEX_CACHE.get(specId);
  if (!entry || entry.refs > 0 || TEXTURE_LEASE_PENDING.has(entry.cacheKey)) return false;
  disposeSharedTextureEntry(entry);
  return true;
}

/**
 * Charred variant of the shared camo albedo + a patchy ember emissive map,
 * built lazily and cached with the per-spec textures. The wreck keeps faint
 * camo/panel variation under heavy char with noise blotches and rising soot
 * streaks — never a flat clay color swap.
 * @param {object} entry TEX_CACHE entry @param {number} aniso
 */
function ensureBurntTextures(entry: SharedTextureEntry, aniso: number): void {
  const g = burntBakeSteps(entry, aniso);
  let r = g.next();
  while (!r.done) r = g.next();
}

/**
 * perf-r5: chunked burnt/ember prebake for one spec — the char bake is a
 * 150-900 ms painter atom that otherwise lands on the warm dance (or, for
 * drain-deadline stragglers, inside the COUNTDOWN). The warm pipeline
 * yield*s this per fielded family so each stage gets its own slice; the
 * kill-time ensureBurntTextures path then always hits the cache.
 * @param {string} specId @param {number} aniso
 */
export function* prebakeBurntSteps(
  specId: string,
  aniso: number,
  selection: string | null = null,
): Generator<void, void, void> {
  const entry = TEX_CACHE.get(sharedTextureIdentity(specId, selection).key);
  if (!entry || entry.burntTex) return;
  yield* burntBakeSteps(entry, aniso);
}

function* burntBakeSteps(entry: SharedTextureEntry, aniso: number): Generator<void, void, void> {
  if (entry.burntTex) return;
  const S = texSize(1024); // transient wreck treatment keeps the world-scale budget
  const cv = makeCanvas(S, S);
  const ctx = canvas2d(cv);
  ctx.drawImage(entry.camoCanvas, 0, 0, S, S);
  // char the paint toward scorched near-black, camo faintly readable under it
  // char levels lifted (multiply #5a5049 + 0.42 near-black overlay -> #7d7268
  // + 0.28): the old stack pushed the wreck albedo to ~0.06 and the hull read
  // as a light-swallowing pure-black silhouette within 2 s of the kill (r6).
  // The wreck must stay CHARRED but keep readable camo/panel structure and
  // catch sun/fire rim light.
  // effects_combat r5 (critic critical: "wreck albedo so dark it reads as a
  // black hole against sunlit grass — zero deck detail, no charred browns/
  // ash grays"): char stack lifted again (#6e645c*0.34 -> #877c70*0.22).
  // The wreck must read as charred UMBER/ASH steel in sunlight — the
  // turret/hull silhouettes have to separate tonally or the kill reads as
  // a turretless cutout.
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = '#877c70';
  ctx.fillRect(0, 0, S, S);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = 'rgba(28,25,21,0.22)';
  ctx.fillRect(0, 0, S, S);
  // r1 anti-terracotta: kill most of the CAMO HUE under the char — a tan/
  // desert scheme multiplied by the warm char stack rendered the whole
  // sunlit deck as uniform terracotta ("painted clay", destroy_2_5s/4s).
  // Burnt paint is carbon: desaturate hard toward soot grey, keeping the
  // value pattern; the rust/bare-metal accents below re-add local color.
  ctx.globalCompositeOperation = 'saturation';
  ctx.fillStyle = 'rgba(128,128,128,0.72)';
  ctx.fillRect(0, 0, S, S);
  ctx.globalCompositeOperation = 'source-over';
  yield; // char stack composited
  const rng = mulberry32((entry.seed ^ 0xb0217) >>> 0);
  // sooty blotches: char-black pockets and ash-grey burn-through patches
  for (let i = 0; i < 80; i++) {
    const x = rng() * S, y = rng() * S, r = (0.03 + rng() * 0.12) * S;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    if (rng() < 0.62) g.addColorStop(0, `rgba(12,10,9,${0.26 + rng() * 0.3})`);
    else g.addColorStop(0, `rgba(104,96,84,${0.08 + rng() * 0.15})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  yield; // soot blotches done
  // rising soot streaks (heat streaking up plates from hatches/seams)
  for (let i = 0; i < 52; i++) {
    const x = rng() * S;
    const y0 = rng() * S * 0.75;
    const len = (0.10 + rng() * 0.30) * S;
    const w = (0.005 + rng() * 0.020) * S;
    const g = ctx.createLinearGradient(x, y0 + len, x, y0);
    g.addColorStop(0, `rgba(8,7,6,${0.18 + rng() * 0.30})`);
    g.addColorStop(1, 'rgba(8,7,6,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - w / 2, y0, w, len);
  }
  // r1 scorched-steel variation (critique: wrecks read as featureless black
  // slabs): heat-rust bloom patches where the paint burned through, plus
  // short bright bare-metal scrape highlights along plate edges — the char
  // keeps readable material structure from every angle.
  // effects_combat r6 (critic minor: "wreck road wheels show salmon/pink
  // rims"): the warm rust blobs — multiplied by the burnt material's 1.5
  // color lift and lit by the warm sun/blast light — tone-mapped to salmon
  // on curved rims. Red channel dropped ~40% toward grey-brown scorch.
  for (let i = 0; i < 26; i++) {
    const x = rng() * S, y = rng() * S, r = (0.02 + rng() * 0.07) * S;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(84,58,38,${0.14 + rng() * 0.14})`);
    g.addColorStop(0.6, `rgba(66,48,32,${0.07 + rng() * 0.08})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 40; i++) {
    const x = rng() * S, y = rng() * S;
    const len = (0.015 + rng() * 0.05) * S;
    const horiz = rng() < 0.5;
    ctx.fillStyle = `rgba(148,142,130,${0.10 + rng() * 0.16})`;
    if (horiz) ctx.fillRect(x, y, len, 1 + rng() * 2);
    else ctx.fillRect(x, y, 1 + rng() * 2, len);
  }
  yield; // streaks/rust/scrapes painted
  entry.burntTex = canvasTex(cv, { aniso, repeat: true });
  yield; // burnt albedo uploaded-ready; ember canvas next
  // ember emissive mask: mostly black with a few soft hot pockets — the glow
  // reads as embers smoldering in seams, never a uniform lava dip
  const E = 256;
  const ec = makeCanvas(E, E);
  const ectx = canvas2d(ec);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, E, E);
  // 11 pockets (was 6) at varied radii/heat so the smolder reads as scattered
  // embers in seams — more variation kills the r6 "featureless black" hull
  // r5: pockets shrunk (14-54 px -> 8-28 px) and dimmed — under the wreck's
  // world-space triplanar sampling the old radii blew up into 0.5-1 m soft
  // red "spotlight" blobs at close range; embers must read as seams/pockets.
  for (let i = 0; i < 13; i++) {
    const x = rng() * E, y = rng() * E, r = 8 + rng() * 20;
    const g = ectx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,${118 + Math.floor(rng() * 60)},48,${0.26 + rng() * 0.32})`);
    g.addColorStop(0.5, 'rgba(140,36,8,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ectx.fillStyle = g;
    ectx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  entry.emberTex = canvasTex(ec, { aniso: 2, repeat: true });
}

// ===========================================================================
// CAMO PATTERN SECTION — per-tank paintable camo schemes (garage picker).
//
// Selection is persisted per tank id in localStorage ('cot.camo.<specId>'):
//   'factory' — the authored historical spec.visual (default)
//   'summer'  — 3-color NATO/olive summer
//   'desert'  — desert tan wash
//   'winter'  — whitewash over the factory paint
//   'digital' — nation-flavored digital/flecktarn
//   'auto'    — resolves per active battlefield biome (set via setCamoBiome)
//
// Patterns repaint the SHARED per-spec albedo canvas in place, so the garage
// pedestal, battle tanks, and any overlay consumer all update live without
// rebuilding geometry. A pattern grants the small concealment bonus (see
// src/sim/spotting.ts CAMO_PAINT_BONUS) only when it MATCHES the active
// battlefield biome — hasCamoPaint() below; AUTO always matches.
// ===========================================================================

// camo r8: the picker grew from 6 to 16 patterns. ORDER CONTRACT: the first
// six ids stay exactly as shipped — tools (spotting-check) click by index and
// players' persisted picks key by id. New ids append after 'digital', grouped
// by season family (green field / desert / winter / urban / style-only).
// camo r2 (expansion round): 16 -> 29. Same append-only contract — the r8
// block keeps its exact order, the r2 block appends after 'dazzle' grouped
// the same way (green field / desert / winter / urban / autumn / style-only).
const CAMO_LS_PREFIX = 'cot.camo.';
const CUSTOM_CAMO_LS_PREFIX = 'cot.camoCustom.v1.';
// 'urban' is an INTERNAL pattern id (gray digital) reachable only through
// AUTO biome resolution — a green flecktarn in a gray rubble city defeated
// the point of biome matching (r1). Direct picker selection keeps the
// nation-flavored green 'digital'.
// camo r8: the map roster grew to eight — every mapId resolves AUTO to the
// scheme that matches its dominant field: Amberford (autumn) wears the new
// autumn blotch, Saltmere Bay's green headlands stay summer (a parade of
// grey-blue AUTO bots on grass would defeat biome matching — naval is the
// deliberate coastal pick, see PATTERN_SEASON), hay-gold Tarkhan Steppe
// reads tan (desert family), Cinder Junction is industrial grey (urban).
// Unknown mapIds still fall back to verdant inside setCamoBiome.
// camo r2 (expansion round): each biome now carries a POOL of matching
// schemes and AUTO resolves to a per-spec deterministic pick (hash of
// specId+biome, see resolveCamoPattern) — an AUTO battle roster wears varied
// but always biome-appropriate paint instead of one parade scheme (the r5
// bot-biome-camo intent, extended). Element 0 stays the r8 canonical scheme.
// EVERY pool member must belong on its biome field — the coastal pool stays
// green-family for exactly the r8 reason above.
const BIOME_PATTERN: Readonly<Record<string, readonly ResolvedMaterialCamoPattern[]>> = {
  verdant: ['summer', 'flecktarn', 'amoeba', 'dpm', 'tigerstripe', 'merdc'],
  desert: ['desert', 'chocchip', 'digitaldesert', 'pinkdesert'],
  winter: ['winter', 'washworn', 'winterbands', 'merdcwinter'],
  urban: ['urban', 'urbanblock', 'berlin'],
  autumn: ['autumn', 'oakleaf'],
  coastal: ['summer', 'dpm', 'merdc'],
  steppe: ['desert', 'digitaldesert', 'chocchip'],
  railyard: ['urban', 'urbanblock', 'berlin'],
  moon: ['urban', 'urbanblock'],
  cliffbridge: ['summer', 'flecktarn', 'dpm'],
};
let activeBiome: string = 'verdant';

/** Persisted camo choice, or the first-party presentation default when unset. */
export function getCamoSelection(specId: string): MaterialPatternId {
  try {
    const v = localStorage.getItem(CAMO_LS_PREFIX + specId);
    if (v == null) return defaultCamoPatternId(specId);
    // The first Signature rollout persisted one tank-relative id. Migrate it
    // on read to the named reusable preset so returning players see the new
    // catalog selection without losing the colorway they chose.
    if (v === 'signature') return signatureCamoPatternId(specId) || 'factory';
    if (isBuiltInCamoId(v)) return v;
    if (v === CUSTOM_CAMO_ID && localStorage.getItem(CUSTOM_CAMO_LS_PREFIX + specId)) {
      return CUSTOM_CAMO_ID;
    }
    return 'factory';
  } catch (e) { return defaultCamoPatternId(specId); }
}

/** Persist a camo pattern selection for a tank. */
export function setCamoSelection(specId: string, patternId: string): void {
  if (!isBuiltInCamoId(patternId)) return;
  try { localStorage.setItem(CAMO_LS_PREFIX + specId, patternId); } catch (e) { /* private mode */ }
}

/** Device-local custom painter settings for one vehicle. */
export function getCustomCamoSelection(specId: string): CustomCamo {
  try {
    const value = JSON.parse(localStorage.getItem(CUSTOM_CAMO_LS_PREFIX + specId) || 'null');
    return normalizeCustomCamo(value);
  } catch (_) { return normalizeCustomCamo(); }
}

/** Save and activate a custom pattern. It is intentionally never match-safe. */
export function setCustomCamoSelection<Value>(specId: string, value: Value): CustomCamo {
  const next = normalizeCustomCamo(value);
  try {
    localStorage.setItem(CUSTOM_CAMO_LS_PREFIX + specId, JSON.stringify(next));
    localStorage.setItem(CAMO_LS_PREFIX + specId, CUSTOM_CAMO_ID);
  } catch (_) { /* private mode */ }
  return next;
}

/**
 * A battle seat that wears its vehicle's stored paint, custom paint included, as the page's own battle paints its tanks: a
 * sortie on the solo sim Worker names it for its seats (game/soloSimSortie.ts). A network seat's paint is a built-in id
 * every peer can draw (getMultiplayerCamoSelection); this one never leaves the page.
 */
export const STORED_CAMO_SELECTION = '@stored';

/** Public lobby/ranked selection; custom local paint degrades to Factory. */
export function getMultiplayerCamoSelection(specId: string): CamoPatternId {
  return networkCamoId(getCamoSelection(specId));
}

// BOT BIOME CAMO (camo_spotting r5): runtime per-spec pattern overrides.
// AI roster tanks kept factory green on snow/dunes while the player's AUTO
// paint matched the biome — fields of parade-green bots flagged the maps as
// artificial (critic minor). state.ts setupBattle rolls a per-battle chance
// per NON-PLAYER participant and points its spec here (usually at 'auto',
// which tracks the active biome); the garage picker and localStorage are
// untouched, so the player's own selections never see these. The player's
// spec is never overridden — setupBattle only rolls for bots, and a spec id
// appears at most once per battle (entities are keyed by spec id).
const CAMO_OVERRIDE = new Map<string, MaterialPatternId>(); // specId -> patternId ('auto' allowed)
export function setCamoOverride(specId: string, patternId: string | null): void {
  if (patternId == null) { CAMO_OVERRIDE.delete(specId); return; }
  if (isBuiltInCamoId(patternId) || patternId === 'urban') {
    CAMO_OVERRIDE.set(specId, patternId);
  }
}
export function clearCamoOverrides() { CAMO_OVERRIDE.clear(); }

/** Point 'auto' selections at a battlefield biome (call before a battle). */
export function setCamoBiome(mapId: string): void {
  activeBiome = BIOME_PATTERN[mapId] ? mapId : 'verdant';
}

/** Concrete pattern id for a tank right now ('auto' resolved per biome). */
function resolveCamoPattern(specId: string): MaterialPatternId {
  return resolveSelectionPattern(specId, CAMO_OVERRIDE.get(specId) || getCamoSelection(specId));
}

/** Concrete pattern id for one selection on a tank: its custom paint, the biome's pick for 'auto', or the pattern. */
function resolveSelectionPattern(specId: string, sel: string): MaterialPatternId {
  if (sel === CUSTOM_CAMO_ID) return customCamoPatternId(getCustomCamoSelection(specId));
  if (sel !== 'auto') return sel;
  // camo r2: deterministic per-(spec, biome) pick from the biome pool — the
  // same tank always resolves the same scheme on the same map (garage AUTO
  // preview, battle paint and repaint caching all agree), while a roster of
  // AUTO tanks fans out across the pool.
  const pool = BIOME_PATTERN[activeBiome];
  let h = 0;
  const key = `${tankSeedId(specId)}:${activeBiome}`; // schema-1 spelling: a rename keeps the AUTO pick
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return pool[(h >>> 0) % pool.length];
}

/** Resolve trusted match material input without local storage. The internal
 * urban painter is a concrete AUTO result, not an addition to the wire allowlist. */
export function resolveMultiplayerCamoPattern<Value>(
  specId: string,
  selection: Value,
  mapId: string = activeBiome,
): ResolvedMaterialCamoPattern {
  const safe = selection === 'urban' ? 'urban' : networkCamoId(selection);
  if (safe !== 'auto') return safe;
  const biome = Object.prototype.hasOwnProperty.call(BIOME_PATTERN, mapId) ? mapId : 'verdant';
  const pool = BIOME_PATTERN[biome];
  let h = 0;
  const key = `${tankSeedId(specId)}:${biome}`; // schema-1 spelling: a rename keeps the AUTO pick
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return pool[(h >>> 0) % pool.length];
}

// camo r8: season tags per pattern (WoT model — the paint bonus needs the
// camo SEASON to match the map biome, not the exact auto pattern). For the
// original six this is behavior-identical to the old `pat ===
// BIOME_PATTERN[activeBiome]` check (summer<->verdant, desert<->desert,
// winter<->winter, internal urban<->urban; digital never matched and still
// never does). New schemes join the family their palette belongs to, so a
// hand-picked MERDC earns the bonus on grass exactly like 'summer' does,
// desert-family paints earn on the hay-gold steppe, urban paints in the
// railyard, and 'naval' has its niche on the coastal map. Style-only schemes
// (digital, dazzle, splinter, ambushdot — dun/grey paints with no clear
// biome) never qualify, like 'digital' always behaved.
const PATTERN_SEASON: Readonly<Record<string, readonly string[]>> = {
  summer: ['verdant', 'coastal'], merdc: ['verdant', 'coastal'], tropic: ['verdant'],
  desert: ['desert', 'steppe'], pinkdesert: ['desert', 'steppe'],
  winter: ['winter'], washworn: ['winter'],
  urban: ['urban', 'railyard'], urbanblock: ['urban', 'railyard'],
  autumn: ['autumn'], naval: ['coastal'],
  // camo r2 expansion — each new scheme joins its palette's family (the r8
  // rule). hexfield/midnight are style-only (no clear biome) and never
  // qualify, exactly like digital/dazzle/splinter/ambushdot.
  flecktarn: ['verdant'], amoeba: ['verdant'], dpm: ['verdant', 'coastal'],
  tigerstripe: ['verdant'], m90: ['verdant'],
  chocchip: ['desert', 'steppe'], digitaldesert: ['desert', 'steppe'],
  merdcwinter: ['winter'], winterbands: ['winter'],
  berlin: ['urban', 'railyard'], oakleaf: ['autumn'],
};

/**
 * True when the tank's resolved pattern MATCHES the active battlefield biome
 * (spotting camo paint bonus — state.ts getCamoBonus consumes this).
 * camo_spotting r3: WoT grants the paint bonus only when the camo season
 * matches the map type — that is what makes AUTO strategically meaningful.
 * AUTO always qualifies: it resolves to a member of the
 * BIOME_PATTERN[activeBiome] pool, and the second clause below grants pool
 * members on their own biome even where the biome is not in the pattern's
 * season list (a green-grass coastal map auto-resolves inside the green
 * pool; the pick must still earn its +3.5%).
 * A mismatched manual pick (winter paint on the desert map) still repaints
 * the tank but earns no concealment bonus. Factory preserves any seasonal
 * benefit the vehicle's stock recipe already had.
 */
export function hasCamoPaint(specId: string): boolean {
  const selection = resolveCamoPattern(specId);
  const pat = selection === 'factory' ? stockCamoPatternIdFor(specId) || selection : selection;
  if (pat === 'factory') return false;
  // second clause: pool membership (camo r2 — BIOME_PATTERN rows are pools
  // now). AUTO always resolves to a pool member, so AUTO always qualifies;
  // a hand-picked pool scheme earns on its own biome the same way.
  const pool: readonly string[] = BIOME_PATTERN[activeBiome] || [];
  return (PATTERN_SEASON[pat] || []).includes(activeBiome)
    || pool.includes(pat);
}

function applySharedCamoVisual(
  authored: MaterialVisual,
  patternId: MaterialPatternId,
): MaterialVisual | null {
  const preset = sharedCamoPreset(patternId);
  if (!preset) return null;
  const recipe = preset.visual;
  // Reset every pattern-morphology knob as well as the visible palette. A
  // reusable preset must look the same on an Abrams and a T-90 instead of
  // accidentally inheriting either builder's authored patch density.
  return {
    ...authored,
    scheme: recipe.scheme,
    base: recipe.base,
    weather: recipe.weather,
    patches: [...recipe.patches],
    camoScale: recipe.camoScale,
    patchK: recipe.patchK,
    digitalCellK: recipe.digitalCellK,
    solidWeatheringIntensity: recipe.solidWeatheringIntensity,
    bandAngle: undefined,
    blackK: undefined,
    rainK: undefined,
    catalogPattern: fleetCamoArtId(recipe.scheme),
  };
}

/** The try-on's albedo carries no plate features: the worn normal map it keeps draws the panel lines, welds and bolts. */
const TRY_ON_FEATURES: PlateFeatures = Object.freeze({ hLines: [], vLines: [], rings: [], chips: [], streaks: [] }) as PlateFeatures;

/**
 * The camo try-on (INTERACTION-REDESIGN B: hovering a paint tries it on the Garage tank): `selection` painted as the
 * hull whose albedo is `texture` would wear it (its recipe and pattern stream, the picker swatch's own tile), into a
 * canvas the caller owns and sizes. A 256 px tile paints in about the 4.5 ms of a picker swatch (camoSwatchPainter.ts;
 * the hull's plate features tripled it, and the worn normal map shows them anyway). False when `texture` is no
 * repaintable albedo the cache holds.
 */
export function paintCamoTryOn(texture: THREE.Texture, selection: string, canvas: HTMLCanvasElement): boolean {
  let entry: SharedTextureEntry | null = null;
  for (const candidate of TEX_CACHE.values()) if (candidate.camoTex === texture) { entry = candidate; break; }
  if (!entry || entry.fixedPattern) return false;
  const patternId = resolveSelectionPattern(entry.spec.id, selection);
  const visual = { ...patternVisual(entry.spec, patternId), modernWelds: isPostwarVehicleEra(entry.spec.era) };
  const stream = camoPatternStreamSeed(visual, camoPatternIdHash(patternId));
  // the pattern stream seeds the paint, never the hull's texture seed (camoPatternSeed.selftest pins every call's form)
  paintCamo(canvas, visual, mulberry32(camoPatternStreamSeed(visual, camoPatternIdHash(patternId))), TRY_ON_FEATURES, stream);
  exposureTrim(canvas);
  return true;
}

/** Round 32: the noise stream a camo pattern paints with — keyed by the visible recipe and the pattern id, never the
 * hull, so a shared preset lays out identically on every vehicle and re-bakes are byte-comparable. */
export function camoPatternIdHash(patternId: string): number {
  let h = 0;
  for (const ch of patternId) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return h;
}

export function camoPatternStreamSeed(visual: MaterialVisual, patternHash: number): number {
  const recipe = `${visual.scheme || 'solid'}|${visual.base}|${visual.weather}|${(visual.patches || []).join(',')}|${visual.camoScale ?? ''}`;
  let h = 0x2c1b3c6d ^ (visual.patternSeedId ? camoPatternIdHash(visual.patternSeedId) : patternHash | 0);
  for (const ch of recipe) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return h >>> 0;
}

function factoryVisual(spec: MaterialTankSpec, authored: MaterialVisual): MaterialVisual {
  const patternId = stockCamoPatternIdFor(spec.id, spec.nation, spec.era);
  return patternId ? { ...patternVisual(spec, patternId), patternSeedId: patternId }
    : { ...authored, catalogPattern: fleetCamoArtId(authored.scheme) };
}

const NEUTRAL_PATTERN_MORPHOLOGY: Readonly<Pick<MaterialVisual,
  'camoScale' | 'patchK' | 'digitalCellK' | 'solidWeatheringIntensity' | 'bandAngle' | 'blackK' | 'rainK'>> = Object.freeze({
  camoScale: undefined, patchK: undefined, digitalCellK: undefined, solidWeatheringIntensity: undefined,
  bandAngle: undefined, blackK: undefined, rainK: undefined,
});

function patternVisual(spec: MaterialTankSpec, patternId: MaterialPatternId): MaterialVisual {
  const v = spec.visual || { base: '#5a6b46', weather: '#6f7d55', scheme: 'solid', patches: [] };
  const custom = parseCustomCamoPatternId(patternId);
  if (custom) {
    const base = hexToRgb(custom.base);
    const weather = scale3(base, 1.10).map((channel) => Math.min(255, channel));
    const scheme = custom.style === 'blotch' ? 'nato' : custom.style;
    return {
      ...v,
      scheme,
      base: custom.base,
      weather: `#${weather.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`,
      patches: [custom.colorA, custom.colorB],
      // Higher repeat means smaller, more frequent shapes on the hull.
      camoScale: 0.72 - (custom.repeat / 100) * 0.47,
      patternRepeat: custom.repeat,
      drawStrokes: custom.strokes,
      drawRepeatX: custom.repeatX,
      drawRepeatY: custom.repeatY,
      drawRotation: custom.rotation,
      drawMirror: custom.mirror,
    };
  }
  const shared = applySharedCamoVisual(v, patternId);
  if (shared) return shared;
  if (patternId === 'signature') {
    if (!hasSignatureCamo(spec.id)) return factoryVisual(spec, v);
    const signatureId = signatureCamoPatternId(spec.id);
    return signatureId ? applySharedCamoVisual(v, signatureId) || v : v;
  }
  if (patternId === 'factory') {
    return factoryVisual(spec, v);
  }
  let o: Partial<MaterialVisual> | null = null;
  const selectCorePattern = (): void => {
    if (patternId === 'summer') {
    // brown dropped toward NATO chocolate — '#54402e' flared orange under
    // the warm garage key (r7); r8 pulls it further off red ('#4c3a2a' still
    // leaned warm on the WW2 Dunkelgelb hulls next to Hinterhalt references)
    // r1: black patch albedo floor lifted #26291f -> #2e2e2e — the old tone
    // clipped to unlit pure black under any key (critic: "NATO black patches
    // clip to pure black with zero material response").
    // camo_spotting r3: red-brown desaturated/cooled another step ('#46392b'
    // sat 0.39 drifted pinkish/salmon on WWII turrets under the warm garage
    // key — t34_85 summer turret critique); '#423a30' keeps the earth-brown
    // read at sat ~0.27 without the red flare.
    // camo_spotting r4 (critic: T-34-85 'summer' "reads as faded/winterized
    // MERDC rather than a Soviet summer scheme where 4BO green should
    // dominate"): USSR/Russia vehicles get a 4BO-dominant summer — green
    // field base with a darker green shadow tone and one muted earth accent
    // (the NATO black chip is a Western signature). Other nations keep the
    // NATO 3-color, pulled a half-step deeper with the m1a1_abrams_hc factory greens.
    // camo_spotting r6 (critic: m1a1_abrams_hc summer "reads monotone olive at mid
    // distance, black component underweighted"): black '#2e2e2e'->'#292929'
    // and brown '#423a30'->'#3e352a' — one value step down each so both
    // pattern tones separate from the green base at 50-150 m. Still well off
    // the '#26291f' floor that clipped to unlit pure black (r1); the m1a1_abrams_hc's
    // Keep the Tiger's already-good summer patch geometry unchanged.
    if (spec.nation === 'USSR' || spec.nation === 'Russia') {
      o = { scheme: 'nato', base: '#4a5638', weather: '#556042', patches: ['#333d2a', '#4a3f2e'] };
    } else {
      o = { scheme: 'nato', base: '#49543e', weather: '#545f47', patches: ['#292929', '#3e352a'] };
    }
  } else if (patternId === 'desert') {
    // 3-tone hard-edged desert geometry (scheme 'desert' in paintCamo):
    // patches = [dark shadow tan, mid earth, pale sand highlight].
    // Widened lightness split (r6: the old tones mipped to a uniform tan
    // wash at garage distance — the geometry has to survive at 12 m).
    // r9: highlight pulled down '#e4d3a8' -> '#d3bf92' — under the warm
    // garage key the old chip blew out toward pure white on tiger1/strv103/
    // m1a1_abrams_hc and the scheme read as high-contrast "chocolate chip" dazzle
    // (coverage is also trimmed ~25% in the desert painter above).
    // camo_spotting r6 (critic: m1a1_abrams_hc desert "near-white cream blobs against
    // mid-brown ... read as dazzle/giraffe patches rather than a low-contrast
    // military desert scheme"): the AUTHORED ladder is now the ON-TEXTURE
    // ladder — the painter's darkHC 0.74x push and paleHC white lift are
    // retired (they widened the delta the palette had just been tuned to).
    // pale '#d3bf92'->'#cbb489' (sand, not cream) and dark '#6b5136'->
    // '#7a5f43' land an even ~26-step luma ladder (100/126/151/182): the
    // pale-vs-dark delta drops ~39% to Sinai-scheme territory while all four
    // tones still separate at garage distance.
    o = { scheme: 'desert', base: '#b09466', weather: '#c4ad7d', patches: ['#7a5f43', '#947c52', '#cbb489'] };
  } else if (patternId === 'winter') {
    // r8: base dropped off near-white — '#c4c8bf' blew out to a featureless
    // white mass under the garage key (r7 winter critique); a worn grey-green
    // whitewash keeps panel definition and stays inside matte-paint range.
    // r10 (critic: winter still blew out to unlit near-white on the M1A2):
    // base clamped into the ~0.62 dirty-whitewash band — real winter wash is
    // chalky grey over dark paint, never near-white; the painter adds worn
    // base bleed + ochre grime (see the winter scheme in paintCamo).
    // camo_spotting r5 (critic MAJOR: the wash was authored WARM — '#9ba18f'
    // is a green-yellow grey that the warm garage key pushed to cream/tan,
    // and the AUTO T-90M read ivory against the cool blue snow): base and
    // weather cooled ~15-20 units toward neutral/blue-grey at the SAME luma
    // (#9ba18f -> #99a1a2, B +19 / R −2), so under a warm key the wash lands
    // on neutral chalk-white and on the winter field it sits inside the
    // snow's cool cast. The painter's stroke/grime tones cool with it.
    o = { scheme: 'winter', base: '#99a1a2', weather: '#7b8384', patches: [v.base || '#4b5320'] };
  } else if (patternId === 'urban') {
    // biome-resolved only (see BIOME_PATTERN): urban gray 3-tone.
    // History: r7 found pure concrete gray alien on the green approach
    // fields, r4 pulled it toward moss — and the r5 critic showed the moss
    // hybrid GRADES OUT TO OLIVE under the town map's warm/green grade (a
    // player T-90M turret crop read near-identical to 'summer', defeating
    // the biome-specific scheme). The palette is now TRUE NEUTRAL GRAY:
    // green-channel bias killed (|G−B| <= 3 on every tone vs 12-21 before)
    // and the luminance ladder widened (dark 56 / base 95 / light 133) so
    // the scheme still separates from summer after the map grade pushes it
    // warm. The opening-meadow mismatch is accepted — an urban scheme's job
    // is the town core, and AUTO's +3.5% is a sim bonus, not a promise the
    // paint works on grass.
    o = { scheme: 'nato', base: '#5d605e', weather: '#6a6d6a', patches: ['#36383a', '#838685'] };
  } else if (patternId === 'digital') {
    const nation = spec.nation;
    if (nation === 'Germany') {
      // r9: brown pulled toward RAL 8031 — '#6b5136' flared orange under the
      // warm garage key (giraffe-dot critique rode partly on the color).
      o = { scheme: 'fleck', base: '#57604a', weather: '#616a53', patches: ['#39492f', '#584a39', '#2b2d26'] };
    } else if (nation === 'USSR' || nation === 'Russia') {
      // three tones (dark, muted khaki, mid-green) so the digital field reads
      // as camouflage rather than sparse tan stickers on flat green (r6).
      // r7: khaki + sage pulled darker — the old #8a7f5a/#55624a pair rendered
      // as minty pastel confetti under the garage key light.
      // r8 legibility: the r7 ladder collapsed at pedestal distance — '#485541'
      // was near-identical to the '#3f5138' base and the khaki too muted, so
      // the T-90M read as flat green with rust speckle. Tones re-spread
      // (near-black / light khaki / light-mid green) + digitalCellK doubles
      // the cell lattice so 2-3 distinct blocks read per hull panel at 12 m.
      o = { scheme: 'digital', base: '#3f5138', weather: '#47593f',
        patches: ['#262a20', '#7d7355', '#54683f'], digitalCellK: 2.2 };
    } else {
      o = { scheme: 'digital', base: '#4a5442', weather: '#525c49', patches: ['#333d30', '#79806a', '#23261f'] };
    }
    }
  };
  selectCorePattern();

  const selectFieldPattern = (): void => {
    if (patternId === 'merdc') {
    // MERDC US 4-color (Summer Verdant table): forest-green field + light
    // green second dominant, sand + black accents. Light green kept muted
    // ('#5f6a4c' family — the calibrated factory-patch value from the m1a1_abrams_hc
    // work) so the warm garage key can't push it minty; sand sits a step
    // under the desert mid so it reads accent, never highlight bloom.
    o = { scheme: 'merdc', base: '#44513a', weather: '#4e5b41',
      patches: ['#5f6a4c', '#8f8259', '#2b2e28'] };
  } else if (patternId === 'tropic') {
    // Deep jungle blotch: two greens darker than every 'summer' tone plus a
    // rotted-earth accent — the darkest green family in the picker so it
    // separates from summer/merdc at a glance.
    o = { scheme: 'blotch', base: '#3d4a33', weather: '#46543a',
      patches: ['#262f1e', '#535f3c', '#3a3126'] };
  } else if (patternId === 'autumn') {
    // Autumn foliage blotch (pre-staged for the autumn map): faded tan-olive
    // field with rust + olive-brown masses — the only warm-green/orange
    // ladder in the set. Rust kept at '#6e4527' (well under the '#7a4a35'
    // Rotbraun that flared orange in r7) so the warm key reads leaf-brown.
    o = { scheme: 'blotch', base: '#6f6242', weather: '#7c6f4b',
      patches: ['#6e4527', '#4c482e', '#33291d'] };
  } else if (patternId === 'urbanblock') {
    // Selectable urban geometry (Berlin-brigade blocks) — distinct from the
    // AUTO-only 'urban' nato-grey: TRUE NEUTRAL greys (|G-B|<=3, the r5
    // urban lesson — green bias grades to olive under the town map's warm
    // grade) on an architectural rectangle field.
    o = { scheme: 'blocks', base: '#6e716f', weather: '#787b79',
      patches: ['#494c4b', '#8b8d8b', '#303233'] };
  } else if (patternId === 'washworn') {
    // Field whitewash, heavily worn — the campaign-weary sibling of
    // 'winter' (which reads as a maintained wash). Base a step dirtier than
    // winter's '#99a1a2' at the same cool cast (the r5 warm-drift lesson);
    // patches[0] carries the factory paint that shows through, same
    // contract as 'winter'.
    o = { scheme: 'washworn', base: '#8f9694', weather: '#767d7c',
      patches: [v.base || '#4b5320'] };
  } else if (patternId === 'pinkdesert') {
    // British desert pink (Caunter-family): stone-pink base under parallel
    // slate blue-grey + dark earth diagonals. Pink kept at sat ~0.25 so the
    // warm key lands on dusty stone, not salmon (the r3 salmon lesson).
    o = { scheme: 'caunter', base: '#b09989', weather: '#bba496',
      patches: ['#727a79', '#5d574c'] };
  } else if (patternId === 'splinter') {
    // WWII German Splittertarn: green + red-brown hard wedges over tan.
    // Tones ride the calibrated Hinterhalt family (olivgruen '#4c5a3c'
    // cousin, Rotbraun kept chocolate-dark per the tiger1 r8 lesson).
    o = { scheme: 'splinter', base: '#9c8a5f', weather: '#a89468',
      patches: ['#49573a', '#54372a'] };
  } else if (patternId === 'ambushdot') {
    // Hinterhalt-Tarnung as a PICKER choice (the ambush painter was
    // factory-only on panther_g/tiger1 until now): Dunkelgelb field, RAL
    // 6003/8017 patches — the calibrated panther_g values verbatim.
    o = { scheme: 'ambush', base: '#a08b5e', weather: '#8f7c52',
      patches: ['#5d6334', '#553826'] };
  } else if (patternId === 'naval') {
    // Coastal/naval grey-blue: the 'stripes' sprayed-band painter pinned
    // HORIZONTAL (bandAngle 0.06 ~ sea-line waves) in two blue-greys over
    // mid grey-blue. The only cool-blue family in the picker.
    o = { scheme: 'stripes', base: '#5d666d', weather: '#67707a',
      patches: ['#39434d', '#7d868e'], bandAngle: 0.06 };
  } else if (patternId === 'dazzle') {
    // Angular high-contrast dazzle: near-black / pale grey / slate wedges.
    // Pale chip '#b4bac0' (~luma 183) stays under the 198 composite ceiling
    // and inside the matte band after the 0.86 exposure trim.
    o = { scheme: 'dazzle', base: '#667077', weather: '#5d666d',
      patches: ['#2b2e32', '#b4bac0', '#46525f'] };
    }
  };
  if (!o) selectFieldPattern();

  const selectTacticalPattern = (): void => {
    if (patternId === 'flecktarn') {
    // camo r2: universal German spot-cluster dapple (the 'fleck' painter was
    // Germany-only through 'digital' until now). Tones sit half a step off
    // the German digital palette — RAL-B-variant field green a touch darker
    // — so a German tank owning both still reads two distinct paints.
    // Brown obeys the RAL 8031 warm-key lesson (sat ~0.25, never orange).
    o = { scheme: 'fleck', base: '#525a45', weather: '#5c644e',
      patches: ['#36452c', '#594b3b', '#2a2d25'] };
  } else if (patternId === 'amoeba') {
    // camo r2: Soviet WW2 kumovka — huge rounded black-green amoebas + a
    // sparse ochre accent over 4BO (the calibrated USSR-summer green family,
    // so the base coat sits exactly where Soviet factory paint already
    // renders well under the garage key).
    o = { scheme: 'amoeba', base: '#4a5638', weather: '#535f41',
      patches: ['#2e3325', '#655a35'] };
  } else if (patternId === 'dpm') {
    // camo r2: UK brush-stroke DPM — green/brown/black strokes over khaki.
    // Brown '#4f3d2c' keeps sat ~0.28 (the r3 salmon lesson); black rides
    // the '#2e2e2e'-family floor so it never clips unlit (r1 lesson).
    o = { scheme: 'brush', base: '#7d7350', weather: '#877d59',
      patches: ['#4c5738', '#4f3d2c', '#2c2e28'] };
  } else if (patternId === 'tigerstripe') {
    // camo r2: SEA gunship tiger stripe — near-black claws + pale khaki
    // interstripes over mid olive. Dark stripe '#272b22' stays a step above
    // the pure-black clip floor; pale '#6c7050' is the calibrated muted
    // khaki family (never minty under the warm key).
    o = { scheme: 'tigerstripe', base: '#4d5340', weather: '#575d47',
      patches: ['#272b22', '#6c7050', '#3b4530'] };
  } else if (patternId === 'm90') {
    // camo r2: Nordic M90-family splinter — the interlocking hard-wedge
    // painter with rainK 0 (no Regenstreifen) and LARGER fields (patchK),
    // in cool Nordic greens: light-green wedges + deep green + cold
    // black-grey over the mid field. The K2/Strv hard-edge crowd.
    o = { scheme: 'splinter', base: '#47523c', weather: '#505b44',
      patches: ['#2b3728', '#26292b', '#5d6852'], rainK: 0, patchK: 1.3 };
  } else if (patternId === 'chocchip') {
    // camo r2: US 6-color desert. Base/bands stay in the calibrated desert
    // tan family; the cookie pale '#c3c7c6' (~luma 197) holds under the 198
    // composite ceiling and lands matte after the 0.86 exposure trim; chips
    // ride the '#2e2e2e'-family black floor, slightly warm.
    o = { scheme: 'chip6', base: '#b39c72', weather: '#c1ab80',
      patches: ['#8a6f4e', '#c7b68c', '#c3c7c6', '#33342f'] };
  } else if (patternId === 'digitaldesert') {
    // camo r2: tan digital (MARPAT-desert counterpart of the green
    // 'digital'). Three-stop tan ladder ~26 luma steps apart (the desert r6
    // even-ladder rule) so the pixel field survives mipping at 12 m without
    // reading as dazzle; same two-scale painter as 'digital'.
    o = { scheme: 'digital', base: '#a8905f', weather: '#b59d6d',
      patches: ['#c6b487', '#7a6041', '#57503f'], digitalCellK: 1.5 };
  } else if (patternId === 'merdcwinter') {
    // camo r2: MERDC Winter Verdant — the 'merdc' two-dominant painter with
    // whitewash carrying the base half and forest green the patch half,
    // sand + black accents. Wash tones sit in winter's cooled neutral band
    // (the r5 warm-drift lesson): '#939a9b' is a step dirtier than winter's
    // '#99a1a2' at the same cool cast.
    o = { scheme: 'merdc', base: '#939a9b', weather: '#7d8486',
      patches: ['#46523e', '#8b7f5c', '#2c2f2a'] };
  } else if (patternId === 'winterbands') {
    // camo r2: field-expedient whitewash BANDS sprayed over the factory
    // green — the streak variant between 'winter' (full maintained wash)
    // and 'washworn' (scrubbed-off wash): broad cool-white sprayed bands
    // with the green showing between. Wash tones cool/neutral (r5 lesson);
    // base is the calibrated NATO-green family so the exposed paint reads
    // like the fleet's own.
    o = { scheme: 'stripes', base: '#43503a', weather: '#4b5842',
      patches: ['#a8adad', '#909698'] };
  } else if (patternId === 'berlin') {
    // camo r2: Berlin Brigade urban blocks — the architectural rectangle
    // painter in the TRUE-COOL ladder: white / blue-grey / mid grey over
    // light grey. The white '#c0c4c7' (~luma 195) holds under the 198
    // ceiling; the blue-grey may bias B>G (the r5 urban lesson only bans
    // GREEN bias, which grades to olive under the town map's warm grade).
    o = { scheme: 'blocks', base: '#9aa0a3', weather: '#8b9195',
      patches: ['#c0c4c7', '#5f6a74', '#7f868c'] };
  } else if (patternId === 'oakleaf') {
    // camo r2: autumn oak-leaf dapple — the 'fleck' cluster painter in the
    // autumn warm ladder (rust kept at the '#6e4527'-family sat that read
    // leaf-brown, not orange, in r7). Distinct from 'autumn' (big soft
    // blotch masses) by texture: leaf-scale dapple clusters.
    o = { scheme: 'fleck', base: '#6b5f40', weather: '#776a49',
      patches: ['#6e4a2b', '#4d4a2e', '#3a2f20'] };
  } else if (patternId === 'hexfield') {
    // camo r2: modern experimental hex mesh (Barracuda-net language) in the
    // muted green-grey family. Style-only — no biome bonus, like digital.
    o = { scheme: 'hexfield', base: '#4b5443', weather: '#535c4a',
      patches: ['#333c30', '#5f6852'] };
  } else if (patternId === 'midnight') {
    // camo r2: night-ops graphite — the 'nato' elongated-patch painter at
    // LOW contrast in near-black greys. Every tone sits at or above the
    // '#26...' floor that still models light (the summer-black lesson);
    // style-only, no biome bonus.
    o = { scheme: 'nato', base: '#33373a', weather: '#3a3e41',
      patches: ['#26292c', '#41464a'] };
    }
  };
  if (!o) selectTacticalPattern();

  const selectSpecialPattern = (): void => {
    if (patternId === 'claude') {
    // camo r3/r5 (owner asks): the HOUSE SCHEME — the Claude Code creature
    // itself, sprinkle to hero scale, in terracotta + slate on weathered
    // ivory (r5 dropped the disruptive field masses: they read as dots).
    // Ivory held at dirty-whitewash luma (the winter near-white blowout
    // lesson), terracotta desaturated a step so the warm garage key can't
    // flare it orange (the summer-brown lesson). Style-only — no biome
    // bonus, like dazzle/midnight.
    o = { scheme: 'claude', base: '#d3ccbc', weather: '#c2b9a7',
      patches: ['#b25a3d', '#3d3b37'] };
  } else if (patternId === 'spark') {
    // camo r4 (owner ask): the Claude spark at hero scale on warm ivory with
    // soft clay washes. Terracotta held a step below the app icon's #d97757
    // so the warm garage key can't flare it orange (the summer-brown
    // lesson). Style-only, no biome bonus.
    o = { scheme: 'spark', base: '#d8cbb5', weather: '#c6b8a0',
      patches: ['#b4593a', '#3a3733'] };
  } else if (patternId === 'openai') {
    o = { scheme: 'openai', base: '#b9bcb6', weather: '#aaafa8',
      patches: ['#000000', '#737d77'], camoScale: 0.5 };
  } else if (patternId === 'xai') {
    // Saved xai selections retain their ID; the owner now requests X's mark.
    o = { scheme: 'xai', base: '#2b2e34', weather: '#363b42',
      patches: ['#ffffff', '#83909f'], camoScale: 0.5 };
  } else if (patternId === 'gemini') {
    o = { scheme: 'gemini', base: '#293348', weather: '#35415a',
      patches: ['#9168c0', '#5684d1', '#1ba1e3'], camoScale: 0.5 };
  } else if (patternId === 'gt') {
    o = { scheme: 'gt', base: '#262626', weather: '#333333',
      patches: ['#ffffff', '#888888'], camoScale: 0.5 };
  } else if (patternId === 'mono') {
    o = { scheme: 'mono', base: '#303236', weather: '#3c3f43',
      patches: ['#dddcd5', '#899296'] };
  } else if (patternId === 'carbon') {
    o = { scheme: 'carbon', base: '#282a2e', weather: '#2f3136',
      patches: ['#f0f0ee', '#8a94a3'] };
  } else if (patternId === 'prism') {
    o = { scheme: 'prism', base: '#2a3358', weather: '#303a62',
      patches: ['#4f8cf0', '#a56ff0', '#ee82b0', '#eef0ff'] };
  } else if (patternId === 'ducky') {
    // camo r6 fun set: bath-toy gold on pond gray-blue, slate accents. All
    // ten r6 palettes respect the established ladders — light bases under
    // the ~198 whitewash ceiling, dark bases at or above the '#26' floor.
    o = { scheme: 'ducky', base: '#8798a3', weather: '#7b8c97',
      patches: ['#d9b13f', '#2e3338'] };
  } else if (patternId === 'suits') {
    o = { scheme: 'suits', base: '#d6cdbd', weather: '#c5bba9',
      patches: ['#9e3a3a', '#2b2b2e'] };
  } else if (patternId === 'flames') {
    o = { scheme: 'flames', base: '#292a2e', weather: '#303136',
      patches: ['#a83226', '#d97b35', '#e0b23f'] };
  } else if (patternId === 'leopardprint') {
    o = { scheme: 'leopardprint', base: '#c2a878', weather: '#b39a6c',
      patches: ['#8a5f38', '#2e2a26'] };
  } else if (patternId === 'bolt') {
    o = { scheme: 'bolt', base: '#4a4f57', weather: '#42474e',
      patches: ['#d9b13f', '#26292d'] };
  } else if (patternId === 'stars') {
    o = { scheme: 'stars', base: '#3a4254', weather: '#333b4c',
      patches: ['#e2d7ba', '#d9b13f'] };
  } else if (patternId === 'daisy') {
    o = { scheme: 'daisy', base: '#5a6b46', weather: '#52623f',
      patches: ['#e6ded0', '#c96a3a'] };
  } else if (patternId === 'circuit') {
    o = { scheme: 'circuit', base: '#2b4536', weather: '#263d30',
      patches: ['#c9a53f', '#86b096'] };
  } else if (patternId === 'racing') {
    o = { scheme: 'racing', base: '#c9c7bd', weather: '#b9b7ab',
      patches: ['#a83430', '#26282c'] };
  } else if (patternId === 'paintball') {
    o = { scheme: 'paintball', base: '#b9b9b2', weather: '#a9a9a2',
      patches: ['#3f7fbf', '#c9503f', '#58a05a', '#d9b13f'] };
    }
  };
  if (!o) selectSpecialPattern();

  const selectHistoricalPattern = (): void => {
    if (patternId === 'normandy44') {
    // camo r7 loadout set: US olive drab with the white invasion star.
    o = { scheme: 'star', base: '#57603f', weather: '#4e5738',
      patches: ['#ded8c8'] };
  } else if (patternId === 'berlin45') {
    // Soviet 4BO with the white air-recognition band.
    o = { scheme: 'idband', base: '#4a5138', weather: '#525a3e',
      patches: ['#e0dccb'] };
  } else if (patternId === 'ardennes44') {
    // camo r8: dedicated brush-applied whitewash — directional strokes with
    // the olive drab dragging through in streaks (no soft blobs). patches =
    // [show-through OD, grime].
    o = { scheme: 'brushwash', base: '#9aa09c', weather: '#878d89',
      patches: ['#4c5539', '#6e6f64'] };
  } else if (patternId === 'pacific45') {
    // camo r8: late-war USMC — forest green under hard-edged black wave
    // bands, coral-dust stipple. patches = [black band, coral dust, stencil
    // white].
    o = { scheme: 'usmc', base: '#46543d', weather: '#3e4b36',
      patches: ['#282e26', '#c2ab84', '#e3ded1'] };
  } else if (patternId === 'jungleops') {
    // camo r8: ERDL leaf language — interlocking HARD-EDGED organic islands
    // in four tones with black branch squiggles between. patches = [dark
    // green, brown, black].
    o = { scheme: 'erdl', base: '#5d6b44', weather: '#556240',
      patches: ['#3a4931', '#5a4632', '#262a24'] };
  } else if (patternId === 'rasputitsa') {
    // camo r8: mud SEASON, not mud blobs — washed 4BO under directional
    // spatter clusters, dragged smears and crusted dry patches. patches =
    // [wet mud, dry mud, dark spatter].
    o = { scheme: 'mudwash', base: '#575843', weather: '#4e4f3c',
      patches: ['#4a3b2a', '#6b5a42', '#332a20'] };
    }
  };
  if (!o) selectHistoricalPattern();
  const selected = o as Partial<MaterialVisual> | null;
  // Round 35 (owner 2026-09-21): a built-in pattern's morphology belongs to the pattern, never to the hull it is
  // worn on — the same reset the shared presets get in applySharedCamoVisual. Hull-relative COLOUR (winter
  // whitewash over the authored coat) still follows the hull; patch density, cell pitch and band knobs do not.
  if (!selected) return v;
  const resolved = { ...v, ...NEUTRAL_PATTERN_MORPHOLOGY, ...selected };
  const catalogPattern = catalogCamoArtId(patternId);
  if (catalogPattern) resolved.catalogPattern = catalogPattern;
  return resolved;
}

/** Resolved visual (spec.visual with the active pattern applied). */
export function resolveCamoVisual(
  spec: MaterialTankSpec,
  patternId: MaterialPatternId = resolveCamoPattern(spec.id),
): MaterialVisual {
  return patternVisual(spec, patternId);
}

// Scheme-painted running gear + fittings: real crews paint wheels and hull
// hardware in the vehicle scheme, so these solid colors derive from the
// ACTIVE pattern base, not the authored factory palette.
const cssRGB = (c: Rgb): string => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
// camo_spotting r2: winter running-gear whitewash is clamped ~15% darker than
// the hull wash — crews slop thinner coats on wheels and they shed to grime
// fast; at full hull luma the T-34-85's solid wheel discs rendered as
// near-white plastic toy rims under the warm garage key while the Tiger's
// tire-ringed wheels got away with it (r1 winter-consistency critique).
// camo_spotting r3: running gear follows the PATTERN FIELD, not the base
// coat alone. On patch-dominant schemes (digital/fleck cover most of the
// tile) base-only tinting left the T-34-85's wheel dishes reading as
// untouched factory 4BO right under a fully digital fender line ("mismatched
// kit seam" critique). The tint now blends the base toward the mean patch
// tone — heavily for digital/fleck, lightly for banded schemes — so wheels
// land inside the scheme's rendered tonal family. Winter keeps base (its
// patches[0] is the show-through UNDER color, not a top coat); solid has no
// patches.
const wheelToneOf = (v: MaterialVisual): Rgb => {
  const base = hexToRgb(v.base);
  const pats = (v.patches || []).map(hexToRgb);
  // camo r8: 'washworn' shares winter's contract — patches[0] is the
  // show-through UNDER color, not a top coat, so gear follows the wash base.
  if (!pats.length || v.scheme === 'winter' || v.scheme === 'washworn'
    || v.scheme === 'solid') return base;
  let mr = 0, mg = 0, mb = 0;
  for (const p of pats) { mr += p[0]; mg += p[1]; mb += p[2]; }
  const mean = scale3([mr, mg, mb], 1 / pats.length);
  const lum = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  // (look-288) a scheme whose named base is its palest colour (the T-90M's sand under green and black) gave cream dishes
  // under a green hull: a wheel is never painted paler than the scheme's own mean
  const k = lum(base) > lum(mean) ? 0.75 : (v.scheme === 'digital' || v.scheme === 'fleck' || v.scheme === 'barracuda') ? 0.6 : 0.3;
  return mix(base, mean, k);
};
/**
 * Round 4 (2026-10-07; wave 215 on the M60A1, then in the US desert service coat: "the running gear reads as
 * brass-coloured, star-spoked toy rims"): a sand coat darkened into its gear tone turns bronze (the desert service
 * coat's #b09466 lands at #806d4d, HSL saturation 0.25 at lightness 0.40). Painted gear in a warm tone (hue 15-60
 * degrees: sand, khaki, brown) keeps at most this HSL saturation: dusty paint, not polished brass. Hue and HSL lightness
 * are kept; the olive and green coats sit under it and are unchanged (9 of the 118 catalog coats move, all sand or
 * khaki-brown).
 */
const WHEEL_WARM_MAX_SATURATION = 0.16;
const capWarmWheelSaturation = (c: Rgb): Rgb => {
  const max = Math.max(c[0], c[1], c[2]), min = Math.min(c[0], c[1], c[2]), d = (max - min) / 255;
  if (d <= 0) return c;
  const l = (max + min) / 510, s = d / (1 - Math.abs(2 * l - 1));
  let h = max === c[0] ? ((c[1] - c[2]) / (max - min)) % 6 : max === c[1] ? (c[2] - c[0]) / (max - min) + 2
    : (c[0] - c[1]) / (max - min) + 4;
  h = h * 60 < 0 ? h * 60 + 360 : h * 60;
  if (h < 15 || h > 60 || s <= WHEEL_WARM_MAX_SATURATION) return c;
  const mid = (max + min) / 2, k = WHEEL_WARM_MAX_SATURATION / s;
  return [mid + (c[0] - mid) * k, mid + (c[1] - mid) * k, mid + (c[2] - mid) * k];
};
const wheelRgbOf = (v: MaterialVisual): Rgb => {
  // Launch night 2026-10-08 (wave 289, every critic in all four parts: "road wheels read as bare cream or beige
  // plastic"; the coordinator: "wheel discs in the vehicle's base paint, hull hue and value"): the dishes take the
  // hull's own tone (wheelToneOf: the base coat, toward the patch mean on pixel schemes) under a light grime (x0.94).
  // The r3 road-dust mix (12 % of #766e56) and its extra darkening (x0.84) are gone. They had pulled every dark
  // scheme's gear toward khaki, and the old dust-ward floor then landed it on one beige grey, #504e3c, for every
  // hull. Winter and worn-wash gear keep their thinner, 15 % darker coat (camo_spotting r2).
  const wash = v.scheme === 'winter' || v.scheme === 'washworn'; // camo r8
  const c = scale3(wheelToneOf(v), wash ? 0.94 * 0.85 : 0.94);
  // 2026-09-14 owner: dark schemes pushed the dish paint down to the tire's value and the wheels
  // read as one flat grey disc. The paint keeps the scheme's family but never drops below the
  // fleet wheel-paint floor (wheelPaintFloor.ts), which now lifts it in its own hue.
  return liftSrgbToWheelFloor(capWarmWheelSaturation(c));
};
// Recessed interleaved-row wheels bake their own occlusion: same scheme paint
// dropped toward shadow so the Schachtellaufwerk rows separate (r5). Kept at
// 0.66 — the old 0.5 rendered near-black in the wheel bay and the recessed
// rows read as GAPS between sparse floating wheels (r6 Tiger closeup).
const wheelDarkRgbOf = (v: MaterialVisual): Rgb => scale3(wheelRgbOf(v), 0.66);
const detailRgbOf = (v: MaterialVisual): Rgb => scale3(mix([65, 70, 58], wheelToneOf(v), 0.5), 0.9);
const canvasRgbOf = (v: MaterialVisual): Rgb => scale3(detailRgbOf(v), 0.68);

function repaintEntry(entry: SharedTextureEntry, patternId: MaterialPatternId): void {
  const { feats, camoTex, roughTex } = entry;
  if (!feats || !camoTex || !roughTex) {
    throw new Error(`vehicle material cache entry ${entry.cacheKey} is incomplete`);
  }
  const vis = { ...patternVisual(entry.spec, patternId), modernWelds: isPostwarVehicleEra(entry.spec.era) };
  // pattern-specific rng stream; the shared `feats` plan keeps panel lines,
  // welds and bolts aligned with the (unchanged) normal map.
  const ph = camoPatternIdHash(patternId);
  // the paint owner (takeEntryPaint): a chunked repaint in flight stops at its next check instead of running its
  // remaining passes (the exposure trim is a multiply) over this complete repaint
  const token = takeEntryPaint(entry);
  let completed: MaterialPatternId | null = null;
  try {
    // Round 32 (owner 2026-09-21: "when i switch tanks the camo seeding literally changes, which is wasteful"): the
    // pattern stream is keyed by the pattern alone, so one camo lays out identically on every hull.
    paintCamo(entry.camoCanvas, vis, mulberry32(camoPatternStreamSeed(vis, ph)), feats, entry.seed);
    exposureTrim(entry.camoCanvas);
    camoTex.needsUpdate = true;
    // camo_spotting r4: the roughness map follows the repaint so each pattern's
    // per-patch paint response lands with it (albedo-only repaints read as
    // printed vinyl — critic r4). Same `feats` plan keeps chips/lines aligned
    // with the normal map; the stochastic dust layer redraws from a
    // pattern-keyed stream, which is invisible at paint scale.
    paintRoughness(entry.roughCanvas, mulberry32(entry.seed ^ ph ^ 0x9e37), feats);
    paintPatchRoughness(entry.roughCanvas, entry.camoCanvas, vis);
    roughTex.needsUpdate = true;
    completed = patternId;
  } finally {
    releaseEntryPaint(entry, token, completed);
  }
  retintEntryFittings(entry, vis);
  // camo r4: memoize the finished bake — the next visit to this
  // (spec, pattern) pair restores in a couple of blits instead of repainting.
  snapshotBake(entry, patternId);
}

/** RUNNING-GEAR FINISH (owner 2026-09-22, runningGearFinish.ts): the scheme wheel paint records the hex it was
 * tinted to, so the release audit (wheelQuality.ts) can tell a paint that still carries its scheme tone from one a
 * profile retinted or cloned toward an arbitrary hex — the clone copies the stamp with the userData, the retint
 * leaves the colour and the stamp disagreeing. The non-rendering material set (tankFactoryCore.ts) stamps too. */
export function stampSchemeFinish(material: THREE.MeshStandardMaterial): void {
  material.userData = { ...(material.userData || {}), schemeFinishHex: material.color.getHex() };
}

// Wheels, sprockets, fittings and the solid kit canvas follow every repaint
// and memoized restore through this one tint gate.
function retintEntryFittings(entry: SharedTextureEntry, vis: MaterialVisual): void {
  for (const rec of entry.paintable) {
    const c = rec.kind === 'wheels' ? wheelRgbOf(vis)
      : rec.kind === 'wheelsDark' ? wheelDarkRgbOf(vis)
        : rec.kind === 'canvas' ? canvasRgbOf(vis) : detailRgbOf(vis);
    rec.m.color.set(cssRGB(c));
    if (rec.kind === 'wheels' || rec.kind === 'wheelsDark') stampSchemeFinish(rec.m);
  }
  if (entry.kitCanvas && entry.kitTex) {
    paintKitCanvas(entry.kitCanvas, vis);
    entry.kitTex.needsUpdate = true;
  }
  for (const follow of entry.schemeFollowers ?? []) follow(vis);
}

/**
 * Round 5 (2026-10-08, the nets lane): equipment painted for the scheme its vehicle wears (a camouflage suit's net and
 * garnish, the decor's nets: woodland, desert or snow) follows a pattern switch, which repaints the shared entry in
 * place without rebuilding the tank. `follow` runs at once with the scheme the vehicle wears now and again on every
 * repaint or restore of its entry until `owner` is disposed. The entry is the one `vehicle` (one of the vehicle's
 * scheme-painted materials, such as its wheel paint) belongs to, or by spec id the first live entry of that vehicle.
 * Returns false when there is none (a build without paint: node receipts, the non-rendering material set).
 */
export function followVehicleScheme(vehicle: THREE.Material | string, owner: THREE.Material,
  follow: (vis: MaterialVisual) => void): boolean {
  let entry: SharedTextureEntry | null = null;
  for (const candidate of TEX_CACHE.values()) {
    if (typeof vehicle === 'string' ? candidate.spec.id === vehicle && candidate.refs > 0
      : [...candidate.paintable].some((rec) => rec.m === vehicle)) { entry = candidate; break; }
  }
  if (!entry) return false;
  const followers = entry.schemeFollowers ?? (entry.schemeFollowers = new Set());
  followers.add(follow);
  owner.addEventListener('dispose', () => followers.delete(follow));
  follow(patternVisual(entry.spec, entry.patternId));
  return true;
}

// ---- camo r4: instant pattern switching (owner ask 2026-08-07) ------------
// "switching between camos should be instant". A picker click used to run the
// full painter chain — paintCamo on a 2048^2 hero albedo + exposureTrim +
// both roughness passes — measured 0.3-1.4 s of main-thread canvas work per
// switch. Repaints are now MEMOIZED: every finished bake is snapshotted to
// compressed blobs (the webp encode runs off the main thread and toBlob
// captures at-call, so a later repaint can't tear the snapshot) and the
// picker restores a cached pattern with two drawImage blits + GPU re-upload.
// Blobs, not live canvases: a spec's 30-pattern roster held as RGBA canvases
// would be ~0.5 GB at hero size; as webp it sits near ~15 MB.
interface CachedBake {
  camo: Blob;
  rough: Blob;
  w: number;
}

const BAKE_CACHE = new Map<string, CachedBake>(); // `${specId}|${patternId}` -> {camo,rough:Blob,w}
const BAKE_CACHE_MAX = 64;    // ~2 specs' full pattern rosters
const bakeKey = (specId: string, pid: MaterialPatternId): string => `${specId}|${pid}`;
function bakeStore(key: string, camo: Blob | null, rough: Blob | null, w: number): void {
  if (!camo || !rough || BAKE_CACHE.has(key)) return;
  while (BAKE_CACHE.size >= BAKE_CACHE_MAX) {
    const oldest = BAKE_CACHE.keys().next().value;
    if (oldest === undefined) break;
    BAKE_CACHE.delete(oldest); // insertion-order LRU
  }
  BAKE_CACHE.set(key, { camo, rough, w });
}
function canvasToBlob(canvas: HTMLCanvasElement, cb: (blob: Blob | null) => void): void {
  // lossy webp at q0.92 is invisible under the weathering/grain stack and
  // ~8x smaller than png; a null blob (no webp encoder) falls back to png.
  try {
    canvas.toBlob((b) => {
      if (b) cb(b);
      else canvas.toBlob((p) => cb(p || null), 'image/png');
    }, 'image/webp', 0.92);
  } catch (_) { cb(null); }
}
function snapshotBake(entry: SharedTextureEntry, patternId: MaterialPatternId): void {
  const key = bakeKey(entry.spec.id, patternId);
  if (BAKE_CACHE.has(key)) return;
  const w = entry.camoCanvas.width;
  let camo: Blob | null = null;
  let rough: Blob | null = null;
  let n = 0;
  const done = () => { if (++n === 2) bakeStore(key, camo, rough, w); };
  canvasToBlob(entry.camoCanvas, (b) => { camo = b; done(); });
  canvasToBlob(entry.roughCanvas, (b) => { rough = b; done(); });
}
/**
 * Restore a memoized bake onto the entry's live canvases. Resolves true on a
 * cache hit (canvases, fittings and patternId updated — or a newer selection
 * superseded this one mid-decode and owns the entry now), false when this
 * (spec, pattern) pair was never baked at the current canvas size (caller
 * falls back to repaintEntry).
 */
async function restoreBake(entry: SharedTextureEntry, patternId: MaterialPatternId): Promise<boolean> {
  const key = bakeKey(entry.spec.id, patternId);
  const bake = BAKE_CACHE.get(key);
  if (!bake) return false;
  if (bake.w !== entry.camoCanvas.width) { // baked at another quality tier
    BAKE_CACHE.delete(key);
    return false;
  }
  BAKE_CACHE.delete(key); BAKE_CACHE.set(key, bake); // LRU touch
  let cb: ImageBitmap;
  let rb: ImageBitmap;
  try {
    [cb, rb] = await Promise.all([
      createImageBitmap(bake.camo), createImageBitmap(bake.rough)]);
  } catch (_) {
    BAKE_CACHE.delete(key); // undecodable — bake fresh on the fallback path
    return false;
  }
  if (resolveCamoPattern(entry.spec.id) !== patternId
    || (entry.patternId === patternId && !entryPaintDirty(entry))) {
    // superseded (or already landed) while the bitmaps decoded — the newer
    // selection's own restore/repaint owns the entry, don't fight it.
    cb.close(); rb.close();
    return true;
  }
  const blit = (canvas: HTMLCanvasElement, bmp: ImageBitmap): void => {
    const c2 = canvas2d(canvas);
    c2.save();
    c2.setTransform(1, 0, 0, 1, 0, 0);
    c2.globalAlpha = 1;
    c2.globalCompositeOperation = 'source-over';
    c2.filter = 'none';
    c2.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    c2.restore();
  };
  const token = takeEntryPaint(entry);
  let completed: MaterialPatternId | null = null;
  try {
    blit(entry.camoCanvas, cb);
    blit(entry.roughCanvas, rb);
    if (entry.camoTex) entry.camoTex.needsUpdate = true;
    if (entry.roughTex) entry.roughTex.needsUpdate = true;
    completed = patternId;
  } finally {
    cb.close();
    rb.close();
    releaseEntryPaint(entry, token, completed);
  }
  retintEntryFittings(entry, patternVisual(entry.spec, patternId));
  return true;
}

/**
 * Repaint every cached tank albedo whose resolved pattern changed (after a
 * selection change or a biome switch). Cheap when nothing changed.
 * @param {?string} onlySpecId limit to one tank
 */
export function applyCamoPatterns(onlySpecId: string | null = null): void {
  for (const entry of TEX_CACHE.values()) {
    if (entry.fixedPattern || (onlySpecId && entry.spec.id !== onlySpecId)) continue;
    const pid = resolveCamoPattern(entry.spec.id);
    if (entry.patternId !== pid || entryPaintDirty(entry)) repaintEntry(entry, pid);
  }
}


// perf-r2f (journey probe): the no-arg sweep above repaints EVERY stale cache
// entry in one task — a biome flip with a warm 7-tank cache is ~0.3-1.4 s of
// canvas painting PER ENTRY, which froze the garage on a map pick and pinned
// the battle loading bar for many seconds on a rematch. This variant yields a
// real painted frame between entries and re-resolves each pattern AT PAINT
// TIME, so overlapping drains (rapid map-card scrubbing) converge on the last
// selection instead of painting stale patterns. A newer drain cancels the
// remainder of an older one outright (the newer pass owns every stale entry).
let _camoSweepGen = 0;

function camoSweepKeys(opts: CamoApplyOptions | null): string[] {
  const priorityIds = opts?.priorityIds || [];
  const onlyIds = opts?.onlySpecIds?.length ? new Set(opts.onlySpecIds) : null;
  return [...TEX_CACHE.keys()]
    .filter((key) => {
      const specId = TEX_CACHE.get(key)?.spec.id;
      return !onlyIds || (specId !== undefined && onlyIds.has(specId));
    })
    .sort((a, b) => {
      const aId = TEX_CACHE.get(a)?.spec.id;
      const bId = TEX_CACHE.get(b)?.spec.id;
      const aRank = !aId || priorityIds.indexOf(aId) < 0 ? 1 : 0;
      const bRank = !bId || priorityIds.indexOf(bId) < 0 ? 1 : 0;
      return aRank - bRank;
    });
}

interface StaleCamoEntry {
  entry: SharedTextureEntry;
  patternId: MaterialPatternId;
}

function staleCamoEntry(key: string): StaleCamoEntry | null {
  const entry = TEX_CACHE.get(key);
  if (!entry || entry.fixedPattern) return null;
  const patternId = resolveCamoPattern(entry.spec.id);
  // a dirty entry is stale whatever its recorded pattern: its canvases may hold an aborted repaint's partial work
  return entry.patternId === patternId && !entryPaintDirty(entry) ? null : { entry, patternId };
}

async function yieldCamoSweep(delayMs: number, generation: number): Promise<boolean> {
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  return generation === _camoSweepGen;
}

/** How a chunked repaint ended: painted, superseded by a newer sweep, or the entry taken by another writer. */
type ChunkedRepaintOutcome = 'painted' | 'swept' | 'taken';

async function repaintCamoEntryChunked(
  entry: SharedTextureEntry,
  patternId: MaterialPatternId,
  generation: number,
): Promise<ChunkedRepaintOutcome> {
  const visual = {
    ...patternVisual(entry.spec, patternId),
    modernWelds: isPostwarVehicleEra(entry.spec.era),
  };
  const patternHash = camoPatternIdHash(patternId);
  const { feats, camoTex, roughTex } = entry;
  if (!feats || !camoTex || !roughTex) {
    throw new Error(`vehicle material cache entry ${entry.cacheKey} is incomplete`);
  }

  const token = takeEntryPaint(entry);
  let completed: MaterialPatternId | null = null;
  // after each yield: a newer sweep owns the remainder, and a newer writer owns this entry (either way, no more writes)
  const resume = async (): Promise<ChunkedRepaintOutcome | null> => {
    if (!await yieldCamoSweep(16, generation)) return 'swept';
    return ownsEntryPaint(token) ? null : 'taken';
  };
  try {
    paintCamo(entry.camoCanvas, visual, mulberry32(camoPatternStreamSeed(visual, patternHash)), feats, entry.seed);
    let stopped = await resume();
    if (stopped) return stopped;
    exposureTrim(entry.camoCanvas);
    camoTex.needsUpdate = true;
    stopped = await resume();
    if (stopped) return stopped;
    paintRoughness(entry.roughCanvas, mulberry32(entry.seed ^ patternHash ^ 0x9e37), feats);
    stopped = await resume();
    if (stopped) return stopped;
    paintPatchRoughness(entry.roughCanvas, entry.camoCanvas, visual);
    roughTex.needsUpdate = true;
    completed = patternId;
  } finally {
    releaseEntryPaint(entry, token, completed);
  }
  retintEntryFittings(entry, visual);
  snapshotBake(entry, patternId);
  return 'painted';
}

/**
 * Chunked equivalent of applyCamoPatterns(): one repaint per macrotask.
 * @param {{priorityIds?: string[],onlySpecIds?: string[]}} [opts] specs to
 *   repaint first, optionally restricting the sweep to currently relevant
 *   vehicles (pedestal hero or the fielded battle roster)
 * @returns {Promise<void>} resolves when every stale entry is repainted (or
 *   a newer sweep took over the remainder)
 */
export async function applyCamoPatternsChunked(opts: CamoApplyOptions | null = null): Promise<void> {
  const gen = ++_camoSweepGen;
  for (const key of camoSweepKeys(opts)) {
    if (gen !== _camoSweepGen) return; // superseded — the newer drain finishes
    if (!staleCamoEntry(key)) continue; // immutable and current entries need no work
    // yield BEFORE painting: the triggering click/frame paints first, and the
    // loading bar gets a frame between consecutive entry repaints.
    await new Promise((r) => setTimeout(r, 32));
    if (gen !== _camoSweepGen) return;
    const current = staleCamoEntry(key);
    if (!current) continue;
    // camo r4: memoized bakes short-circuit the painter chain — a biome
    // flip back onto patterns this session has already worn costs blits,
    // not repaints. The restore re-checks resolution after its decode
    // awaits, so a drain that got superseded mid-entry stays correct.
    if (await restoreBake(current.entry, current.patternId)) continue;
    if (gen !== _camoSweepGen) return;
    const pending = staleCamoEntry(key);
    if (!pending) continue;

    // A repaint used to be one 0.3-2.1 s task: albedo painter, exposure
    // scan, both roughness passes, fittings, and snapshot all ran without
    // returning to the browser. Preserve the exact painter/RNG output but
    // split the independent passes into paintable tasks. A superseding
    // sweep aborts between passes; its fresh albedo pass then owns the
    // same canvases from that point onward.
    let outcome = await repaintCamoEntryChunked(pending.entry, pending.patternId, gen);
    // another writer took the entry mid-repaint (a synchronous repaint or promotion): look again, once, and repaint
    // only if what it left is still not the selection
    if (outcome === 'taken') {
      const again = staleCamoEntry(key);
      if (again && gen === _camoSweepGen) outcome = await repaintCamoEntryChunked(again.entry, again.patternId, gen);
    }
    if (outcome === 'swept') return;
  }
}


/**
 * The shared entry a tank's own materials hold: its camo selection's key, as createTankMaterials acquires it. (2026-10-26)
 * A multiplayer tank's selection keys its entry `specId::pattern`; a lookup by the bare spec id missed it and baked a
 * whole default-pattern set in the kit's task (2.15 s of getImageData in a room entry, the perf lane's root-u profile).
 * A cold lookup still acquires the entry, as before.
 */
function sharedEntryFor(spec: MaterialTankSpec, selection: string | null): SharedTextureEntry {
  return TEX_CACHE.get(sharedTextureIdentity(spec.id, selection).key) || acquireSharedTextures(spec, 4, 'high', selection);
}

/**
 * Shared per-spec roughness map for external consumers (camo overlay hulls
 * take it so big untextured plates get micro roughness variation
 * instead of one waxy constant — r7 "waxy single-color scan" critique).
 * @param {object} spec TankSpec
 * @param selection the tank's camo selection (createTank's camoPattern)
 * @returns {THREE.Texture}
 */
export function getSharedRoughnessTexture(spec: MaterialTankSpec, selection: string | null = null): THREE.Texture {
  const entry = sharedEntryFor(spec, selection);
  if (!entry.roughTex) throw new Error(`vehicle material cache entry ${entry.cacheKey} has no roughness texture`);
  return entry.roughTex;
}

// tank_models r7: solid scheme-tone paint for bolt-on kit (ARAT ERA tiles,
// stowage boxes) — monotone like real CARC'd add-on armor, in the ACTIVE
// pattern's tonal family, with a hint of mottle so plates don't read as one
// dead constant. Canvas-backed so pattern switches repaint every live clone.
function paintKitCanvas(canvas: HTMLCanvasElement, vis: MaterialVisual): void {
  const ctx = canvas2d(canvas);
  const S = canvas.width;
  const base = wheelRgbOf(vis);
  ctx.fillStyle = cssRGB(base);
  ctx.fillRect(0, 0, S, S);
  const rng = mulberry32(0x6b17);
  for (let i = 0; i < 6; i++) {
    const x = rng() * S, y = rng() * S, r = S * (0.2 + rng() * 0.3);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, cssRGB(scale3(base, rng() < 0.5 ? 0.93 : 1.07)));
    g.addColorStop(1, cssRGB(base));
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalAlpha = 1;
}

/**
 * Shared per-spec solid kit-paint texture (see paintKitCanvas). Lives on the
 * TEX_CACHE entry so repaintEntry restyles it with every pattern switch.
 * @param {object} spec TankSpec
 * @returns {THREE.Texture}
 */
export function getKitPaintTexture(spec: MaterialTankSpec, selection: string | null = null): THREE.Texture {
  const entry = sharedEntryFor(spec, selection);
  if (!entry.kitTex) {
    entry.kitCanvas = makeCanvas(64, 64);
    paintKitCanvas(entry.kitCanvas, patternVisual(spec, entry.patternId));
    entry.kitTex = canvasTex(entry.kitCanvas, { aniso: 2, repeat: true });
  }
  return entry.kitTex;
}


// ======================= END CAMO PATTERN SECTION ==========================

// WoT-style vehicle readability floor (gameplay_feel r2: driving through tree
// shadow crushed the player hull to a featureless black silhouette — camo and
// detail invisible). Floor the indirect-diffuse term at a small fraction of
// the albedo so vehicles stay readable in full CSM/canopy shade; the max()
// only engages when the ambient stack (hemi + IBL) drops below the floor, so
// sunlit response and the key:fill ratio are untouched. Vehicles ONLY — the
// world keeps its deep shadows for contrast.
// 0.35 ≈ 2× the hemi+IBL ambient response: a clear lift out of black-crush
// while staying far under the ~4.5-intensity sunlit response (0.16 sat AT the
// ambient level and was invisible after ACES).
const VEHICLE_AMBIENT_FLOOR = 0.35;
// gameplay_feel r2 (critic MAJOR): the flat floor above was NOT enough — in
// live third-person drive captures the whole hull sat on the shadow side of
// the sun with dark-olive albedo (~0.08 luma), so 0.35×albedo ≈ 0.03 linear
// still crushed to a featureless black silhouette against sunlit grass.
// WoT keeps the player vehicle readable from EVERY bearing. Fix: a
// camera-anchored wrap fill — the indirect-diffuse floor scales with how much
// the surface faces the CAMERA (headlamp-style hemisphere fill), so whatever
// side the chase camera orbits to is lifted into readability while
// silhouette edges and camera-averted faces keep their shading. Applied to
// all vehicles (enemies must stay readable too — WoT does the same); the
// terrain/props keep their deep shadows for contrast. Sunlit response
// (~4.5×albedo direct) still dominates ~3:1, so lit-vs-shade hull form
// survives — verified no washout in tank_closeup_modern/garage/player_view.
// lighting_post r4: 1.45 → 0.55. At 1.45 the camera-facing floor EQUALED the
// full sun response (sun 4.5/π ≈ 1.43×albedo at N·L=1) — "the camera fill has
// erased directional modeling" (critic major). 0.55 ≈ 0.38× sun keeps the
// readability lift while N·L form shading reads again from every bearing.
// NOTE: the tank_models r10 high-albedo rolloff and the gameplay_feel r4
// shadow-band floor below are calibrated against THIS value ("~4x under the
// lit response") — do not raise it back.
const VEHICLE_VIEW_FILL = 0.55; // fill at full camera-facing (linear, ×albedo)
const VEHICLE_VIEW_WRAP = 0.40; // fraction kept at grazing angles (wrap term)
// Owner 2026-10-02 ("shadows on tanks make them look a lil flat"): both floors above set a shaded plate's light by
// how squarely it faced the LENS alone, so every lens-facing plate in shade came out one tone, and a deck, fender
// top or turret roof seen at a grazing angle took LESS fill than the flank below it: sky light upside down. The
// form fill aims the floors by the plate's WORLD orientation as well: VEHICLE_FORM_BASE everywhere, + VEHICLE_FORM_SKY
// as the plate turns to the sky (smoothstep over world normal y), + VEHICLE_FORM_SUN for a vertical face turned to the
// sun's bearing (the bright ground and sky on that side), and keeps VEHICLE_FORM_LENS of the old lens-facing term so
// the side a chase camera sees still lifts. Roofs and glacis read brightest in shade, flanks next, soffits and the
// undersides of overhangs dark; the aerial pass adds the hull's cavity occlusion on top (engine/vehicleOcclusion.ts).
const VEHICLE_FORM_BASE = 0.22;
const VEHICLE_FORM_SKY = 0.6;
const VEHICLE_FORM_SUN = 0.2;
const VEHICLE_FORM_LENS = 0.28;
// Ground occlusion: a hull's lower plates, running gear and track run see its own shadow on the ground and its own
// bulk instead of open sky, so their indirect light falls to VEHICLE_GROUND_DARK at the ground and recovers by
// VEHICLE_GROUND_H1 metres up the vehicle's own axis. Every vehicle material reads one reference (VEHICLE_GROUND);
// each vehicle mesh points it at its own root just before it draws and releases it after (tankFactoryCore.ts
// installVehicleGroundReference), so decorations, profile parts, clones and instanced gear all share it. Anything
// drawn without a root (thumbnail stubs, tooling) sees the far-below idle ground: nothing changes there.
// The deep-shade floor's paint reference: the last mip of a painted map is the tile's mean paint (a 2048 tile has
// eleven levels; textureLod clamps to the last one).
const VEHICLE_PAINT_MEAN_LOD = 16;
// Fleet lane 2026-10-08 (the coordinator's ruling on the media lane's s13 sunset renders): the floor law above brought every
// scheme's MEAN paint to the same luminance, so a dark scheme was lifted toward mid-grey in deep shade and its light patches
// to near-white (sig_k2b on the K2 X: shaded front p50 57 display luma with the floors, 27 without, the ground 26). A paint
// darker than this mid-olive mean takes a received-light floor instead: its texels land in proportion to their own albedo
// against this reference, so a dark scheme stays darker in shade while staying readable; paints at or above it keep the law
// exactly (gameplay_feel's calibrated dark olive, about 0.07, still lands near 0.12 inside its 0.115-0.21 band).
const VEHICLE_FLOOR_PAINT_REF = 0.12;
const VEHICLE_GROUND_DARK = 0.66;
/**
 * Fleet lane 2026-10-08 (the fleet audit: the T-90 X road wheels' lightening holes read as flat grey discs under the
 * Garage key and fill): the share of an open face's direct and indirect light that reaches a wheel inset at the bottom
 * of its hole or well (COT_GEAR_CAVITY, the insets' rubber).
 */
// round 2 (2026-10-08; waves 264-269: "lightening holes are painted grey circles with no depth"): a hole's floor keeps a
// fifth of the direct light and a sixth of the sky, so it reads near-black behind the lit rim of its wall
const GEAR_CAVITY_DIRECT = 0.2;
const GEAR_CAVITY_INDIRECT = 0.16;
/**
 * (264, the ghillie render lane; Main's ruling on the critic's "no shadow under any laid net or drape") The share of a
 * vertex's light a camouflage suit over it takes (suitOcclusion.ts bakes it; 0 everywhere else): its direct and its
 * indirect light, at a full cover, keep 1 - these. Every vehicle program reads it (vehicleAmbientFloorHook), after the
 * readability floors, so the shade under a net is not lifted back; a draw without it reads the material's default, 0.
 */
export const VEHICLE_SUIT_OCCLUSION_ATTRIBUTE = 'suitOcc';
const SUIT_SHADE_DIRECT = 0.62;
const SUIT_SHADE_INDIRECT = 0.72;
type SuitShadeDefaults = { defaultAttributeValues?: Record<string, number[]> };
/**
 * Give a material that compiles vehicleAmbientFloorHook its suit-shade default (0: unoccluded), so a draw without the
 * attribute never reads another program's generic value. Set where the material is made, before any later hook
 * (applyBurnHook keeps and restores the defaults it finds).
 */
export function withSuitShadeDefault<T extends THREE.Material>(material: T): T {
  const m = material as T & SuitShadeDefaults;
  m.defaultAttributeValues = { ...(m.defaultAttributeValues ?? {}), [VEHICLE_SUIT_OCCLUSION_ATTRIBUTE]: [0] };
  return material;
}
const VEHICLE_GROUND_H0 = 0.12;
const VEHICLE_GROUND_H1 = 1.75;
const VEHICLE_GROUND_IDLE_Y = -1e5;
/** The ground reference every vehicle material's ground occlusion reads; set per draw by the drawn mesh. */
const VEHICLE_GROUND = Object.freeze({
  uVehGround: { value: new THREE.Vector4(0, VEHICLE_GROUND_IDLE_Y, 0, 0) },
  uVehUp: { value: new THREE.Vector3(0, 1, 0) },
});
/** Point the ground occlusion at a vehicle root (its origin is the ground contact; its +Y the hull's up axis). */
export function setVehicleGroundFromRoot(root: THREE.Object3D): void {
  const e = root.matrixWorld.elements;
  VEHICLE_GROUND.uVehGround.value.set(e[12], e[13], e[14], 1);
  const n = Math.hypot(e[4], e[5], e[6]) || 1;
  VEHICLE_GROUND.uVehUp.value.set(e[4] / n, e[5] / n, e[6] / n);
}
/** Release it: anything drawn without a vehicle root sees a far-below ground (no darkening). */
export function resetVehicleGround(): void {
  VEHICLE_GROUND.uVehGround.value.set(0, VEHICLE_GROUND_IDLE_Y, 0, 0);
  VEHICLE_GROUND.uVehUp.value.set(0, 1, 0);
}

// Fleet lane 2026-10-08 (media lane: "in-game camo renders much lighter than the catalog swatches"; the K2 X in
// sig_k2b, a dark digital, rendered as a blue-grey base with near-white blotches): every vehicle material authors its
// share of the sky's image-based light (envMapIntensity: armour paint 0.5, barrel 0.45, fittings and wheel paint 0.25,
// track steel 0.1 ...), the trims that keep matte field paint off the "milky pastel" wash. three never applied them: a
// standard material without its own envMap reads the scene environment, and the renderer then overwrites the
// material's envMapIntensity uniform with scene.environmentIntensity on every draw (WebGLRenderer setProgram), so every
// vehicle took the full sky light, the largest light term on a sunlit plate in this engine (sky light off: the K2 X's
// sunlit flank 187 -> 80 display luma, sun off: 187 -> 161; material envMapIntensity 0: no change at all). The hook
// below scales the image-based light the material receives (diffuse irradiance, specular radiance and the clearcoat
// lobe) by its own authored value on top of the scene's intensity, so time of day and weather still drive it.
/** The live image-based-light scale of one vehicle material: its authored envMapIntensity, 1 where it authors none
 * (or carries its own envMap, which three already scales by it). */
function vehicleEnvScaleUniform(material: THREE.Material): { readonly value: number } {
  const surface = material as THREE.Material & { envMap?: THREE.Texture | null; envMapIntensity?: number };
  return {
    get value(): number {
      const v = surface.envMapIntensity;
      return surface.envMap || typeof v !== 'number' || !Number.isFinite(v) ? 1 : Math.max(0, v);
    },
  };
}

// VH.05 field wear, redesigned (VEHICLES 227; three flat waves of baked wear textures, 240, 264 and 292, retired the old
// design): ONE shader term on every vehicle material, the earth a hull carries. Its colour is the dry track dust the
// hull itself kicks up (effects.ts' medium-ground wake, laid over the map's ground hue by mapPalette.ts), so a hull on a
// red badland carries red-tan dust and one in a green field brown earth. Its weight is
//  - kicked-up dust: full on the running gear and the lowest plates, gone by FIELD_DUST_H1 up the hull's own axis
//    (the ground reference every vehicle mesh binds before it draws: setVehicleGroundFromRoot);
//  - settled dust: a thinner film on faces turned to the sky (decks, roofs, the glacis top);
//  - broken up by two octaves of value noise in the part's own frame, so it clings to a moving, turning hull.
// Dust is dull: it takes the roughness toward FIELD_DUST_ROUGH and the metal out. Glass, rubber (its own grime maps,
// rubberSurface.ts; owner 2026-10-21: rubber stays rubber) and the burnt wreck opt out (COT_NO_FIELD_DUST); anything
// drawn without a vehicle root (uVehGround.w 0: thumbnails, tooling) keeps its paint.
const FIELD_DUST_TABLE_HEX = 0xa8a189;
// Blind critic round 1 (240, the Leclerc S2's close track, top and quarter): the first weights washed the track pale
// cream, the road wheels tan and the lower plates in a milky haze, and big soft blotches greyed the deck's camo. Round 2:
// the track iron opts out (the band textures carry their own dirt), the kicked-up dust ramps from the ground contact
// itself, the cover and the settled film are lighter, and the breakup is twice as fine.
/** Kicked-up dust: full at FIELD_DUST_H0 m above the ground contact, none above FIELD_DUST_H1. */
const FIELD_DUST_H0 = 0.0;
const FIELD_DUST_H1 = 1.25;
/** The settled film's weight on a face turned straight up (0..1 of the kicked-up dust's). */
const FIELD_DUST_SETTLED = 0.22;
/** How far the dust colour covers the paint at full weight. */
const FIELD_DUST_COVER = 0.34;
/** The whole term's weight (uCotFieldDust.w): 0 ships every vehicle without field dust. */
const FIELD_DUST_WEIGHT = 1;
const FIELD_DUST_ROUGH = 0.96;
/** (look-288) Earth packed onto a plate is darker than the same earth in the air: its linear luminance is held here, so
 * neither the dust coat nor the mud (a fraction of it) lands paler than dark green paint and turns the wheels cream. */
const FIELD_DUST_MAX_LUMINANCE = 0.19;
/** A map whose dust is brighter than this kicks up snow, which stays white on the hull. */
const FIELD_DUST_SNOW_LUMINANCE = 0.55;
const fieldDustColor = new THREE.Color();
const fieldDustValue = new THREE.Vector4();
let fieldDustHex = -1;
/** uCotFieldDust: rgb the map's dust (linear), a the term's weight (0 removes it). */
const FIELD_DUST_UNIFORM = Object.freeze({
  get value(): THREE.Vector4 {
    const hex = mapTintHex(FIELD_DUST_TABLE_HEX);
    if (hex !== fieldDustHex) {
      fieldDustHex = hex;
      fieldDustColor.setHex(hex);
      const lum = linearLuminance([fieldDustColor.r, fieldDustColor.g, fieldDustColor.b]);
      if (lum > FIELD_DUST_MAX_LUMINANCE && lum < FIELD_DUST_SNOW_LUMINANCE) fieldDustColor.multiplyScalar(FIELD_DUST_MAX_LUMINANCE / lum);
      fieldDustValue.set(fieldDustColor.r, fieldDustColor.g, fieldDustColor.b, FIELD_DUST_WEIGHT);
    }
    return fieldDustValue;
  },
});
// shader-text:begin rubber-tiles
/**
 * The rubber's tile, broken up (274, t80-skirts-274; Kevin, 2026-11-21: "the texture repeating is too jarring"). The
 * rubber's detail maps (rubberSurface.ts) are one 0.4 m tile, so a 5.7 m skirt showed the same grime blotches fourteen
 * times in a row. A material with COT_RUBBER_TILES samples each map twice: once on its own UVs and once on UVs turned
 * 35 deg and scaled by 0.731, so the two tiles never line up. It blends the two by a value noise about 0.9 m across, and
 * rescales the blend about the map's mean (its smallest mip), so the grain keeps its contrast where the two halves mix.
 * The look up close is the tile's own. Only the repeat goes. Three more samples a map, so nine a fragment for the
 * rubber's three maps, and no other program changes. vehicleAmbientFloorHook swaps the maps' sampler calls for
 * cotRubberTexture around their three chunks; the chunks' include lines stay, so the hooks chained after it (the burn
 * mask, the armour paint) still find them (the text they put before a chunk falls inside the swap and calls no texture2D).
 */
const RUBBER_TILES_GLSL = /* glsl */ `
float cotRbHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float cotRbNoise( vec2 p ) {
	vec2 i = floor( p ), f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( cotRbHash( i ), cotRbHash( i + vec2( 1.0, 0.0 ) ), f.x ),
		mix( cotRbHash( i + vec2( 0.0, 1.0 ) ), cotRbHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
vec4 cotRubberTexture( sampler2D t, vec2 uv ) {
	float w = smoothstep( 0.2, 0.8, cotRbNoise( uv * 0.43 + 7.3 ) );
	vec2 turned = mat2( 0.8192, 0.5736, -0.5736, 0.8192 ) * uv * 0.731 + vec2( 0.37, 0.19 );
	vec4 a = texture( t, uv ), b = texture( t, turned ), mean = texture( t, uv, 16.0 );
	return mean + ( mix( a, b, w ) - mean ) * inversesqrt( w * w + ( 1.0 - w ) * ( 1.0 - w ) );
}`;
/** (pipelines-292) The same tile read from layers of an array texture `maps` (hullTextureLayers.ts), as cotRubberLayer. */
export const brokenTileLayersGlsl = (maps: string): string => RUBBER_TILES_GLSL
  .replace('cotRubberTexture( sampler2D t, vec2 uv )', 'cotRubberLayer( float layer, vec2 uv )')
  .replace('texture( t, uv ), b = texture( t, turned ), mean = texture( t, uv, 16.0 )',
    `texture( ${maps}, vec3( uv, layer ) ), b = texture( ${maps}, vec3( turned, layer ) ), mean = texture( ${maps}, vec3( uv, layer ), 16.0 )`);
/** Whether a material samples its maps so. */
export const hasBrokenTile = (material: { defines?: Record<string, unknown> }): boolean => material.defines?.COT_RUBBER_TILES !== undefined;
/** The rubber's three map chunks, each between the sampler swap and its restore (RUBBER_TILES_GLSL). */
const RUBBER_TILE_CHUNKS = ['#include <map_fragment>', '#include <roughnessmap_fragment>', '#include <normal_fragment_maps>'] as const;
// shader-text:end rubber-tiles
const FIELD_DUST_GLSL = /* glsl */ `
float cotFdHash( vec3 p ) {
	p = fract( p * 0.3183099 + 0.1 );
	p *= 17.0;
	return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) );
}
float cotFdNoise( vec3 x ) {
	vec3 i = floor( x );
	vec3 f = fract( x );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( cotFdHash( i ), cotFdHash( i + vec3( 1.0, 0.0, 0.0 ) ), f.x ),
		mix( cotFdHash( i + vec3( 0.0, 1.0, 0.0 ) ), cotFdHash( i + vec3( 1.0, 1.0, 0.0 ) ), f.x ), f.y ),
		mix( mix( cotFdHash( i + vec3( 0.0, 0.0, 1.0 ) ), cotFdHash( i + vec3( 1.0, 0.0, 1.0 ) ), f.x ),
		mix( cotFdHash( i + vec3( 0.0, 1.0, 1.0 ) ), cotFdHash( i + vec3( 1.0, 1.0, 1.0 ) ), f.x ), f.y ), f.z );
}`;

/**
 * Shader hook: clamp `reflectedLight.indirectDiffuse` to an albedo-scaled,
 * view-dependent floor. Chain via `setupShadowMaterial(mat,
 * vehicleAmbientFloorHook)` for CSM materials, or assign directly as
 * `onBeforeCompile` in renderer stubs used by thumbnails and headless tools.
 * @param {object} shader onBeforeCompile shader arg
 */
export function vehicleAmbientFloorHook(shader: MaterialShader): void {
  bindVehicleReadabilityUniform(shader.uniforms);
  shader.uniforms.uVehGround = VEHICLE_GROUND.uVehGround;
  shader.uniforms.uVehUp = VEHICLE_GROUND.uVehUp;
  // the material's image-based-light scale (vehicleEnvScaleUniform): createTankMaterials binds each material's own;
  // anything compiled through the bare hook keeps the scene's full sky light, as before
  shader.uniforms.uVehEnvScale ??= { value: 1 };
  shader.uniforms.uCotFieldDust = FIELD_DUST_UNIFORM;
  // shader-text:begin rubber-tiles
  if (shader.defines?.COT_RUBBER_TILES !== undefined) {
    let fragment = `${RUBBER_TILES_GLSL}\n${shader.fragmentShader}`;
    for (const chunk of RUBBER_TILE_CHUNKS) {
      fragment = fragment.replace(chunk,
        `#undef texture2D\n#define texture2D cotRubberTexture\n${chunk}\n#undef texture2D\n#define texture2D texture`);
    }
    shader.fragmentShader = fragment;
  }
  // shader-text:end rubber-tiles
  shader.fragmentShader = `uniform float uVehicleReadabilityScale;\nuniform vec4 uVehGround;\nuniform vec3 uVehUp;\nuniform float uVehEnvScale;\nuniform vec4 uCotFieldDust;\nvarying vec3 vCotFdPos;\nvarying float vCotSuitShade;\n${FIELD_DUST_GLSL}\n${shader.fragmentShader}`;
  // VH.05 field dust: the part's own-frame position carries the dust's breakup (it clings as the hull moves); (264) the
  // suit's shade passes through with it
  shader.vertexShader = `varying vec3 vCotFdPos;\nattribute float ${VEHICLE_SUIT_OCCLUSION_ATTRIBUTE};\nvarying float vCotSuitShade;\n${shader.vertexShader}`.replace(
    '#include <begin_vertex>', `#include <begin_vertex>\n\tvCotFdPos = transformed;\n\tvCotSuitShade = ${VEHICLE_SUIT_OCCLUSION_ATTRIBUTE};`);
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <emissivemap_fragment>',
    `#include <emissivemap_fragment>
#if defined( STANDARD ) && !defined( COT_NO_FIELD_DUST )
	{
		// VH.05 field dust (FIELD_DUST_*): kicked-up earth low on the hull, a settled film on sky-facing faces
		vec3 fdWorld = cameraPosition + ( vec4( -vViewPosition, 0.0 ) * viewMatrix ).xyz;
		float fdHeight = dot( fdWorld - uVehGround.xyz, uVehUp );
		float fdUp = dot( inverseTransformDirection( normal, viewMatrix ), uVehUp );
		float fdWeight = max( 1.0 - smoothstep( ${FIELD_DUST_H0.toFixed(3)}, ${FIELD_DUST_H1.toFixed(3)}, fdHeight ),
			${FIELD_DUST_SETTLED.toFixed(3)} * smoothstep( 0.45, 0.95, fdUp ) );
		float fdBreak = 0.62 * cotFdNoise( vCotFdPos * 4.6 ) + 0.38 * cotFdNoise( vCotFdPos * 18.0 + 7.0 );
		// (look-288) the paint a hull has worn in the field: its tone wanders plate by plate, rain has drawn grime down its
		// sides, and small chips show the dark primer; each goes before it is finer than a pixel
		float fdPx = length( fwidth( vCotFdPos ) );
		float fdNear = ( 1.0 - smoothstep( 0.012, 0.045, fdPx ) ) * uVehGround.w;
		float fdSide = 1.0 - smoothstep( 0.25, 0.7, abs( fdUp ) );
		// field paint is flat and sun-dulled: a fifth of its light and colour gone, its palest tones the most
		float fdLum = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
		diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( fdLum ), diffuseColor.rgb, 0.80 ) * ( 0.90 - 0.42 * smoothstep( 0.10, 0.45, fdLum ) ), uVehGround.w );
		diffuseColor.rgb *= 1.0 + uVehGround.w * ( 0.30 * cotFdNoise( vCotFdPos * 0.9 + 3.0 ) - 0.17 );
		float fdRun = cotFdNoise( vec3( vCotFdPos.x * 13.0, vCotFdPos.y * 1.1, vCotFdPos.z * 13.0 ) ) * ( 0.55 + 0.45 * cotFdNoise( vCotFdPos * 2.1 + 11.0 ) );
		diffuseColor.rgb *= 1.0 - 0.38 * fdSide * uVehGround.w * smoothstep( 0.42, 0.72, fdRun );
		float fdChip = smoothstep( 0.70, 0.76, cotFdNoise( vCotFdPos * 34.0 ) ) * smoothstep( 0.52, 0.70, cotFdNoise( vCotFdPos * 2.6 + 5.0 ) ) * fdNear;
		diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.050, 0.043, 0.037 ), 0.75 * fdChip );
		roughnessFactor = mix( roughnessFactor, 0.55, 0.6 * fdChip );
		float fd = saturate( fdWeight * ( 0.35 + 1.1 * fdBreak ) - 0.12 ) * uCotFieldDust.w * uVehGround.w;
		diffuseColor.rgb = mix( diffuseColor.rgb, uCotFieldDust.rgb, fd * ${FIELD_DUST_COVER.toFixed(3)} );
		// mud thrown up by the tracks: spatter thinning up the side, the dust's own earth, wet-dark
		float fdMud = smoothstep( 0.0, 0.10, cotFdNoise( vCotFdPos * 15.0 + 2.0 ) * 0.6 + cotFdNoise( vCotFdPos * 41.0 ) * 0.4
			- mix( 0.42, 0.98, smoothstep( 0.05, 1.35, fdHeight ) ) ) * uCotFieldDust.w * uVehGround.w;
		diffuseColor.rgb = mix( diffuseColor.rgb, uCotFieldDust.rgb * 0.42, 0.8 * fdMud );
		fd = max( fd, fdMud );
		roughnessFactor = mix( roughnessFactor, ${FIELD_DUST_ROUGH.toFixed(3)}, fd );
		metalnessFactor *= 1.0 - fd;
	}
#endif`,
  );
  // CN-7 (2026-10-20, "the main-gun barrel seen from the front shows as a bright white glowing tube"): a vehicle's own
  // lit lamps put none of their light on its own gun (nightLightingRuntime NIGHT_OWN_GUN_GLSL); the beams are unchanged
  bindNightOwnGunUniforms(shader.uniforms);
  shader.fragmentShader = shader.fragmentShader.replace('#include <lights_pars_begin>', `#include <lights_pars_begin>\n${NIGHT_OWN_GUN_GLSL}`);
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <lights_fragment_maps>',
    `#include <lights_fragment_maps>
#if defined( USE_ENVMAP ) && defined( STANDARD ) && defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
	iblIrradiance *= uVehEnvScale;
	radiance *= uVehEnvScale;
	#ifdef USE_CLEARCOAT
	clearcoatRadiance *= uVehEnvScale;
	#endif
#endif`,
  );
  // Owner 2026-10-02 ("shadows on tanks make them look a lil flat"): vehicle pixels add VEHICLE_ALPHA_TAG to the lit
  // materials' 2 + sun visibility in the scene target's alpha, so the aerial pass can give vehicles alone their
  // cavity occlusion (engine/vehicleOcclusion.ts). Same guard as the lighting.ts write it extends.
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `#include <opaque_fragment>
#if defined( COT_SUN_VIS_CAPTURED ) && defined( OPAQUE ) && defined( USE_CSM )
	gl_FragColor.a += ${VEHICLE_ALPHA_TAG.toFixed(1)};
#endif`,
  );
  // The readability floors, the ground darkening and the gear cavity. (2026-10-18, the wheel-band lane, round 3: the
  // notes on each piece are TypeScript comments between the pieces, out of the shader text every vehicle program and the
  // game page's bundle carried — 6 KB; the GLSL itself is unchanged.)
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <lights_fragment_end>',
    `#include <lights_fragment_end>
	#ifndef COT_VEHICLE_FLOORLESS
	#ifdef COT_WHEEL_PAINT_READABILITY
	{
`
    // Painted wheel bowls need their received-light differences: flooring
    // every face to the same output erased the modeled hub/web recess.
    // Add a bounded, paint-scaled bounce instead, using the lighting BEFORE
    // that bounce to detect shade. The shared wheel-paint albedo floor and
    // camouflage repainting remain independent of this lighting response.
    + `		float wheelLuma = max( dot( material.diffuseColor, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.001 );
		vec3 wheelReceived = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
		float wheelIrrad = dot( wheelReceived, vec3( 0.2126, 0.7152, 0.0722 ) ) / wheelLuma;
		float wheelShade = 1.0 - smoothstep( 0.10, 0.65, wheelIrrad );
		float wheelFacing = saturate( dot( normal, geometryViewDir ) );
		float wheelBounce = 0.20 * ( 0.40 + 0.60 * wheelFacing ) * wheelShade;
		reflectedLight.indirectDiffuse += material.diffuseColor * wheelBounce * uVehicleReadabilityScale;
	}
	#else
	{
		float vehFacing = saturate( dot( normal, geometryViewDir ) );
`
    // owner 2026-10-02 form fill: aim the readability floors by the plate's world orientation (sky above, the sun's
    // bearing) as well as by the lens, so roofs and glacis lift most, flanks less and soffits least
    + `		vec3 vehWN = inverseTransformDirection( normal, viewMatrix );
		float vehForm = ${VEHICLE_FORM_BASE.toFixed(3)} + ${VEHICLE_FORM_SKY.toFixed(3)} * smoothstep( -0.7, 0.85, vehWN.y );
		#if defined( USE_CSM ) && defined( CSM_CASCADES )
		{
			float vehSunH = length( uCotBounceSun.xz );
			float vehNH = length( vehWN.xz );
			if ( vehSunH > 1e-3 && vehNH > 1e-3 ) {
				vehForm += ${VEHICLE_FORM_SUN.toFixed(3)} * saturate( dot( vehWN.xz / vehNH, uCotBounceSun.xz / vehSunH ) ) * vehNH;
			}
		}
		#endif
		float vehAim = mix( saturate( vehForm ), vehFacing, ${VEHICLE_FORM_LENS.toFixed(3)} );
		float vehFill = max( ${VEHICLE_AMBIENT_FLOOR.toFixed(3)},
			${VEHICLE_VIEW_FILL.toFixed(3)} * ( ${VEHICLE_VIEW_WRAP.toFixed(3)} + ${(1 - VEHICLE_VIEW_WRAP).toFixed(3)} * vehAim ) );
`
    // tank_models r10: high-albedo rolloff — on light paints (winter wash,
    // light greys) a flat albedo-scaled floor pushes the whole hull toward
    // clip and flattens form ("unlit near-white clay"). Cap the fill so the
    // resulting indirect floor never exceeds ~0.30 linear luminance.
    + `		float vehLuma = max( dot( material.diffuseColor, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.001 );
		vehFill = min( vehFill, 0.30 / vehLuma );
`
    // tank_models r5 (frosted/clay major): the fill is a SHADE
    // readability device, but it ran unconditionally — under the garage
    // spots / field sun it stacked a 0.35-0.55×albedo ambient on top of the
    // full direct response, washing every tank toward flat
    // pastel clay (light-grey Panzer III, frosted IS-3/Wei He, sandblasted
    // Abrams decks, blown q_heavy turret) and erasing camo pattern contrast
    // at pedestal range. Gate it by RECEIVED direct light, normalized by
    // albedo so dark paint gates the same as light paint: fully lit
    // surfaces keep only 12% of the fill, shaded surfaces (the calibrated
    // gameplay_feel case) keep 100%. The deep-shade floors below are
    // untouched.
    + `		float vehIrrad = dot( reflectedLight.directDiffuse, vec3( 0.2126, 0.7152, 0.0722 ) ) / vehLuma;
		vehFill *= mix( 1.0, 0.12, smoothstep( 0.10, 0.55, vehIrrad ) );
		vehFill *= uVehicleReadabilityScale;
		reflectedLight.indirectDiffuse = max( reflectedLight.indirectDiffuse, material.diffuseColor * vehFill );
`
    // >>> gameplay_feel r4: shadow-band luminance floor. The albedo-scaled
    // fill above still crushes to near-black when a dark-olive skin
    // (~0.05-0.09 linear albedo) sits sun-opposed inside a terrain/cloud
    // shadow band (r4 drive critique: the hull reads as an unreadable
    // black blob in drive_aim/drive_turn/drive_stop). Clamp the OUTGOING
    // diffuse luminance to a small normal-modulated floor applied along
    // the albedo hue: plates at different angles keep different floors so
    // hull attitude and plate separation survive full shade, and the
    // lighting_post r4 directional-modeling fix is untouched — the floor
    // sits ~4x under the lit response and only engages in deep shade.
    + `		vec3 vehDiff = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
		float vehOutL = dot( vehDiff, vec3( 0.2126, 0.7152, 0.0722 ) );
`
    // >>> gameplay_feel r5: adaptive deep-canopy lift. At the 0.115 floor a
    // hull parked/driving in DENSE forest shade (direct term ~0) still read
    // as a light-swallowing black silhouette against sunlit foliage at the
    // 13 m chase distance (r5 drive critique, drive_a_uphill/drive_c_rough).
    // Blend the floor toward 0.21 as the received direct light collapses —
    // a camera-anchored hemispheric bounce, WoT-style: sunlit and dappled
    // response (direct luminance > ~0.10) is completely untouched, so the
    // lighting_post r4 directional-modeling calibration holds in the open.
    + `		float vehDirL = dot( reflectedLight.directDiffuse, vec3( 0.2126, 0.7152, 0.0722 ) );
`
    // tank_models r5 (clay-lift root cause): the shade estimate compared
    // REFLECTED luminance to an absolute 0.02-0.10 window, so dark paint
    // (0.05-0.08 albedo: Panzergrau, 4BO green) tested as "deep shade" even
    // in full sun/garage light, and the absolute 0.115-0.21 output floor
    // then clamped the whole hull to flat light-grey clay, erasing texture
    // contrast (light-grey Panzer III, frosted IS-3 / Wei He, washed
    // decks). Normalize by albedo (-> incident-irradiance estimate, same
    // for dark and light paints) and fade the WHOLE floor out when lit —
    // the deep-shade/canopy behavior gameplay_feel calibrated (direct ~ 0)
    // keeps its 0.21 lift exactly; lit surfaces keep their real shading.
    + `		float vehShade = 1.0 - smoothstep( 0.10, 0.45, vehDirL / vehLuma );
`
    // tank_models r1 (critic: "flat pale-green clay" hulls, "bone-white
    // chalk" T-90A gear, blue-tinted pastel track links). The r5 shade test
    // only looked at DIRECT light, so every ordinary self-shadowed face of
    // a sunlit/garage-lit tank counted as "deep canopy" and got floored to
    // 0.13-0.21 with a 75%-desaturated tint — dark green washed to pale
    // sage, near-black running gear to chalk. Deep shade means direct AND
    // ambient are both low: fade the floor out as the ambient stack
    // (hemi + IBL, already accumulated in indirectDiffuse) approaches a
    // healthy irradiance, so the canopy case (dim ambient ~0.15-0.30 of
    // albedo) keeps its lift and shadow sides under open sky keep their
    // real shading.
    + `		float vehIndL = dot( reflectedLight.indirectDiffuse, vec3( 0.2126, 0.7152, 0.0722 ) );
		vehShade *= 1.0 - smoothstep( 0.35, 0.75, vehIndL / vehLuma );
`
    // gameplay_feel r1: shadow-side rim term — grazing plates in DEEP shade
    // keep readable form (0.084 -> ~0.18 luma at vehShade=1) while the lit
    // response and the tank_models r5 clay calibration stay untouched
    // (at vehShade=0 the factor is identical).
    + `		float vehRim = pow( 1.0 - vehFacing, 2.0 );
		float vehFloorL = mix( 0.02, 0.21, vehShade )
			* ( 0.40 + 0.60 * vehAim + 0.45 * vehRim * vehShade );
`
    // very dark hardware (rubber, track steel, oily fittings) must stay
    // dark even in deep shade — scale the floor down below ~0.09 albedo
    // luma so gear never lifts to chalk while dark-olive PAINT (the
    // calibrated gameplay_feel case, ~0.05-0.09) keeps most of its lift.
    + `		vehFloorL *= mix( 0.30, 1.0, smoothstep( 0.025, 0.09, vehLuma ) );
		vehFloorL *= uVehicleReadabilityScale;
`
    // <<< gameplay_feel r5
    // owner 2026-10-02 ("the camo and colours on the tank look so weird and not crisp"): the floor lifts the light a
    // plate RECEIVES, not its output. It used to bring every texel to one luminance along its hue, so in deep shade the
    // dark, base and pale tones of a camouflage converged into one muddy tone (desert 0.11 / 0.27 / 0.41 linear luma all
    // to ~0.21). Now vehFloorL is where the paint's MEAN tone lands (the map's last mip is the tile's mean paint) and
    // each texel lands in proportion to its own paint against it: the pattern keeps its light/dark contrast, solid
    // coats (no map) land exactly where they did, dark hardware stays dark.
    + `		float vehRefL = vehLuma;
		#ifdef USE_MAP
		vehRefL = max( dot( textureLod( map, vMapUv, ${VEHICLE_PAINT_MEAN_LOD.toFixed(1)} ).rgb * diffuse, vec3( 0.2126, 0.7152, 0.0722 ) ), 0.001 );
		#endif
`
    // a paint darker than VEHICLE_FLOOR_PAINT_REF lands by its own albedo (a received-light floor): dark schemes stay dark
    + `		float vehTargetL = vehFloorL * vehLuma / max( vehRefL, ${VEHICLE_FLOOR_PAINT_REF.toFixed(3)} );
		if ( vehOutL < vehTargetL ) {
			reflectedLight.indirectDiffuse += material.diffuseColor * ( ( vehTargetL - vehOutL ) / vehLuma );
		}
`
    // <<< gameplay_feel r4
    + `	}
	#endif
	{
`
    // owner 2026-10-02 ground occlusion (VEHICLE_GROUND_*): indirect light falls toward the ground along the vehicle's axis
    + `		vec3 vehWorldPos = cameraPosition + ( vec4( -vViewPosition, 0.0 ) * viewMatrix ).xyz;
		float vehHeight = dot( vehWorldPos - uVehGround.xyz, uVehUp );
		reflectedLight.indirectDiffuse *= mix( ${VEHICLE_GROUND_DARK.toFixed(3)}, 1.0,
			smoothstep( ${VEHICLE_GROUND_H0.toFixed(3)}, ${VEHICLE_GROUND_H1.toFixed(3)}, vehHeight ) );
	}
	#endif
	#ifdef COT_GEAR_CAVITY
	{
`
    // fleet lane 2026-10-08: a wheel inset sits at the bottom of a lightening hole or hub well, whose walls take most
    // of the light that reaches an open face (GEAR_CAVITY_*), after every lift above
    + `		reflectedLight.directDiffuse *= ${GEAR_CAVITY_DIRECT.toFixed(3)};
		reflectedLight.directSpecular *= ${GEAR_CAVITY_DIRECT.toFixed(3)};
		reflectedLight.indirectDiffuse *= ${GEAR_CAVITY_INDIRECT.toFixed(3)};
		reflectedLight.indirectSpecular *= ${GEAR_CAVITY_INDIRECT.toFixed(3)};
	}
	#endif
	{
`
    // (264) the camouflage suit over the armour takes its share of the light, after every lift above
    + `		reflectedLight.directDiffuse *= 1.0 - ${SUIT_SHADE_DIRECT.toFixed(3)} * vCotSuitShade;
		reflectedLight.directSpecular *= 1.0 - ${SUIT_SHADE_DIRECT.toFixed(3)} * vCotSuitShade;
		reflectedLight.indirectDiffuse *= 1.0 - ${SUIT_SHADE_INDIRECT.toFixed(3)} * vCotSuitShade;
		reflectedLight.indirectSpecular *= 1.0 - ${SUIT_SHADE_INDIRECT.toFixed(3)} * vCotSuitShade;
	}`,
  );
}

// Renderer stubs expose setupShadowMaterial but ignore its hook argument.
// Probe each context once so every material takes the correct registration
// path without duplicating capability checks at material creation sites.
const SHADOW_CONTEXT_SUPPORT = new WeakMap<object, boolean>();
export function supportsShadowHook(engineCtx: ShadowEngineContext | null | undefined): boolean {
  if (!engineCtx || typeof engineCtx.setupShadowMaterial !== 'function') return false;
  const cached = SHADOW_CONTEXT_SUPPORT.get(engineCtx);
  if (cached !== undefined) return cached;

  const probe = new THREE.MeshStandardMaterial();
  let supported = false;
  try {
    engineCtx.setupShadowMaterial(probe);
    supported = !!probe.defines?.USE_CSM;
  } catch {
    // A tooling stub that rejects real materials uses the direct hook path.
  }
  engineCtx.releaseShadowMaterial?.(probe);
  probe.dispose();
  SHADOW_CONTEXT_SUPPORT.set(engineCtx, supported);
  return supported;
}

/**
 * The registration each vehicle material was built with (vehicleMaterialSetup: createTankMaterials', the decorations'):
 * the cascade setup with the readability hook through the engine context, or the hook alone in a renderer stub, and the
 * shared program key.
 * 2026-10-04 (the vehicle-look lane): Material.clone() keeps none of it — three's MeshStandardMaterial.copy resets
 * `defines` to { STANDARD } (USE_CSM, CSM_CASCADES and CSM_FADE go) and Material.copy never copies onBeforeCompile or
 * customProgramCacheKey — so a cloned vehicle material (the track shoes, the thrown track, a profile's band finish, an
 * isolated gear role) fell back to three's plain directional loop: all four cascade suns at full intensity, each
 * unshadowed outside its own cascade (about four times the sun on a lit face), with neither the sun state nor the
 * vehicle tag the aerial pass reads (lighting.ts, vehicleOcclusion.ts). cloneVehicleMaterial joins a clone to exactly
 * the registration its source has; the clone is disposed and released like any vehicle material.
 * 2026-10-17 (the wheel-band lane; the owner: "in garage, on all tanks, i can see this weird shadow on wheels"): the
 * Garage's dormant energy skin (juggernautVisual.ts, on every pedestal tank since 16f624704) still made raw clones, so
 * every Garage tank pixel lost the vehicle tag, and since 045cdbed4 the ground occlusion (vehicleGroundOcclusion.ts)
 * took the untagged road wheels for ground under the hull: a dark band below the belly line on every wheel. The skin
 * now clones through here, and releases its clones through releaseVehicleMaterial.
 */
type VehicleMaterialSetup = <T extends THREE.Material>(material: T) => T;
type MaterialCompileHook = THREE.Material['onBeforeCompile'];
/** One registration family (vehicleMaterialSetup): its setup, the engine context it registers through and its release. */
interface VehicleMaterialFamily {
  readonly setup: VehicleMaterialSetup;
  readonly engineCtx: ShadowEngineContext | null | undefined;
  readonly cascaded: boolean;
  readonly release: ((material: THREE.Material) => boolean) | null;
}
/**
 * Each registered material's family (cloneVehicleMaterial re-registers its clones through the same setup,
 * cloneRehookedVehicleMaterial through the same engine context, releaseVehicleMaterial takes it out of the cascade
 * registry) and its own registration hook (the cascade hook with the readability hook chained after it).
 */
const VEHICLE_REGISTRATION = new WeakMap<THREE.Material, {
  readonly family: VehicleMaterialFamily;
  readonly hook: MaterialCompileHook;
}>();
/** The registered material a hook chain is compiling for, while runVehicleHookChain runs another material's chain. */
let vehicleCompileTarget: THREE.Material | null = null;

/**
 * One registration for a family of vehicle materials: the readability hook each material compiles with (`hookFor`
 * makes it per material) and the program key they share. Each material's registration hook compiles for the material
 * it is compiling: inside runVehicleHookChain, a registered clone compiles through its own registration — its own
 * cascade entry (three's CSM keys the shader it refreshes by the material in its hook's closure), its own sky-light
 * scale — under the source's later wrappers (the burn mask, the weapon wear, a profile's lift), which it keeps.
 */
function vehicleMaterialSetup(
  engineCtx: ShadowEngineContext | null | undefined,
  programKey: string,
  hookFor: (material: THREE.Material) => (shader: MaterialShader) => void,
  cascaded: boolean = supportsShadowHook(engineCtx),
): VehicleMaterialSetup {
  const family: VehicleMaterialFamily = {
    engineCtx,
    cascaded,
    release: cascaded && typeof engineCtx?.releaseShadowMaterial === 'function'
      ? (material: THREE.Material): boolean => engineCtx.releaseShadowMaterial?.(material) ?? false
      : null,
    setup: <T extends THREE.Material>(material: T): T => {
      const hook = hookFor(material);
      withSuitShadeDefault(material);
      if (cascaded && typeof engineCtx?.setupShadowMaterial === 'function') engineCtx.setupShadowMaterial(material, hook);
      else material.onBeforeCompile = hook;
      const registration = material.onBeforeCompile;
      VEHICLE_REGISTRATION.set(material, { family, hook: registration });
      material.onBeforeCompile = function (this: THREE.Material, shader, renderer) {
        const target = vehicleCompileTarget;
        const own = target && target !== material ? VEHICLE_REGISTRATION.get(target)?.hook : undefined;
        if (own) own.call(target, shader, renderer);
        else registration.call(this, shader, renderer);
      };
      material.customProgramCacheKey = () => programKey;
      return material;
    },
  };
  return family.setup;
}

/**
 * Register a vehicle material built outside createTankMaterials (the decorations' kit materials, a profile's re-hook,
 * the wreck's turret-ring well) with the bare readability hook, or the caller's `hook` built on it, and its program key,
 * so its clones (cloneVehicleMaterial) keep the cascade registration too. `cascaded`: the caller's own verdict on the
 * context (the decorations probe it once themselves), else probed here. (battle-retention-279) The one path a vehicle
 * material takes into the shadow rig: vehicleMaterialRegistrationPath.selftest fails on a direct setupShadowMaterial
 * call elsewhere under src/vehicles.
 */
export function registerVehicleMaterial<T extends THREE.Material>(
  engineCtx: ShadowEngineContext | null | undefined,
  material: T,
  programKey: string,
  cascaded: boolean = supportsShadowHook(engineCtx),
  hook: (shader: MaterialShader) => void = vehicleAmbientFloorHook,
): T {
  return vehicleMaterialSetup(engineCtx, programKey, () => hook, cascaded)(material);
}

/** Take a registered vehicle material (a clone a visual owns) out of the cascade registry before it is disposed. */
export function releaseVehicleMaterial(material: THREE.Material): boolean {
  const release = VEHICLE_REGISTRATION.get(material)?.family.release;
  VEHICLE_REGISTRATION.delete(material);
  return release ? release(material) : false;
}

/**
 * Run `source`'s whole compile hook chain for `target`, a clone drawing in its place (cloneVehicleMaterial): the
 * source's wrappers apply, and the registration at the chain's root is the target's own (vehicleMaterialSetup).
 */
export function runVehicleHookChain(
  source: THREE.Material,
  target: THREE.Material,
  shader: MaterialShader,
  renderer: THREE.WebGLRenderer,
): void {
  const outer = vehicleCompileTarget;
  vehicleCompileTarget = target;
  try { source.onBeforeCompile.call(target, shader, renderer); }
  finally { vehicleCompileTarget = outer; }
}

/** Whether a material holds its own vehicle registration (vehicleMaterialSetup; the fleet registration audit reads it). */
export function isVehicleMaterialRegistered(material: THREE.Material): boolean {
  return VEHICLE_REGISTRATION.has(programVariantOrigin(material));
}

/** What the bare readability hook binds (vehicleAmbientFloorHook): the scene's whole sky light. */
const VEHICLE_WHOLE_SKY = { value: 1 } as const;

/**
 * Chain a profile's shader patch after a vehicle material's compile hook — its registration (the cascade, the readability
 * hook and the vehicle tag) and every wrapper already on it — under the patch's own program key.
 * 2026-10-17 (the wheel-band lane, round 2): profiles that assigned their patch as the whole hook (the Abrams' pad grime,
 * the KF51's track ceiling, the Merkava's void pockets) dropped the cascade hook of a registered material: USE_CSM stayed
 * defined and its uniforms never bound, so those tracks drew near-black in battle and, since the Garage's energy skin
 * clones registered materials, on the Garage pedestal too.
 * 2026-10-18 (round 3): the patch keeps the sky light the hook it replaced compiled — the bare readability hook's
 * whole sky (or none of the hook's scale at all: the burnt wreck) — not the material's own trim, which the replaced
 * hook never bound (the Abrams' track bands 1 -> 0.12, the KF51's 1 -> 0.06 otherwise): the cascade comes back and the
 * sky light stays as it was.
 */
export function chainVehicleMaterialHook<T extends THREE.Material>(
  material: T,
  programKey: string,
  patch: (shader: MaterialShader) => void,
): T {
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = function (this: THREE.Material, shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.uVehEnvScale = VEHICLE_WHOLE_SKY;
    patch(shader);
  };
  material.customProgramCacheKey = () => programKey;
  return material;
}

/**
 * The vehicle's own shader switches, which three's copy drops with the rest of the defines and a clone keeps (the wheel
 * paint's floor). The cascade's defines (USE_CSM, CSM_*, COT_CLOUD_SHADE) belong to the registration and come back
 * with it. COT_NO_FIELD_DUST (2026-10-24, transitions-249; the owner: rubber stays rubber): the tyres', tracks', mats'
 * and glass's opt-out of the field dust, which the Garage hero's dormant energy skins (clones) dropped, dusting them.
 * COT_RUBBER_TILES (274): the rubber's broken-up tile (RUBBER_TILES_GLSL), kept by the hull's rubber (tankFactoryCore
 * separateHullRubber clones it), so skirts and flaps lose the repeat with the tyres. (279) A switch only a shader reads
 * sits in a `shader-text` region here, in its hook and where a material sets it: the CPU steps' keys mask those
 * (tools/changed-only/shader-text.mjs), so a shader-only edit re-runs only the GPU steps.
 */
const VEHICLE_SHADER_SWITCHES = ['COT_WHEEL_PAINT_READABILITY', 'COT_GEAR_CAVITY', 'COT_VEHICLE_FLOORLESS', 'COT_NO_FIELD_DUST',
  // shader-text:begin rubber-tiles
  'COT_RUBBER_TILES'
  // shader-text:end rubber-tiles
] as const;

/**
 * A clone of a cascade-registered material outside vehicleMaterialSetup: a dev build and the node receipts say so; the
 * public build drops the check with its callers (each guarded by import.meta.env DEV).
 */
const UNREGISTERED_CASCADE_CLONES = new WeakSet<THREE.Material>();
function reportUnregisteredCascadeClone(source: THREE.Material): void {
  const defines = (source as { defines?: Record<string, unknown> }).defines;
  if (!defines || !('USE_CSM' in defines) || UNREGISTERED_CASCADE_CLONES.has(source)) return;
  UNREGISTERED_CASCADE_CLONES.add(source);
  console.error('[vehicle material] a clone of a cascade-registered material outside vehicleMaterialSetup loses '
    + 'USE_CSM: its pixels lose the sun state and the vehicle tag (register it with registerVehicleMaterial)', source.name || source.type);
}

/**
 * Clone a vehicle material into its source's cascade registration, readability hook, program key and switches.
 * `configure` runs on the clone before it is registered (2026-10-05, tank-accessories lane): an alpha-tested clone
 * (an equipment leaf or net card) sets its map and alphaTest there, so the cascade setup builds the map's
 * coverage-preserving mip chain exactly as it does for a foliage material.
 */
export function cloneVehicleMaterial<T extends THREE.Material>(source: T, configure?: (clone: T) => void): T {
  const clone = source.clone() as T;
  const sourceDefines = (source as { defines?: Record<string, unknown> }).defines;
  for (const key of VEHICLE_SHADER_SWITCHES) {
    if (!sourceDefines || !(key in sourceDefines)) continue;
    const target = clone as { defines?: Record<string, unknown> };
    target.defines = { ...target.defines, [key]: sourceDefines[key] };
  }
  configure?.(clone);
  // a battle build's program-variant twin (engine/programVariants.ts) registers through its original
  const setup = VEHICLE_REGISTRATION.get(programVariantOrigin(source))?.family.setup;
  if (setup) return setup(clone);
  // a material from outside vehicleMaterialSetup (a stub's, a receipt's, a profile's hook-only material): it keeps its
  // hooks, which a plain clone drops; a cascade registration cannot follow it there
  if (import.meta.env?.DEV !== false) reportUnregisteredCascadeClone(source);
  clone.onBeforeCompile = source.onBeforeCompile;
  clone.customProgramCacheKey = source.customProgramCacheKey;
  return clone;
}

/**
 * A cloned visual's own copy of one of its source's materials (cloneTankVisual): the same parameters, defines, maps and
 * user data, joined to the source's registration family (its own cascade entry and sky-light scale) under the source's
 * whole compile chain as it stands now (the profile patches, the night-lens mask, the unlit tag) and its program key,
 * so the two draw with one program while every uniform, burn mask and dent stays the copy's own. The source must be
 * pristine: a burn mask a wreck installed belongs to its own visual.
 */
export function copyVehicleMaterial<T extends THREE.Material>(source: T): T {
  if (source.userData.__burnU) throw new Error('a burnt vehicle material cannot be copied for another visual');
  if (programVariantOrigin(source) !== source) throw new Error('a program-variant twin cannot be copied for another visual');
  return copyIntoRegistration(source, VEHICLE_REGISTRATION.get(source)?.family, { ownDefines: true });
}

/**
 * (far-hull-273) The far hull's one material (farHullDraw.ts): a copy of `carrier`, one of the visual's own materials,
 * joined to its registration family (its own cascade entry and sky-light scale) under the carrier's whole compile chain
 * as it stands (the profile patches, the burn mask a battle's prewarm put on, the unlit tag) and then `patch`, under the
 * carrier's program key and `keySuffix`. Unlike copyVehicleMaterial the carrier may carry its visual's disarmed burn
 * hook: the copy belongs to the same visual and draws only while it is intact (the far LOD never shows on a wreck), so it
 * takes the same burn driver (applyBurnHook then finds it owned, and wraps nothing again). (279) It keeps none of the
 * carrier's own switches (the far program reads each piece's from its record). Null outside a family (a stub's material).
 */
export function farHullVehicleMaterial<T extends THREE.Material>(
  carrier: T, patch: (shader: MaterialShader) => void, keySuffix: string,
): T | null {
  const source = programVariantOrigin(carrier) as T;
  const family = VEHICLE_REGISTRATION.get(source)?.family;
  if (!family) return null;
  // (274) a paint whose searchlight lens is in its own mesh carries the night mask; the far draw lights that lens in its
  // own emission slot, so the copy skips the mask (engine/nightEmissionMaterial.ts) and the lamps never drive it
  return copyIntoRegistration(source, family, { ownDefines: false, carryBurn: true, patch, keySuffix,
    configure: (clone) => { if (clone.userData.nightEmissionMask === true) clone.userData.nightEmissionMask = false; } });
}

/** (279) The one raw clone behind both copies above (vehicleMaterialRawClone): joined to `family` under the source's whole
 *  chain, then `patch`, and its key + `keySuffix`; `ownDefines` keeps the source's defines, `carryBurn` its burn driver. */
function copyIntoRegistration<T extends THREE.Material>(source: T, family: VehicleMaterialFamily | undefined,
  options: { ownDefines: boolean; carryBurn?: boolean; configure?: (clone: T) => void; patch?: (shader: MaterialShader) => void;
    keySuffix?: string }): T {
  const burnU = source.userData.__burnU;
  const clone = source.clone() as T;
  delete clone.userData.__burnU;
  options.configure?.(clone);
  const defines = (source as { defines?: Record<string, unknown> }).defines;
  if (defines && options.ownDefines) (clone as { defines?: Record<string, unknown> }).defines = { ...defines };
  const chain = source.onBeforeCompile, key = `${source.customProgramCacheKey()}${options.keySuffix ?? ''}`, patch = options.patch;
  if (family) {
    family.setup(clone);
    clone.onBeforeCompile = function (this: THREE.Material, shader, renderer) {
      const outer = vehicleCompileTarget;
      // the compile hook names its own material to the family's shared setup for the duration of the call (not an alias)
      // oxlint-disable-next-line typescript/no-this-alias
      vehicleCompileTarget = this;
      try { chain.call(this, shader, renderer); }
      finally { vehicleCompileTarget = outer; }
      patch?.(shader);
    };
  } else {
    // the cascade setup keys the shader it refreshes by the material in its hook's closure: outside a family a copy
    // would take its source's entry over (reportUnregisteredCascadeClone)
    if (defines && 'USE_CSM' in defines) throw new Error('an unregistered cascade material cannot be copied for another visual');
    if (patch) throw new Error('a patched copy needs a registration family');
    clone.onBeforeCompile = chain;
  }
  clone.customProgramCacheKey = () => key;
  if (options.carryBurn && burnU) clone.userData.__burnU = burnU;
  if (UNLIT_VEHICLE_TAGGED.has(source)) UNLIT_VEHICLE_TAGGED.add(clone);
  return clone;
}

/** The image-based-light scale a vehicle material's own program applies (vehicleEnvScaleUniform's reading). */
export function vehicleEnvScaleOf(material: THREE.Material): number {
  return vehicleEnvScaleUniform(material).value;
}

/**
 * A cloned visual's hold on its vehicle's shared camouflage textures (the entry createTankMaterials acquires): taken
 * at the clone's texture quality, so a closer clone promotes the entry in place as a fresh build would, and released
 * with the clone.
 */
export function acquireTankTextureLease(
  spec: MaterialTankSpec,
  engineCtx: ShadowEngineContext | null | undefined,
  quality: string,
  camoPattern: string | null,
): { release(): void } {
  const shared = acquireSharedTextures(spec, engineCtx?.anisotropy || 8, normalizeMaterialTextureQuality(quality), camoPattern);
  let held = true;
  return { release() { if (held) { held = false; releaseSharedTextures(shared); } } };
}

/** The program key of a material compiled through the bare readability hook (the decorations', a profile's re-hook). */
const VEHICLE_BARE_HOOK_KEY = 'veh-ambient-floor-v2';

/**
 * A profile's re-hooked clone, registered: a clone of a vehicle material that compiles the bare readability hook under
 * the program key 'veh-ambient-floor-v2' — what the profiles re-attached by hand after Material.clone() — through its
 * source's cascade registration. Like the hand re-hook it keeps none of the source's shader switches and takes the
 * scene's whole sky light (no per-material trim), so a renderer stub (the Gallery, the boards) compiles exactly what
 * it did; under the cascades the clone now lights with its own cascade, takes the cascade shadows and writes the sun
 * state and the vehicle tag.
 * 2026-10-17 (the wheel-band lane, round 2; the owner: "in garage, on all tanks, i can see this weird shadow on
 * wheels"): the hand re-hook left the cascade registration behind, so the Patton's camouflaged wheel discs, the KF51's
 * tyres and the other re-hooked running gear drew untagged, and the ground occlusion (vehicleGroundOcclusion.ts) took
 * them for ground under the hull: the dark band under the belly line, in the Garage and in battle.
 */
export function cloneRehookedVehicleMaterial<T extends THREE.Material>(source: T, configure?: (clone: T) => void): T {
  const clone = source.clone() as T;
  configure?.(clone);
  const family = VEHICLE_REGISTRATION.get(programVariantOrigin(source))?.family;
  if (!family && import.meta.env?.DEV !== false) reportUnregisteredCascadeClone(source);
  return registerVehicleMaterial(family?.engineCtx, clone, VEHICLE_BARE_HOOK_KEY, !!family?.cascaded);
}

/**
 * A profile's re-hook of a material it found on its own build (a retone by colour): a registered vehicle material keeps
 * its registration — assigning it the bare hook dropped its cascade hook (USE_CSM defined, the cascade uniforms never
 * bound) — and anything else takes the bare readability hook, as the hand re-hook did.
 */
export function rehookVehicleMaterial<T extends THREE.Material>(material: T): T {
  return VEHICLE_REGISTRATION.has(material) ? material : registerVehicleMaterial(null, material, VEHICLE_BARE_HOOK_KEY, false);
}

/**
 * Draw a vehicle material without the readability floors and the ground occlusion (COT_VEHICLE_FLOORLESS): the light it
 * receives, as a hookless material draws it, under its registration — the cascade, the sun state and the vehicle tag
 * stay. 2026-10-17 (the wheel-band lane, round 2): the profiles' void pockets, bores and deliberately floorless wheels
 * were raw clones left without any hook (or a set material's hook emptied), so they drew untagged.
 */
export function setVehicleMaterialFloorless<T extends THREE.Material>(material: T): T {
  const surface = material as T & { defines?: Record<string, unknown> };
  surface.defines = { ...surface.defines, COT_VEHICLE_FLOORLESS: 1 };
  material.needsUpdate = true;
  return material;
}

/** A floorless re-hooked clone (cloneRehookedVehicleMaterial, setVehicleMaterialFloorless): what a profile's raw, hookless clone drew. */
export function cloneFloorlessVehicleMaterial<T extends THREE.Material>(source: T, configure?: (clone: T) => void): T {
  return cloneRehookedVehicleMaterial(source, (clone) => {
    setVehicleMaterialFloorless(clone);
    configure?.(clone);
  });
}

/** The light-immune flat parts tagUnlitVehicleMaterials has tagged (a part shared by two builds takes the tag once). */
const UNLIT_VEHICLE_TAGGED = new WeakSet<THREE.Material>();

/**
 * Tag the unlit parts a tank draws (the light-immune flat class: an opaque MeshBasicMaterial — the KF51's mud flaps and
 * fender boards, the bore discs) wherever the cascades run: each writes the vehicle alpha an unshadowed lit vehicle pixel
 * does (engine/vehicleOcclusion.ts tagUnlitVehiclePixels), its own colour untouched.
 * 2026-10-18 (the wheel-band lane, round 3): such a part never takes the cascade setup, so it wrote a card's alpha (1),
 * and the ground occlusion took the KF51's flaps for ground under the hull — a straight edge across them at the belly
 * + 2 cm, the band the registered materials no longer draw.
 */
export function tagUnlitVehicleMaterials(engineCtx: ShadowEngineContext | null | undefined, root: THREE.Object3D): void {
  if (!supportsShadowHook(engineCtx)) return;
  root.traverse((object) => {
    for (const material of ([] as THREE.Material[]).concat((object as THREE.Mesh).material ?? [])) {
      // (battle-spikes-253) a material that writes no colour has no pixel to tag: the tanks' shared shadow-proxy material
      // (tankFactoryCore PROC_SHADOW_MAT, colorWrite false, drawn only into the cascades through its depth material) took
      // the hook from the first tank built, and the hook made every later tank's proxies inadmissible to their articulated
      // shadow batch (engine/articulatedShadowBatch.ts: three's own onBeforeCompile only) — three proxy draws a tank a
      // cascade in every battle instead of one
      if (!(material instanceof THREE.MeshBasicMaterial) || material.transparent || material.colorWrite === false
        || UNLIT_VEHICLE_TAGGED.has(material)) continue;
      UNLIT_VEHICLE_TAGGED.add(material);
      const compile = material.onBeforeCompile, programKey = `${material.customProgramCacheKey()}|veh-unlit-tag`;
      material.onBeforeCompile = function (this: THREE.Material, shader, renderer) {
        compile.call(this, shader, renderer);
        tagUnlitVehiclePixels(shader);
      };
      material.customProgramCacheKey = () => programKey;
    }
  });
}

/**
 * Build the full material set for one tank.
 * @param {object} spec TankSpec (reads spec.visual palette hints)
 * @param {object} engineCtx EngineCtx (§2.8) — setupShadowMaterial + anisotropy
 * @param {number} camoSeed deterministic seed (stowage jitter etc.; textures are per-spec)
 * @returns {object} { hull, wheels, rubber, detail, dark, glass, barrel, canvasCloth,
 *   wood, trackL, trackR, trackTexL, trackTexR, trackLinkM, decal(kind), burnt, dispose() }
 */
export function createTankMaterials(
  spec: MaterialTankSpec,
  engineCtx: ShadowEngineContext | null | undefined,
  _camoSeed: number,
  quality: string = 'high',
  camoPattern: string | null = null,
) {
  const setup = vehicleMaterialSetup(engineCtx, 'veh-ambient-floor-v5', (material) => {
    // each material (and each clone cloneVehicleMaterial registers here) scales the sky light by its own authored
    // envMapIntensity, read live (vehicleEnvScaleUniform)
    const envScale = vehicleEnvScaleUniform(material);
    return (shader: MaterialShader): void => {
      vehicleAmbientFloorHook(shader);
      shader.uniforms.uVehEnvScale = envScale;
    };
  });
  const aniso = engineCtx?.anisotropy || 8;

  const disposables: Array<THREE.Material | THREE.Texture> = [];
  const track = <T extends THREE.Material | THREE.Texture>(resource: T): T => {
    disposables.push(resource);
    return resource;
  };

  // PERF r3: static wreck, battle AI, player, and garage-preview tiers are
  // resolution-bounded in QUALITY_SIZES; authored inspection callers retain
  // the full tier. Keep `low` explicit here: falling through to `high` made
  // every transient world-wreck collapse bake 2048/1024 canvases that were
  // immediately discarded.
  const shared = acquireSharedTextures(
    spec,
    aniso,
    normalizeMaterialTextureQuality(quality),
    camoPattern,
  );
  let materialSetDisposed = false;
  const { camoTex, normalTex, roughTex } = shared;
  if (!camoTex || !normalTex || !roughTex) {
    throw new Error(`vehicle material cache entry ${shared.cacheKey} is incomplete`);
  }

  // Matte military paint over rolled steel: normal map carries panel lines /
  // welds / bolts / casting; a whisper of clearcoat lets sky light streak
  // across big plates; vertex colors carry the baked dust/AO gradient.
  // r8: envMapIntensity 0.55 across the painted set — full-strength IBL
  // washed the procedural fleet a milky pastel next to the Abrams
  // (whose composite runs at 0.6), the core of the "CAD clay" cohesion
  // critique. Clearcoat trimmed with it.
  // lighting_post r3 (round 3, major #1b): hulls rendered ~2 stops darker
  // than terrain under the new denser shadows — roughness 0.95 -> 0.78
  // (CARC paint sheen under strong keys) and envMapIntensity 0.55 -> 0.75 so
  // the IBL share follows the ambient stack. (The companion camo-palette
  // luminance raise is deferred to the materials owner — the camo_spotting
  // r3 palette rework landed this same round and must not be double-tuned.)
  // camo_spotting r4 (critic: T-34-85 summer "dominated by pale cream on the
  // entire upper hull", factory/summer greens "light and minty"): measured by
  // live A/B on the garage pedestal — with roughness 1 / env 0 / clearcoat 0
  // the same "cream" glacis renders as fully saturated patterned paint, so
  // the wash was never in the palette: the 0.12 clearcoat + 0.75 IBL + GGX
  // (roughnessMap dips to ~0.23 effective) laid a white specular film over
  // every up-facing plate under the warm key. Matte field paint: clearcoat
  // down to a trace, base roughness up a step, env trimmed toward the r8
  // level. Shade readability no longer needs the extra IBL — the
  // gameplay_feel r4/r5 view-fill + shadow floors in vehicleAmbientFloorHook
  // now guarantee it (they postdate the lighting_post r3 env raise).
  const hull = track(setup(new THREE.MeshPhysicalMaterial({
    map: camoTex, roughnessMap: roughTex, roughness: 0.88, metalness: 0.05,
    normalMap: normalTex, normalScale: new THREE.Vector2(1.3, 1.3),
    // lighting_post r4: sheen without white-deck — NO clearcoatRoughnessMap
    // (map dips spike the lobe and blow flat rear fenders to mirror-white).
    clearcoat: 0.05, clearcoatRoughness: 0.65,
    specularIntensity: 0.55,               // r4: grazing F90 film off up-tilted plates
    vertexColors: true, envMapIntensity: 0.5,
  })));

  // CAMO PATTERN SECTION: wheel dishes and fittings are scheme-painted — the
  // colors derive from the ACTIVE pattern (not the factory palette) and the
  // materials register on the shared entry so pattern switches re-tint them
  // live (r1: lime-green road wheels under winter whitewash).
  const patVis = patternVisual(spec, shared.patternId);
  // tank_models r1 (critic: Tiger wheels "blue-black glossy plastic"): the
  // 0.8-roughness base under the multiplying roughnessMap dipped effective
  // GGX to ~0.3 pockets, and envMapIntensity 0.55 mirrored the blue PMREM sky
  // off every dish in the wheel-bay shade. Painted road wheels are dusty
  // matte — roughness up, env cut to the trackLink level.
  // Launch night 2026-10-08 (worldibl's shade read of the M1A2 with the trims live: the dishes at 0.25 fell 28 % to
  // below the terrain's shade; the fleet wheel close-ups: at 0.25 an M1's shaded dishes sit at 0.69 of the skirt paint
  // beside them, at 0.5 at 0.94): the dishes take the hull's own sky trim, 0.5, so painted wheels read as the hull's
  // paint in the same light (the recessed rows 0.4, keeping their 0.8 share).
  const wheels = track(setup(new THREE.MeshStandardMaterial({
    color: new THREE.Color(cssRGB(wheelRgbOf(patVis))),
    roughness: 0.92, metalness: 0.08, roughnessMap: roughTex,
    normalMap: normalTex, normalScale: new THREE.Vector2(0.4, 0.4),
    envMapIntensity: 0.5,
  })));
  wheels.defines = { ...wheels.defines, COT_WHEEL_PAINT_READABILITY: 1 };
  stampSchemeFinish(wheels);
  // Recessed rows of an interleaved (Schachtellaufwerk) wheel stack: same
  // scheme paint pushed into shadow so the layers separate visually (r5).
  const wheelsRecessed = track(setup(new THREE.MeshStandardMaterial({
    color: new THREE.Color(cssRGB(wheelDarkRgbOf(patVis))),
    roughness: 0.94, metalness: 0.06, roughnessMap: roughTex,
    normalMap: normalTex, normalScale: new THREE.Vector2(0.4, 0.4),
    envMapIntensity: 0.4,
  })));
  wheelsRecessed.defines = { ...wheelsRecessed.defines, COT_WHEEL_PAINT_READABILITY: 1 };
  stampSchemeFinish(wheelsRecessed);
  // camo_spotting r3: lifted off near-black so lighting models tire rings
  // instead of silhouetting them (Tiger bullseye critique).
  // Launch night 2026-10-08 (wave 289: "no rubber tyres"; the coordinator: "real road-wheel tyres are near-black under
  // dust, so dusty dark grey is right and pale grey is not"): the tyres had three's default sky reflection (1), which
  // mirrored the sky round every tread and read pale grey. Dusty rubber takes 0.3 of it.
  // Art fixes 230 (owner 2026-10-21: "rubber all over the place, including for flaps, mudguards, and tyres, need proper
  // textures"): the tyres, flaps, mudguards, mats and skirts drawn in this rubber carry rubberSurface.ts's detail maps over
  // the palette tone (grime and dust, glazed wear, pebble grain), on UVs in metres (tankFactoryCore applyRubberSurfaceUVs).
  const rubberMaps = rubberSurfaceMaps();
  const rubber = track(setup(new THREE.MeshStandardMaterial({
    color: 0x292a28, roughness: 1.0, metalness: 0.0, envMapIntensity: 0.3,
    map: track(canvasTex(rubberMaps.albedo, { srgb: false, aniso, repeat: true })),
    roughnessMap: track(canvasTex(rubberMaps.roughness, { srgb: false, aniso, repeat: true })),
    normalMap: track(canvasTex(rubberMaps.normal, { srgb: false, aniso, repeat: true })),
    normalScale: new THREE.Vector2(0.65, 0.65),
  })));
  rubber.userData.rubberSurface = true;
  // VH.05 (240; owner 2026-10-21, "rubber all over the place ... need proper textures"): the rubber carries its own grime
  // and dust in rubberSurface.ts's maps, so the field-dust term leaves it out; a second dust film would wash the tyres
  // pale grey (launch night 2026-10-08: "dusty dark grey is right and pale grey is not").
  rubber.defines = { ...rubber.defines, COT_NO_FIELD_DUST: 1 };
  // shader-text:begin rubber-tiles
  // 274 (t80-skirts-274; Kevin: "the texture repeating is too jarring"): its 0.4 m tile, broken up (RUBBER_TILES_GLSL)
  rubber.defines.COT_RUBBER_TILES = 1;
  // shader-text:end rubber-tiles
  // Fleet lane 2026-10-08: the wheel insets (lightening holes, hub wells, bolt heads in the well) take the rubber's paint
  // with a cavity's light (COT_GEAR_CAVITY) and little of the sky, so a hole reads as a hole in the Garage and the field.
  const rubberCavity = track(setup(new THREE.MeshStandardMaterial({
    color: 0x292a28, roughness: 0.98, metalness: 0.0, envMapIntensity: 0.15,
  })));
  rubberCavity.defines = { ...rubberCavity.defines, COT_GEAR_CAVITY: 1 };
  // Accessories must never read as raw #000 blockout: scheme-tinted fittings
  // and gunmetal hardware, both with roughness variation.
  // r9 (camo white-deck major): the old 0.66-roughness/0.28-metalness combo
  // turned every LARGE flat fitting into a sky mirror at grazing angles — the
  // T-34-85 engine access plate and the T-90M deck-grille louvers rendered
  // bare WHITE under the garage key in every pattern (Fresnel -> 1 at grazing
  // + roughnessMap dipping effective GGX to ~0.3), so the scheme tint that
  // repaintEntry applies was invisible. Fittings are brush-painted over steel:
  // matte, same response family as the wheels (0.8/0.1), env trimmed.
  // (Measured: at 0.85/0.10 the grazing Fresnel sheen STILL washed the plate
  // — the hull only survives the same key because it runs roughness 1.0 with
  // a dark map. Fittings paint matches the hull's fully-matte response.)
  const detail = track(setup(new THREE.MeshStandardMaterial({
    color: new THREE.Color(cssRGB(detailRgbOf(patVis))),
    roughness: 1.0, metalness: 0.04, roughnessMap: roughTex,
    normalMap: normalTex, normalScale: new THREE.Vector2(0.35, 0.35),
    envMapIntensity: 0.25,
  })));
  // Wheel-bay / sponson-underside ambient occlusion: near-black matte panels
  // that give running gear a shadowed pocket to read against (r5 hard gate).
  const shadow = track(setup(new THREE.MeshStandardMaterial({
    color: 0x0b0c0a, roughness: 0.98, metalness: 0.0,
  })));
  const paintableRecs: PaintableRecord[] = [
    { m: wheels, kind: 'wheels' },
    { m: wheelsRecessed, kind: 'wheelsDark' },
    { m: detail, kind: 'detail' },
  ];
  // Gun-metal (muzzle brake / bare-steel fittings): roughness floor raised
  // 0.55 -> 0.70 (lighting_post r1) — with the multiplying roughnessMap the
  // old base dipped the effective GGX roughness to ~0.25-0.3 and the barrel
  // top blew to a clipped pure-white specular spike under the field sun.
  // r9 (camo white-deck major, second half): default envMapIntensity 1.0 +
  // metalness 0.45 mirrored the bright PMREM zenith off big HORIZONTAL dark
  // plates — the T-90M's engine-deck grille base read light gray from the
  // garage camera while small vertical hardware looked fine. Gunmetal on a
  // fighting vehicle is dusty and near-diffuse; keep the tone, kill the sky
  // mirror.
  const dark = track(setup(new THREE.MeshStandardMaterial({
    // r3: hue pulled off the blue-grey — 0x33383a leaned navy under the sky
    // env and cool key light; neutral warm gunmetal keeps fittings in the
    // same family as the dust/steel gear.
    color: 0x36342f, roughness: 0.9, metalness: 0.18, roughnessMap: roughTex,
    envMapIntensity: 0.22,
  })));
  // Individual track-link pads: worn dusty steel, clearly lighter than the
  // shadowed band behind them so the run reads as articulated links up close.
  // r7: metalness dropped 0.38 -> 0.16 and roughness raised — under the field
  // sun the old values fired a glossy-black-plastic specular off sprockets
  // and link pads; worn track steel is dusty and near-diffuse.
  // r10 (critic: "blue-violet specular tint on sprocket/idler wraps — reads
  // anodized"): the default envMapIntensity 1.0 mirrored the blue PMREM sky
  // off every link/sprocket. Worn track steel is dusty near-diffuse — env
  // response cut hard, metalness trimmed, color nudged toward dust brown.
  // tank_models r1: color pulled to dust-brown iron and env cut again — the
  // 0.22 sky response still tinted whole link runs blue-violet in wheel-bay
  // shade ("blue-tinted duplo bricks" critique).
  // tank_models r2 (critic major: Leo 2A7 "near-side track renders light
  // desert-tan while the far track is dark steel"): the 0x57503f dust-brown
  // pads flared warm TAN under direct key light while the shaded far side
  // kept the dark band read — one vehicle, two apparent track materials.
  // Neutral dark iron with only a hint of dust keeps both sides in the same
  // family under any lighting.
  // tank_models r4 (Leo 2A7 "desert-tan rear track against dark track
  // elsewhere on the same vehicle"): 0x46423a link pads bounced to pale sand
  // under direct sun while the band texture stayed near-black — one run read
  // as two materials. Pads pulled down into the band's own tonal family.
  // Round 5 per-material surfaces (2026-10-08): worn iron rather than painted plastic, a quarter metallic and a step
  // smoother (0.84 x the map; was 0.95 / 0.08), so links, ribs and sprocket teeth take a dull steel sheen where the
  // sun rakes them; the sky response stays cut (0.1) for the r10 / tank_models r1 blue-tint reasons above.
  const trackLink = track(setup(new THREE.MeshStandardMaterial({
    color: 0x353634, roughness: 0.84, metalness: 0.22, roughnessMap: roughTex,
    envMapIntensity: 0.1,
  })));
  // Spare track links carried as stowage/armor: dark oily track steel — the
  // light-grey trackLink shade read as unpainted plastic sprue racked on the
  // Tiger turret sides (r6); the live run needs the lighter tone, spares don't.
  const spareTrack = track(setup(new THREE.MeshStandardMaterial({
    // r3: roughness floor raised / metalness cut — with the multiplying
    // roughnessMap the 0.85 base dipped to sparkling flecks on idler/sprocket
    // recess faces (the T-90M "navy sparkle" read under the closeup key).
    // Round 5 (2026-10-08): the same worn iron as the live links (0.84 / 0.22 / 0.1, was 0.94 / 0.08 / 0.06), still
    // well above the 0.85 base whose map dips sparkled.
    color: 0x353634, roughness: 0.84, metalness: 0.22, roughnessMap: roughTex,
    envMapIntensity: 0.1,
  })));
  // VEH-13 (2026-10-15; blind critics m1: spare links read as "flat untextured grey blocks with no grousers, pins,
  // paint or rust"): the stowed spare links, and only they (the live run, the running gear and the other track-steel
  // dressing keep `spareTrack`), take a weathered map over the same dark oily steel: rust bloom in the hollows, oil
  // darkening, steel worn bright at every face's edges, so the shoe plates, barrels and grousers read apart.
  const spareLink = track(setup(new THREE.MeshStandardMaterial({
    color: 0xffffff, map: track(spareLinkWearTexture(aniso)), roughness: 0.93, metalness: 0.1, roughnessMap: roughTex,
    envMapIntensity: 0.06,
  })));
  // Optics / headlight lenses: smoked dark-olive glass (round 3, 2026-10-07). The old smooth blue-grey MIRROR
  // (0x2a3540, metalness 0.85, full env) fired the PMREM sky as the most saturated blue on the vehicle. Critics:
  // T-90M "the optics are flat, saturated royal-blue patches", Oplot "the saturated blue box on the turret roof",
  // Type 99A "flat cyan/blue rectangular patches ... leftover UI or placeholder texture". The Pershing, Challenger
  // and Leopard families had each patched it locally (the 'glass calm-down' lineage). The shared lens now takes
  // that smoked tint fleet-wide: a dark faintly green body, a soft sheen at close range, and almost no sky mirror.
  // Round 4 (2026-10-07; wave 215 on the Type 99A turret top: "the periscope or sight housings beside the machine gun
  // show perfectly flat blue glass with no reflection", on its broad forward windows seen from above): at grazing
  // incidence the round-3 pane still mirrored about twice as much sky as it showed paint (three's DFG terms at N.V
  // 0.1-0.2: sky 0.058-0.068 against paint 0.029), one flat patch of sky blue. Matte smoked glass: rougher, almost
  // dielectric, a quarter of the sky (sky:paint 0.43 at grazing, 0.12 face-on), the same smoked tint.
  const glass = track(setup(new THREE.MeshStandardMaterial({
    color: 0x343b34, roughness: 0.58, metalness: 0.08, envMapIntensity: 0.16,
  })));
  glass.defines = { ...glass.defines, COT_NO_FIELD_DUST: 1 }; // VH.05: lenses and vision blocks stay clear
  // Gun tube: painted in the vehicle scheme like the hull — crews paint the
  // tube, only the muzzle brake stays bare steel (routed to the dark bucket).
  // Uses the same box-projected camo map as the shell so it never reads as an
  // untextured black prop, with a gentle normal so sleeve clamps still catch.
  // camo_spotting r4: same matte-paint family as the hull (the tube is
  // scheme-painted) — the 0.72 base fired the hull's specular film along the
  // top of the tube under the garage key.
  const barrel = track(setup(new THREE.MeshStandardMaterial({
    map: camoTex, roughness: 0.8, metalness: 0.08, roughnessMap: roughTex,
    normalMap: normalTex, normalScale: new THREE.Vector2(0.5, 0.5),
    vertexColors: true, envMapIntensity: 0.45,
  })));
  // tank_models r7 (critic: "solid cream rectangular prism" stowage on the
  // Challenger 2 bustle/deck + K2 turret side): 0x59543f is warm-biased —
  // under the ~4.5x warm key + ACES it tonemapped to flat CREAM while the
  // hull camo stayed green, so every canvas bundle read as an unpainted
  // placeholder primitive. OD canvas is duller, darker and green-biased.
  const usesSchemeTintedCanvas = spec.id === 't72b3m_2022' || spec.id === 'bmpt_terminator2';
  const canvasCloth = track(setup(new THREE.MeshStandardMaterial({
    color: usesSchemeTintedCanvas
      ? new THREE.Color(cssRGB(canvasRgbOf(patVis)))
      : 0x42452f,
    // Round 5 per-material surfaces (2026-10-08; wave 264: "no material difference between rubber, steel and canvas"):
    // woven cotton duck scatters light and mirrors none of the sky, so cloth keeps a tenth of it (0.1, was 0.25, the
    // painted fittings' own response): bags, tarps and bedrolls go dead matte beside the paint's soft grazing sheen.
    roughness: 0.97, metalness: 0.0,
    bumpMap: roughTex, bumpScale: 0.5, envMapIntensity: 0.1,
    // sealed check 2026-09-13: cloth is thin and seen from both sides —
    // single-sided ghillie strips, tarps and aprons vanished from behind and
    // exposed the hull through the suit as the camera orbited.
    side: THREE.DoubleSide,
  })));
  // The T-72B3M family uses broad modeled canvas aprons and bustle packs.
  // Keep those surfaces map-free (the profile owns that rule), but tint the
  // dedicated cloth material with every active camouflage so winter/desert
  // paints do not leave factory-green rectangles behind. The darker solid
  // tint preserves a readable canvas-vs-armor hierarchy without repeating a
  // full camouflage atlas on each local-UV bag or panel.
  if (usesSchemeTintedCanvas) {
    paintableRecs.push({ m: canvasCloth, kind: 'canvas' });
  }
  // FSP-06 (owner 2026-09-25, material roles): pale sand-khaki canvas for desert / IDF soft kit — the
  // Merkava family's "pale kit" tarps, bustle packs, shelf cloth and rolled loads had ridden the hull camo
  // because the only cloth in the vocabulary was the OD canvas above (their author's note: "pale sand kit
  // + strap seams instead"). Fixed tone, never repainted: real IDF kit stays khaki under any scheme. Kept
  // under the hull's value on Sinai Grey (#6f7566) so it reads as kit, not as a lit hull face.
  const canvasPale = track(setup(new THREE.MeshStandardMaterial({
    color: 0x66604a, roughness: 0.97, metalness: 0.0,
    bumpMap: roughTex, bumpScale: 0.5, envMapIntensity: 0.1, // round 5: dead-matte cloth, as the OD canvas above
    side: THREE.DoubleSide,
  })));
  for (const rec of paintableRecs) shared.paintable.add(rec);
  const wood = track(setup(new THREE.MeshStandardMaterial({
    // round 4 (2026-10-07; wave 215 on the M60A1: "the crate reads as varnished mahogany furniture"): matte, greyer,
    // weathered issue-crate wood (was 0x6b543a, a warm stain at roughness 0.88 under the full sky env)
    color: 0x5f5648, roughness: 0.95, metalness: 0.0, envMapIntensity: 0.12,
    bumpMap: roughTex, bumpScale: 0.3,
  })));
  // Unditching logs (2026-10-07, tank-accessories round 4; wave 214 on the T-90M: "a smooth orange or peach tube. Give
  // it bark, end grain and a darker brown"; wave 216 on the PT-91: "a smooth brown tub"): the plain wood tone above lit
  // to peach under the warm key and could not tell bark from end grain. Logs carry their own linear wood colours in
  // the vertex colour (accessoryPrimitives.barkLog `tinted`: grey-brown furrowed bark, pale sapwood round a warmer
  // heart, darker rings), over a white, fully matte, sky-blind base; sawn ends, rings and bark share this one draw.
  const bark = track(setup(new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.97, metalness: 0.0,
    bumpMap: roughTex, bumpScale: 0.6, envMapIntensity: 0.18,
  })));
  // Charred wreck: a baked scorched variant of the CAMO map (soot blotches +
  // rising streaks over the darkened pattern) instead of the r2 flat clay
  // color — plus a patchy ember emissiveMap that tankFactory pulses/cools
  // over the first ~20 s of the wreck (emissiveIntensity is animated there).
  const burnt = track(setup(new THREE.MeshStandardMaterial({
    // The destroyed maps are genuinely deferred. Every Garage visual used to
    // allocate and retain a 1024² char atlas plus its ember atlas even though
    // the material is never presented there. Battle warming still builds and
    // uploads the exact same maps before rollout; prepareBurnt is also the
    // synchronous correctness fallback if a diagnostic skips that warm.
    map: null, roughness: 0.94, metalness: 0.16, roughnessMap: roughTex,
    normalMap: normalTex, normalScale: new THREE.Vector2(0.9, 0.9),
    emissive: 0xff5a18, emissiveIntensity: 0.018, emissiveMap: null,
  })));
  burnt.defines = { ...burnt.defines, COT_NO_FIELD_DUST: 1 }; // VH.05: the wreck keeps its char
  const prepareBurnt = () => {
    ensureBurntTextures(shared, aniso);
    if (!shared.burntTex || !shared.emberTex) {
      throw new Error(`vehicle material cache entry ${shared.cacheKey} has no burnt textures`);
    }
    if (burnt.map === shared.burntTex && burnt.emissiveMap === shared.emberTex) return;
    burnt.map = shared.burntTex;
    burnt.emissiveMap = shared.emberTex;
    // USE_MAP and USE_EMISSIVEMAP are program defines. Force one relink when
    // the deferred atlases first attach; the covered battle warm owns it.
    burnt.needsUpdate = true;
  };
  // effects_combat r3: lift the charred albedo floor ~1.3x (color multiplier
  // above white) so wrecks read as scorched steel rather than a silhouette
  // in overcast/shadowed framings.
  // r5: 1.3 -> 1.5 with the lifted char stack above — scorched steel, not a
  // light-swallowing silhouette (r4 "black hole against sunlit grass").
  // r7 (critic critical: wreck reads "bone-white/cream" where this fallback
  // is sunlit): 1.5 over the pale scorched-camo bake rendered lit panels as
  // bleached bone. 0.72 puts the rare fallback swap in the same charcoal
  // family as the shader burn mask (real wrecks char DARK).
  burnt.color.setScalar(0.72);
  // r5 WORLD-SPACE TRIPLANAR charred sampling: the burnt swap must work on
  // ANY mesh, including meshes whose palette-atlas UVs collapse whole
  // faces to a few texels — with plain UV sampling those wrecks rendered as
  // a featureless black slab with the ember pockets magnified into giant
  // soft red "spotlight" blobs (r4 wreck-closeup major). Triplanar in world
  // space gives every wreck the same soot/char frequency regardless of UV
  // layout or model unit scale; wrecks are static, so no texture swim.
  // 2026-10-17 (the wheel-band lane, round 2): chained after the registration with the floors off, as the hook it replaced
  // drew it — assigned as the whole hook it dropped the cascade hook (USE_CSM defined, the cascade uniforms never bound)
  // and the vehicle tag of every fallback-burnt wreck panel.
  setVehicleMaterialFloorless(burnt);
  chainVehicleMaterialHook(burnt, 'burnt-triplanar-r6', (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBwPos;\nvarying vec3 vBwNrm;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec4 bwp = vec4( transformed, 1.0 );
  vec3 bwn = objectNormal;
  #ifdef USE_INSTANCING
    bwp = instanceMatrix * bwp;
    bwn = mat3( instanceMatrix ) * bwn;
  #endif
  vBwPos = ( modelMatrix * bwp ).xyz;
  vBwNrm = normalize( mat3( modelMatrix ) * bwn );
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vBwPos;
varying vec3 vBwNrm;
vec4 burntTri( sampler2D m, vec3 p, vec3 n, float sc ) {
  vec3 w = pow( abs( n ), vec3( 3.0 ) );
  w /= ( w.x + w.y + w.z + 1e-4 );
  return texture2D( m, p.zy * sc ) * w.x +
         texture2D( m, p.xz * sc ) * w.y +
         texture2D( m, p.xy * sc ) * w.z;
}`)
      .replace('#include <map_fragment>', `{
  vec4 sampledDiffuseColor = burntTri( map, vBwPos, vBwNrm, 0.34 );
  diffuseColor *= sampledDiffuseColor;
}`)
      .replace('#include <emissivemap_fragment>', `{
  vec4 emissiveColor = burntTri( emissiveMap, vBwPos + vec3( 3.7, 1.3, 8.1 ), vBwNrm, 0.21 );
  totalEmissiveRadiance *= emissiveColor.rgb;
  // r1 wreck ambient floor: shadowed flanks of a wreck read as featureless
  // pure-black slabs (destroy_2s/5s/25s near flank). A small albedo-scaled
  // fill keeps the soot gradients/panel structure readable from any angle
  // while staying far below the sun-lit side's response.
  totalEmissiveRadiance += diffuseColor.rgb * 0.125; // r5: shadow-side floor up
}`);
  });

  // Independent L/R UV transforms share the immutable image Source, so Three
  // can retain one GPU texture without coupling either side's scrolling.
  const trackTexL = track(canvasTex(shared.trackCanvas, { aniso, repeat: true }));
  const trackTexR = track(trackTexL.clone());
  // r10: metalness 0.3 + full env fired the blue-sky mirror off the band's
  // grazing faces (anodized-purple wrap critique) — dusty steel instead.
  const trackMatOpts = { roughness: 0.92, metalness: 0.1, envMapIntensity: 0.1 };
  const trackL = track(setup(new THREE.MeshStandardMaterial({
    map: trackTexL, bumpMap: trackTexL, bumpScale: 0.5, ...trackMatOpts })));
  const trackR = track(setup(new THREE.MeshStandardMaterial({
    map: trackTexR, bumpMap: trackTexR, bumpScale: 0.5, ...trackMatOpts })));
  // VH.05 round 2 (240 blind critic): the track iron keeps its own dirt; the field-dust term washed it pale cream
  for (const iron of [trackL, trackR, trackLink, spareTrack, spareLink]) iron.defines = { ...iron.defines, COT_NO_FIELD_DUST: 1 };

  const marking = vehicleMarkingRecord(spec);
  const decalCache = new Map<string, THREE.MeshStandardMaterial>();
  const decalTextureLeases: SootTextureLease[] = [];
  /** A provisional decal's one wait (PaintedDecal): when 'Cot UI' loads, redraw its canvas and upload it in the same
   *  callback; a load that brings no face drops it. A final decal waits for nothing. The set's dispose does not drop it
   *  (fix-up r1): a copy of the decal's material (cloneTankVisual) draws this texture after the set is gone, and a
   *  texture nothing draws is never uploaded, so the re-bake costs it one canvas redraw. */
  const rebakeWhenUiFaceLoads = (painted: PaintedDecal, texture: THREE.CanvasTexture): void => {
    const redraw = painted.redraw;
    if (!painted.needsUiFace || !redraw || !document.fonts || document.fonts.check(MARKING_UI_FACE)) return;
    document.fonts.load(MARKING_UI_FACE).then((faces) => {
      if (!faces.length) return;
      redraw();
      texture.needsUpdate = true;
    }).catch(() => {});
  };
  const decal = (kind: string, text?: string | null): THREE.MeshStandardMaterial => {
    const key = `${marking.markingCode}:${kind}:${text || ''}`;
    if (!decalCache.has(key)) {
      // (the soot is drawn, never lettered: its shared texture is final at once)
      const lease = kind === 'soot' && engineCtx
        ? acquireSootTexture(engineCtx, aniso, () => canvasTex(paintDecal(kind, text, marking).canvas, { aniso }))
        : null;
      let t: THREE.CanvasTexture;
      if (lease) {
        decalTextureLeases.push(lease);
        t = lease.texture;
      } else {
        const painted = paintDecal(kind, text, marking);
        t = track(canvasTex(painted.canvas, { aniso }));
        rebakeWhenUiFaceLoads(painted, t);
      }
      const m = track(setup(new THREE.MeshStandardMaterial({
        map: t, transparent: true, roughness: 0.8, metalness: 0.1,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
        depthWrite: false,
      })));
      decalCache.set(key, m);
    }
    const material = decalCache.get(key);
    if (!material) throw new Error(`vehicle decal ${key} was not created`);
    return material;
  };

  // One semantic material vocabulary for builders, live audits and asset
  // generation. Names are diagnostic only; roles are the stable contract.
  // In particular, wheel paint and camouflage guards stay distinct from
  // working track steel/rubber so palette cleanup cannot erase side armor.
  tagVehicleMaterial(hull, 'armorPaint', 'armor-paint');
  tagVehicleMaterial(wheels, 'wheelPaint', 'wheel-paint');
  tagVehicleMaterial(wheelsRecessed, 'wheelPaint', 'wheel-paint-recessed');
  tagVehicleMaterial(rubber, 'tireRubber', 'tire-rubber');
  tagVehicleMaterial(rubberCavity, 'tireRubber', 'tire-rubber-cavity');
  tagVehicleMaterial(detail, 'fittingPaint', 'fitting-paint');
  tagVehicleMaterial(dark, 'gunmetal', 'gunmetal');
  tagVehicleMaterial(shadow, 'gearShadow', 'gear-shadow');
  tagVehicleMaterial(trackLink, 'trackSteel', 'track-steel');
  tagVehicleMaterial(spareTrack, 'trackSteel', 'spare-track-steel');
  tagVehicleMaterial(spareLink, 'trackSteel', 'spare-link-steel');
  tagVehicleMaterial(glass, 'opticGlass', 'optic-glass');
  tagVehicleMaterial(barrel, 'armorPaint', 'barrel-paint');
  tagVehicleMaterial(canvasCloth, 'canvas', 'canvas');
  tagVehicleMaterial(canvasPale, 'canvasPale', 'canvas-pale');
  tagVehicleMaterial(wood, 'wood', 'wood');
  tagVehicleMaterial(bark, 'wood', 'bark');
  tagVehicleMaterial(burnt, 'burnt', 'burnt');
  tagVehicleMaterial(trackL, 'trackBand', 'track-band-left');
  tagVehicleMaterial(trackR, 'trackBand', 'track-band-right');

  // Fittings are assembled after the material set is created, outside the
  // main hull/turret merge that normally owns boxUV(). Publish the fleet
  // repeats-per-metre density on every mapped paint material so a fitting can
  // project one continuous, physically scaled camouflage field over its
  // complete merged shell. Without this contract each primitive retained its
  // stock 0..1 UV island, squeezing the entire camouflage atlas onto every
  // roof-tower plate, fork arm and bearing drum. Round 35: the density is the
  // same constant every hull projects with (camoWorldScale.ts), so a pattern
  // reads at one world size on hull, turret and fittings alike.
  const camoUvScale = CAMO_UV_REPEATS_PER_M;
  for (const material of [hull, barrel]) {
    material.userData = {
      ...(material.userData || {}),
      camoProjection: 'vehicle-scale-box-uv',
      camoUvScale,
    };
  }

  return {
    hull, wheels, wheelsRecessed, rubber, rubberCavity, detail, dark, shadow, trackLink, spareTrack, spareLink, glass, barrel,
    canvasCloth, canvasPale, wood, bark, burnt,
    trackL, trackR, trackTexL, trackTexR,
    trackLinkM: 0.165 * 4, // meters of track per full texture repeat (4 links)
    prepareBurnt,
    decal,
    dispose() {
      // once (2026-11-02 audit R5): a second dispose released the shared entry's ref again
      if (materialSetDisposed) return;
      materialSetDisposed = true;
      for (const rec of paintableRecs) shared.paintable.delete(rec);
      for (const resource of disposables) {
        if ('isMaterial' in resource && resource.isMaterial) {
          engineCtx?.releaseShadowMaterial?.(resource);
        }
        resource.dispose();
      }
      for (const lease of decalTextureLeases) lease.release();
      releaseSharedTextures(shared);
    },
  };
}

// ---------------------------------------------------------------------------
// Shader-driven wreck burn mask (effects_combat r6)
// ---------------------------------------------------------------------------
// The r5 wreck pipeline swapped whole meshes to the shared `burnt` material on
// a staggered timer (charQueue). The critic verdict: "staged char swap pops
// per-mesh with a hard boundary — half coal-black, half pristine camo split on
// a mesh seam — and by 2.5 s the wreck is a matte black void", plus the popped
// turret flew as "a flat unlit pure-black cutout with a pristine painted
// barrel still attached" (the swap staging is per-mesh and random, so a barrel
// could stay painted while its turret charred).
//
// This factory replaces the binary swap with a CONTINUOUS burn front computed
// in the fragment shader ON CLONES OF THE TANK'S OWN MATERIALS:
//  - world-space value noise + a top-down height ramp drive a single ignition
//    front that sweeps the whole vehicle over ~2.1 s — it crosses mesh seams
//    smoothly, so there is never a half-and-half wreck;
//  - the sweeping front itself GLOWS ember-hot (uBurnGlow, decays over ~2 s):
//    panels visibly scorch while burning, and the airborne popped turret is
//    fire-lit from within instead of reading as an unlit silhouette;
//  - the final char keeps ~30% of panels at partial burn (noise-capped mask):
//    desaturated darkened paint remnants — a burnt VEHICLE, not a coal cutout;
//  - ember pockets throb in fully-charred seams via uBurnEmber (driven by the
//    wreck ember timer in tankFactory.syncFromState).
// One shared uniforms object per tank drives every clone, so the whole wreck
// animates in lockstep and stepped/frozen captures land mid-sweep correctly.
// (fx 8p, 2026-10-10, wave 356: "a material swap, not fire damage") the front no
// longer sweeps the vehicle top-down in ~2 s: it spreads out of the fire (the
// turret ring) by distance over seconds once the fire has taken hold, behind a
// grey soot edge, glowing only near the fire in its first second; the gun's
// overhang chars last and least; the finished wreck is r7's.

const BURN_COMMON_GLSL = `
uniform float uBurnT;
uniform float uBurnSeed;
uniform vec3 uBurnO;
uniform vec4 uBurnK;
uniform float uBurnLo;
uniform float uBurnHi;
uniform float uBurnGlow;
uniform float uBurnEmber;
varying vec3 vBrnW;
float brnHash( vec3 p ) { return fract( sin( dot( p, vec3( 17.13, 113.7, 41.7 ) ) ) * 43758.5453 ); }
float brnNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  float n000 = brnHash( i );
  float n100 = brnHash( i + vec3( 1.0, 0.0, 0.0 ) );
  float n010 = brnHash( i + vec3( 0.0, 1.0, 0.0 ) );
  float n110 = brnHash( i + vec3( 1.0, 1.0, 0.0 ) );
  float n001 = brnHash( i + vec3( 0.0, 0.0, 1.0 ) );
  float n101 = brnHash( i + vec3( 1.0, 0.0, 1.0 ) );
  float n011 = brnHash( i + vec3( 0.0, 1.0, 1.0 ) );
  float n111 = brnHash( i + vec3( 1.0, 1.0, 1.0 ) );
  return mix( mix( mix( n000, n100, f.x ), mix( n010, n110, f.x ), f.y ),
              mix( mix( n001, n101, f.x ), mix( n011, n111, f.x ), f.y ), f.z );
}
`;

const BURN_DIFFUSE_GLSL = `
float brnM = 0.0;
float brnBand = 0.0;
float brnKeep = 0.0;
float brnNear = 0.0;
float brnAge = -1.0;
if ( uBurnT >= 0.0 ) {
  vec3 bp = vBrnW * 1.9 + vec3( uBurnSeed );
  float brnN = brnNoise( bp ) * 0.62 + brnNoise( bp * 2.9 + 11.3 ) * 0.38;
  // (fx 8p, wave 356: "a blotchy dissolve ... orange patches over the camouflage, gun included ... uniformly rust by
  // 2 s ... a material swap"; r6/r7 swept one top-down front over the whole vehicle in 2.4 s from the kill) the char
  // spreads out of the fire: from the turret ring (uBurnO, where a kill's fire burns) across the hull by distance,
  // ragged with the noise, a little sooner upward (fire and soot climb) and later down the running gear; it starts once
  // the fire has taken hold (uBurnK.y s: the kill and a cook-off's toss read in the vehicle's own paint) and reaches the
  // hull's far end (uBurnK.x m out) over uBurnK.z s (~5 s a cook-off, ~8 s a plain kill or a burn-out)
  vec3 brnV = vBrnW - uBurnO;
  float brnR = max( uBurnK.x, 0.5 );
  float brnD01 = length( vec3( brnV.x, brnV.y * ( brnV.y > 0.0 ? 0.6 : 1.4 ), brnV.z ) ) / brnR;
  // what reaches out past the hull's footprint at and above the deck (the gun's overhang) chars last and least
  float brnLimb = smoothstep( 1.0, 1.3, length( brnV.xz ) / brnR ) * smoothstep( -0.6, 0.0, brnV.y );
  // the front: quick round the fire, slowing as it reaches across the hull (all of it by uBurnK.z s after the fire takes
  // hold); a coherent front with a ragged edge (the noise a quarter of the reach: r6's half of a 0.8 span made the char a
  // blotchy dissolve), the soot's lead (0.2) keeping everything in its own paint until the fire takes hold. (fx 9, wave
  // 405: "char comes late and all at once") its reach grows as the root of the time, so the charred AREA grows steadily
  // from the fire's first moment rather than sweeping most of the hull in its last second and a half
  float brnTau = max( uBurnT - uBurnK.y, 0.0 ) / max( uBurnK.z, 0.5 );
  float brnThr = brnD01 + brnN * 0.25 + 0.2 + 0.3 * brnLimb;
  float brnX = 1.7 * sqrt( brnTau ) - brnThr;
  brnM = smoothstep( 0.0, 0.24, brnX );
  // the char follows a grey soot edge: the paint greys and darkens ahead of it, never an orange line across the paint
  float brnSoot = smoothstep( 0.0, 0.24, brnX + 0.2 );
  // seconds since the char reached this point (< 0: not yet): an ember crack's own clock
  brnAge = ( brnTau - ( brnThr / 1.7 ) * ( brnThr / 1.7 ) ) * uBurnK.z;
  // the fire's own neighbourhood, the only place the front glows
  brnNear = 1.0 - smoothstep( 0.8, 2.6, length( brnV ) );
  // the ignition FRONT: a NARROW ragged edge right where the char is eating (it glows only near the fire: the emissive)
  brnBand = smoothstep( -0.035, 0.005, brnX ) * ( 1.0 - smoothstep( 0.02, 0.14, brnX ) )
    * ( 0.25 + 0.75 * smoothstep( 0.35, 0.78, brnNoise( vBrnW * 5.7 + vec3( uBurnSeed * 2.9 ) ) ) );
  // ~30% survivor panels: low-frequency noise caps the char so patches of
  // desaturated scorched paint survive the full burn (WoT wreck read); (fx 8p) the overhang keeps half its paint
  brnKeep = smoothstep( 0.60, 0.86, brnNoise( vBrnW * 0.85 + vec3( uBurnSeed * 1.7 + 5.1 ) ) );
  float brnCap = ( 1.0 - 0.46 * brnKeep ) * ( 1.0 - 0.5 * brnLimb );
  brnM *= brnCap;
  brnSoot *= brnCap;
  if ( brnSoot > 0.001 ) {
    float brnLum = dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) );
    // r7 char rework (critic: "real wrecks char DARK while retaining surface
    // detail"): the char MULTIPLIES the panel's own albedo toward charcoal
    // instead of replacing it with flat noise — camo edges, panel lines,
    // bolts and the normal/roughness response all survive under the soot,
    // just compressed dark. A low-frequency soot-tone noise varies the
    // multiplier panel to panel (patchy burn), and a small additive ash
    // floor guarantees no region ever clips to lightless black. Typical
    // paint (0.10-0.35 linear luma) lands at ~0.035-0.075 — charcoal-dark
    // in sun, still self-similar in shade.
    float brnTone = brnNoise( vBrnW * 3.1 + vec3( uBurnSeed * 2.3 ) );
    vec3 brnChar = diffuseColor.rgb * mix( vec3( 0.105, 0.090, 0.078 ), vec3( 0.27, 0.235, 0.20 ), brnTone )
      + vec3( 0.021, 0.018, 0.015 );
    // (fx 8p) the soot greys the paint ahead of the char (to the same scorched grey the char always passed through) and
    // darkens it in the band where the soot leads (gone once the char catches up: the finished wreck is r7's exactly)
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( brnLum ) * 0.62, max( brnM, brnSoot ) * 0.55 );
    diffuseColor.rgb *= 1.0 - 0.35 * max( brnSoot - brnM, 0.0 );
    diffuseColor.rgb = mix( diffuseColor.rgb, brnChar, brnM );
  }
}
`;

const BURN_EMISSIVE_GLSL = `
if ( uBurnT >= 0.0 ) {
  // sweeping ignition edge: ember-hot rim light on the panel being eaten; (fx 8p, wave 356: "orange patches over the
  // camouflage") only near the fire (brnNear) and only in the fire's first second (from the char's start there, brnT0:
  // the front reaching the threshold 0.2, (0.2 / 1.7)^2 of the spread after the fire takes hold); everywhere else the
  // front is the soot edge
  float brnT0 = uBurnK.y + 0.0138 * uBurnK.z;
  float brnFire = smoothstep( brnT0 - 0.25, brnT0, uBurnT ) * exp( -max( uBurnT - brnT0, 0.0 ) );
  totalEmissiveRadiance += vec3( 1.35, 0.38, 0.065 ) * brnBand * brnNear * brnFire * 1.2
    * ( 0.45 + 0.55 * brnNoise( vBrnW * 6.3 + vec3( uBurnSeed * 3.1 ) ) );
  // fireball wash: while the blast burns, charred surfaces carry a warm fill
  // so the popped turret / fresh wreck reads fire-lit, never a black cutout.
  // lighting_post r5 (critic MAJOR: "flying turret is a solid black
  // silhouette over the fireball"): the linear-in-brnM wash peaked at ~0.05
  // luminance — invisible after the ACES toe. pow(brnM,0.4)*0.62 lands
  // fully-charred faces at ~0.26 luminance (clearly fire-lit orange, under
  // bloom threshold) and reaches partially-charred panels early, while
  // staying exactly zero on unburned paint (keep it a brnM product — a
  // brnM-independent base term regressed a deck to black).
  // r7: 0.62 -> 0.34 — against the darker multiply-char albedo the old gain
  // FLOODED the whole wreck uniform orange for seconds (probe destroy_2_5s);
  // the wash must fire-light the toss beat, then hand the surface back to
  // the charred diffuse (uBurnGlow also decays 1.5 s -> 0.9 s, tankFactory).
  // fx 8g (the killcam critics after FX 7d/7e: "a flat salmon wash over the tank at 0.6-1.8 s"): the wash follows the
  // fireball's own heat — the square of the glow, so it lights the toss beat (~1.3 at +0.2 s) and is gone by ~1 s instead
  // of holding a salmon coat to ~1.8 s — and it flickers across the panels as fire light does (never one flat tone)
  totalEmissiveRadiance += vec3( 1.0, 0.42, 0.12 ) * uBurnGlow * uBurnGlow * 0.26 * pow( brnM, 0.4 )
    * ( 0.3 + 0.7 * brnNoise( vBrnW * 1.3 + vec3( uBurnSeed * 0.7 + uBurnT * 1.7 ) ) );
  // ember pockets smoldering in seams of the finished char (throb + cool)
  // r7: tighter pocket gate + ~half gain — pockets are seams, not a coat
  // fx 8i (wave 334a killcam: "flat orange polka-dot embers on the hull"): the pockets are cracks, not dots — the product
  // of two noises at different scales (ragged, elongated), gated tighter, deep red in their thin parts, and each one
  // breathing on its own phase rather than the whole hull pulsing as one
  float brnPkA = brnNoise( vBrnW * 4.7 + vec3( uBurnSeed * 4.9 + 3.7 ) );
  float brnPkB = brnNoise( vBrnW * vec3( 11.0, 3.1, 11.0 ) + vec3( uBurnSeed * 2.3 + 9.1 ) );
  float brnPk = smoothstep( 0.62, 0.9, brnPkA * brnPkB * 1.35 );
  float brnPkLive = 0.55 + 0.45 * sin( uBurnT * 2.1 + brnPkA * 19.0 );
  // (fx 8p, carrying dcore's wave 350 fix: "embers should glow and fade, not sit as static dots") a crack flares as the
  // char reaches it and cools over ~2.2 s, over a dull seam glow, all while the hull is hot (uBurnEmber: nothing before
  // the fire takes hold, cooling to nothing): a cold wreck has no glowing specks
  float brnPkGlow = brnAge > 0.0 ? smoothstep( 0.0, 0.25, brnAge ) * exp( -brnAge / 2.2 ) : 0.0;
  totalEmissiveRadiance += mix( vec3( 0.42, 0.05, 0.01 ), vec3( 0.8, 0.22, 0.04 ), brnPk ) * brnPk * brnM * uBurnEmber
    * brnPkLive * ( 1.0 - brnKeep ) * ( 0.35 + 1.6 * brnPkGlow );
  // shadow-side albedo floor: charred flanks keep their soot/panel gradients
  // readable from any angle (matches the old burnt material's wreck floor)
  // r7: 0.11 -> 0.19 — with the darker multiply-char albedo the shaded side
  // of a wreck needs a touch more ambient fill so soot gradients stay
  // readable from any bearing (never a lightless region, never a wash).
  totalEmissiveRadiance += diffuseColor.rgb * 0.19 * brnM;
}
`;

/**
 * Shared burn-driver uniforms for one tank visual. uBurnT < 0 disables the
 * whole mask (the clone renders identically to its source material).
 * @param {number} seed
 * @returns {object} uniform refs shared by every burn clone of the tank
 */
export function makeBurnUniforms(seed: number) {
  return {
    uBurnT: { value: -1 },
    uBurnSeed: { value: (seed % 1000) * 0.37 + 3.1 },
    // (fx 8p) the fire's place (world m, the turret ring at the kill) and the char's clock: x the hull's reach from it
    // (m), y the seconds before the fire takes hold, z the seconds its front takes to reach the hull's far end
    // (tankFactoryCore.ts startWreckPresentation sets both at the kill)
    uBurnO: { value: new THREE.Vector3() },
    uBurnK: { value: new THREE.Vector4(5, 1, 8, 0) },
    uBurnLo: { value: 0 },
    uBurnHi: { value: 2.6 },
    uBurnGlow: { value: 0 },
    uBurnEmber: { value: 0 },
    // the wreck's dents (destruction core, 2026-10-09; tankFactoryCore.ts planLiveCrumple): off until the kill plans them;
    // the hull's and the turret's frames are the rig groups' world matrices, by reference, and a dent is (centre, R²) and
    // (inward direction, depth) in that part's frame
    uCrOn: { value: 0 },
    uCrHullW: { value: new THREE.Matrix4() },
    uCrTurW: { value: new THREE.Matrix4() },
    uCrHull: { value: Array.from({ length: LIVE_HULL_DENTS }, () => new THREE.Vector4()) },
    uCrHullDir: { value: Array.from({ length: LIVE_HULL_DENTS }, () => new THREE.Vector4()) },
    uCrTur: { value: Array.from({ length: LIVE_TURRET_DENTS }, () => new THREE.Vector4()) },
    uCrTurDir: { value: Array.from({ length: LIVE_TURRET_DENTS }, () => new THREE.Vector4()) },
    // the scoped armour paint (262; game/armorAimOverlay.ts drives it): off (0) until the player scopes this vehicle
    // with the flashlight on; world → hull and world → turret combat frames; the turret frame's envelope (a point inside
    // it is the turret's); the counts (hull zones, turret zones, mantlet footprints) and their table
    uApOn: { value: 0 },
    uApHullInv: { value: new THREE.Matrix4() },
    uApTurInv: { value: new THREE.Matrix4() },
    uApTurMin: { value: new THREE.Vector3(1, 1, 1) },
    uApTurMax: { value: new THREE.Vector3(-1, -1, -1) },
    // each frame's cells' bounds (centre, half extents): their rounded box stands in for the cells' smooth surface
    uApHullC: { value: new THREE.Vector3() },
    uApTurC: { value: new THREE.Vector3() },
    uApHullH: { value: new THREE.Vector3() },
    uApTurH: { value: new THREE.Vector3() },
    // world → the gun's frame (its trunnion, +z along the barrel), and the barrel: from (x) gun-frame z, radius (y); 0 none
    uApGunInv: { value: new THREE.Matrix4() },
    uApGun: { value: new THREE.Vector2(0, 0) },
    uApCounts: { value: new THREE.Vector3(0, 0, 0) },
    uApZones: { value: null as THREE.DataTexture | null },
  };
}

/**
 * The scoped armour paint's zone table (262): a zone a run of this many RGBA float texels — its plate's plane (normal,
 * offset), six outline edge planes (unused: 0, 0, 0, -1) and its colour (rgb; a = 1 when sampled); after the zones, a
 * mantlet footprint two texels — its box's min (w: its zone) and max.
 */
export const ARMOR_PAINT_ZONE_TEXELS = 8;
export const ARMOR_PAINT_ZONE_EDGES = 6;
/** (267) Zone sets after the footprints, a texel each (up to four zones; -1 unused): a panel split between them names its
 * set. */
export const ARMOR_PAINT_SET_SLOTS = 64;
/** (267) Whole panels a spec's paint table holds (game/armorPaintPanels.ts, game/armorAimOverlay.ts): a panel some level eye
 * meets through another plate than its zone's reads its row, which the overlay sets to the plate along the current view. */
export const ARMOR_PAINT_PANEL_SLOTS = 1024;

/**
 * How the armour paint colours a material: 0 not at all (the barrel's paint, running gear, glass, the tyres' rubber,
 * wood), 1 the armour paint by its surface's way leaned on the cells' (plates), 2 fittings, the dark steel (grilles,
 * recesses, lights), canvas and the hull's rubber (skirts, flaps, mats: tankFactoryCore separateHullRubber) by where
 * they sit — the cells' rounded box there — so a box or a rim takes its place's zone, never one a face; 3 weapon steel the same, but only within the turret's cells or over its mantlet (a dark mantlet casting),
 * so a roof gun stays as bare as the main gun's barrel; 4 the hull's rubber as 2, its grain flattened under the colour
 * (its detail maps read as speckle through a tint: the blind critic, 262).
 */
export function armorPaintMode(mat: THREE.Material): number {
  const role = mat.userData?.appearanceRole;
  if (role === 'armorPaint') return mat.name === 'cot:barrel-paint' ? 0 : 1;
  // (263) canvas (a mantlet's boot, a tarp on the deck) by where it sits, as fittings: a boot over the mantlet left the
  // aim point untinted (the blind critics)
  if (role === 'fittingPaint' || role === 'canvas' || role === 'canvasPale') return 2;
  if (role === 'hullRubber') return 4;
  if (role === 'gunmetal') return mat.name === 'cot:weapon-steel' ? 3 : 2;
  return 0;
}

/**
 * The scoped armour flashlight as paint (262; owner, 2026-10-27: "check how camos apply ... that camo changes colour
 * depending on where the tank part is"): every fragment of the vehicle's own armour paint takes the colour of the armour
 * zone it lies in — the authored plate (glacis, lower plate, cheek, mantlet, side, roof, rear) as combatAnatomy's
 * nearestPlate judges a cell face, per point (sim/armorZones.ts zoneAt, the score zone plates trace with), in the hull's
 * or the turret's combat frame (the turret's where the point is inside the turret's envelope). The score is linear
 * between planes, so borders are straight. Only what is
 * seen is painted: no shell over the cells, nothing hidden behind skirts or ERA. Zone borders draw as anti-aliased
 * lines where the two best scores meet.
 */
const ARMOR_PAINT_COMMON_GLSL = `
uniform float uApOn;
uniform float uApPaint;
uniform mat4 uApHullInv;
uniform mat4 uApTurInv;
uniform vec3 uApTurMin;
uniform vec3 uApTurMax;
uniform vec3 uApHullC;
uniform vec3 uApTurC;
uniform vec3 uApHullH;
uniform vec3 uApTurH;
uniform mat4 uApGunInv;
uniform vec2 uApGun;
uniform vec3 uApCounts;
uniform sampler2D uApZones;
varying vec3 vApW;
varying vec3 vApN;
varying float vApZone;
`;

/**
 * (263) The vertex attribute a painted draw's panels carry (game/armorPaintPanels.ts): each connected triangle cluster's
 * one zone + 1, ARMOR_PAINT_PANEL_BARE for gear left bare, 0 for the per-point score. A draw without it reads 0 (the
 * hook's defaultAttributeValues).
 */
export const ARMOR_PAINT_ZONE_ATTRIBUTE = 'apZone';
export const ARMOR_PAINT_PANEL_BARE = -1;

const ARMOR_PAINT_VERTEX_GLSL = `
{
  vec4 apV = vec4( transformed, 1.0 );
  vec3 apNo = objectNormal;
  #ifdef USE_BATCHING
    apV = batchingMatrix * apV;
    apNo = mat3( batchingMatrix ) * apNo;
  #endif
  #ifdef USE_INSTANCING
    apV = instanceMatrix * apV;
    apNo = mat3( instanceMatrix ) * apNo;
  #endif
  vApW = ( modelMatrix * apV ).xyz;
  vApN = mat3( modelMatrix ) * apNo;
  vApZone = ${ARMOR_PAINT_ZONE_ATTRIBUTE};
}
`;

/**
 * The paint, per fragment (the notes in order of the code, kept out of the shader string, which ships in the boot chunk):
 * - (263) a baked panel (game/armorPaintPanels.ts) takes its cluster's one zone, so a border falls on a part's edge;
 *   below 0 a bare panel; 0 the per-point score. One value a triangle, so the branch is the same across a pixel quad.
 *   (267) A baked panel only reads its colour: none of the per-point terms below runs for it. A panel the bake found split
 *   between up to four zones (below ARMOR_PAINT_PANEL_BARE: its set, after the footprints in the table) keeps the
 *   per-point score and its borders, scoring those zones alone instead of every zone of its frame, in their frame.
 *   (267) A whole panel (below the sets' codes: its row after the sets) reads its row: its zone, and (274) the colour of
 *   the reticle's verdict at its centre for the current view and shell (game/armorAimOverlay.ts), its zone's colour
 *   until it has one. Then it is a baked panel.
 *   (267) A split panel whose scored zone does not face the eye takes the zone among its set the eye's line crosses,
 *   nearest the point (zoneAlongShot among its members): a casting split between the front and the roof at the front's
 *   top edge, seen level, reads the front across it. Its other zones only: a piece's cover is one of its own.
 * - The turret's frame: inside its envelope, or over its mantlet's footprint (a gun shield standing ahead of the cells).
 * - The part's own normal in the frame (the face's where it carries none; a face seen from behind, an open part's
 *   inside, faces the eye), leaned on the cells' smooth surface: the frame's cell bounds as a rounded box, whose normal
 *   is the gradient of the sum of q^4 (q the point's place in the bounds), so an ERA brick's facets, a skirt panel's thin
 *   edges or a curved casting take the zone the cells there face, never one a facet; a fitting's, the box's alone.
 * - Gear the armour does not cover takes no zone: the gun's barrel (a cylinder along the gun from just ahead of the turret
 *   and its mantlet, in the gun's own frame, so at any elevation) and, outside the turret, what stands above the hull's
 *   cells or past their ends (roof guns, antennas, tow gear).
 * - The mantlet's footprint first (Main's ruling, 262; sim/armorZones.ts zoneAt): a forward surface (n.z > 0.2) over a
 *   mantlet or gun-notch plate's footprint is that plate's, whatever the score; its border is the box's. apFootIn is how
 *   deep the point lies inside the footprint it lies deepest in (negative: how far outside the nearest).
 * - The border lines' margins, their derivatives taken outside the branches: a border is where the margin falls to 0
 *   across pixels; two plates tied over a whole area (one plane, one outline) draw none. Across a score border the
 *   colours meet half and half, so the edge is smooth, never a stair of pixels; inside a footprint only its border is a
 *   border. (264) A border draws its dark line only as far as the two zones' colours differ: two plates of one verdict
 *   meet without a seam (the blind critics' thin dark lines across one casting).
 * - The hull's rubber (mode 4) takes most of the way to a flat tone of its own darkness first: its grain maps showed
 *   through the colour as speckle, and a lighter tone read pastel beside the painted steel (three blind rounds). (263) The
 *   camo keeps a quarter of its light and shade (its blotches read as zone borders; every round preferred less of it),
 *   and its hue gives way, so a zone reads its own colour, never olive or salmon.
 */
const ARMOR_PAINT_DIFFUSE_GLSL = `
vec3 apColor = vec3( 0.0 );
float apMix = 0.0;
float apLine = 0.0;
float apFlat = 0.0;
int apBaked = int( floor( vApZone + 0.5 ) );
bool apWholePanel = apBaked <= ${ARMOR_PAINT_PANEL_BARE - 1 - ARMOR_PAINT_SET_SLOTS};
bool apPanel = apBaked > 0 || apWholePanel;
vec4 apRowT = vec4( -1.0 );
if ( uApOn > 0.5 && uApPaint > 0.5 && apBaked != ${ARMOR_PAINT_PANEL_BARE} ) {
  int apZone = apBaked - 1;
  if ( apWholePanel ) {
    int apRow = int( uApCounts.x + uApCounts.y + 0.5 ) * ${ARMOR_PAINT_ZONE_TEXELS} + 2 * int( uApCounts.z + 0.5 )
      + ${ARMOR_PAINT_SET_SLOTS} + ${ARMOR_PAINT_PANEL_BARE - 1 - ARMOR_PAINT_SET_SLOTS} - apBaked;
    apRowT = texelFetch( uApZones, ivec2( apRow, 0 ), 0 );
    apZone = int( apRowT.x + 0.5 );
  }
  int apOther = -1;
  float apPx = 1e3;
  float apBlendPx = 1e3;
  if ( !apPanel ) {
    int apHullN = int( uApCounts.x + 0.5 );
    int apZoneN = int( uApCounts.x + uApCounts.y + 0.5 );
    int apFootN = int( uApCounts.z + 0.5 );
    int apFoot0 = apZoneN * ${ARMOR_PAINT_ZONE_TEXELS};
    bool apSetted = apBaked < ${ARMOR_PAINT_PANEL_BARE};
    vec4 apSet = apSetted ? texelFetch( uApZones, ivec2( apFoot0 + 2 * apFootN - apBaked - 2, 0 ), 0 ) : vec4( -1.0 );
    vec3 apT = ( uApTurInv * vec4( vApW, 1.0 ) ).xyz;
    bool apTurret = uApCounts.y > 0.5 && all( greaterThanEqual( apT, uApTurMin ) ) && all( lessThanEqual( apT, uApTurMax ) );
    bool apOverFoot = false;
    for ( int f = 0; f < apFootN; f++ ) {
      vec4 apFa = texelFetch( uApZones, ivec2( apFoot0 + 2 * f, 0 ), 0 );
      vec3 apFb = texelFetch( uApZones, ivec2( apFoot0 + 2 * f + 1, 0 ), 0 ).xyz;
      if ( int( apFa.w + 0.5 ) >= apHullN && all( greaterThanEqual( apT, apFa.xyz ) ) && all( lessThanEqual( apT, apFb ) ) ) apOverFoot = true;
    }
    apTurret = apSetted ? int( apSet.x + 0.5 ) >= apHullN : apTurret || apOverFoot;
    mat4 apInv = apTurret ? uApTurInv : uApHullInv;
    vec3 apP = apTurret ? apT : ( uApHullInv * vec4( vApW, 1.0 ) ).xyz;
    vec3 apEye = ( apInv * vec4( cameraPosition, 1.0 ) ).xyz;
    vec3 apNs = mat3( apInv ) * vApN;
    vec3 apN = dot( apNs, apNs ) > 1e-8 ? normalize( apNs ) : normalize( cross( dFdx( apP ), dFdy( apP ) ) );
    if ( dot( apN, apEye - apP ) < 0.0 ) apN = -apN;
    vec3 apH = max( apTurret ? uApTurH : uApHullH, vec3( 0.05 ) );
    vec3 apQ = ( apP - ( apTurret ? uApTurC : uApHullC ) ) / apH;
    vec3 apBox = apQ * apQ * apQ / apH;
    apBox = dot( apBox, apBox ) > 1e-12 ? normalize( apBox ) : vec3( 0.0, 1.0, 0.0 );
    vec3 apLean = apN + 3.0 * apBox;
    apN = uApPaint > 1.5 || dot( apLean, apLean ) < 1e-6 ? apBox : normalize( apLean );
    vec3 apG = ( uApGunInv * vec4( vApW, 1.0 ) ).xyz;
    bool apGear = uApGun.y > 0.0 && apG.z > uApGun.x && dot( apG.xy, apG.xy ) < uApGun.y * uApGun.y
      || abs( uApPaint - 3.0 ) < 0.5 && apTurret && !apOverFoot && any( greaterThan( abs( apT - uApTurC ), uApTurH + 0.05 ) )
      || !apTurret && uApHullH.y > 0.0
        && ( apP.y > uApHullC.y + uApHullH.y + 0.1 || abs( apP.z - uApHullC.z ) > uApHullH.z + 0.1 );
    int apFrom = apTurret ? apHullN : 0;
    int apTo = apGear ? apFrom : apTurret ? apZoneN : apHullN;
    int apCount = apGear ? 0 : apSetted ? 4 : apTo - apFrom;
    float apBest = -1e9;
    float apSecond = -1e9;
    int apBestK = -1;
    int apSecondK = -1;
    for ( int i = 0; i < apCount; i++ ) {
      int k = apSetted ? int( floor( ( i == 0 ? apSet.x : i == 1 ? apSet.y : i == 2 ? apSet.z : apSet.w ) + 0.5 ) ) : apFrom + i;
      if ( k < 0 ) continue;
      vec4 apPl = texelFetch( uApZones, ivec2( k * ${ARMOR_PAINT_ZONE_TEXELS}, 0 ), 0 );
      float apFacing = dot( apPl.xyz, apN );
      if ( apFacing < ${ZONE_FACING_MIN.toFixed(4)} ) continue;
      float apGapOut = 0.0;
      for ( int e = 1; e <= ${ARMOR_PAINT_ZONE_EDGES}; e++ ) {
        vec4 apEd = texelFetch( uApZones, ivec2( k * ${ARMOR_PAINT_ZONE_TEXELS} + e, 0 ), 0 );
        apGapOut += max( 0.0, dot( apEd.xyz, apP ) + apEd.w );
      }
      float apScore = -abs( dot( apPl.xyz, apP ) + apPl.w ) - ${ZONE_OUTSIDE_WEIGHT.toFixed(4)} * apGapOut
        - ${ZONE_FACING_WEIGHT.toFixed(4)} * ( 1.0 - apFacing );
      if ( apScore > apBest ) {
        apSecond = apBest;
        apSecondK = apBestK;
        apBest = apScore;
        apBestK = k;
      } else if ( apScore > apSecond ) {
        apSecond = apScore;
        apSecondK = k;
      }
    }
    int apFootK = -1;
    float apFootIn = -1e3;
    for ( int f = 0; f < apFootN; f++ ) {
      vec4 apFa = texelFetch( uApZones, ivec2( apFoot0 + 2 * f, 0 ), 0 );
      int apFk = int( apFa.w + 0.5 );
      if ( apFk < apFrom || apFk >= apTo ) continue;
      vec3 apFb = texelFetch( uApZones, ivec2( apFoot0 + 2 * f + 1, 0 ), 0 ).xyz;
      vec3 apIn3 = min( apP - apFa.xyz, apFb - apP );
      float apIn = min( min( apIn3.x, apIn3.y ), min( apIn3.z, apN.z - ${MANTLET_FORWARD_NZ.toFixed(4)} ) );
      if ( apIn > apFootIn ) { apFootIn = apIn; apFootK = apFk; }
    }
    bool apForced = apFootK >= 0 && apFootIn > 0.0;
    apZone = apForced ? apFootK : apBestK;
    float apMargin = apSecond > -1e8 ? apBest - apSecond : 1e3;
    float apFootEdge = clamp( apFootIn, -1.0, 1.0 );
    float apMarginW = fwidth( apMargin );
    float apMarginPx = apMarginW > 1e-6 ? apMargin / apMarginW : 1e3;
    float apFootPx = abs( apFootEdge ) / max( fwidth( apFootEdge ), 1e-5 );
    apOther = apForced ? apBestK : apSecondK;
    apPx = apForced ? 1e3 : apMarginPx;
    if ( apFootK >= 0 && apFootK != apBestK && apFootPx < apPx ) { apPx = apFootPx; apOther = apForced ? apBestK : apFootK; }
    if ( !apForced && apSecondK >= 0 ) apBlendPx = apMarginPx;
    if ( apSetted && !apForced && apZone >= 0 ) {
      vec3 apD = normalize( apP - apEye );
      if ( -dot( texelFetch( uApZones, ivec2( apZone * ${ARMOR_PAINT_ZONE_TEXELS}, 0 ), 0 ).xyz, apD ) < ${ZONE_FACING_MIN.toFixed(4)} ) {
        float apReach = 1e9;
        int apCover = -1;
        for ( int i = 0; i < 4; i++ ) {
          int k = int( floor( ( i == 0 ? apSet.x : i == 1 ? apSet.y : i == 2 ? apSet.z : apSet.w ) + 0.5 ) );
          if ( k < 0 || k == apZone ) continue;
          vec4 apPl = texelFetch( uApZones, ivec2( k * ${ARMOR_PAINT_ZONE_TEXELS}, 0 ), 0 );
          float apAlong = dot( apPl.xyz, apD );
          if ( -apAlong < ${ZONE_FACING_MIN.toFixed(4)} ) continue;
          float apS = -( dot( apPl.xyz, apP ) + apPl.w ) / apAlong;
          vec3 apX = apP + apS * apD;
          bool apIn = true;
          for ( int e = 1; e <= ${ARMOR_PAINT_ZONE_EDGES}; e++ ) {
            vec4 apEd = texelFetch( uApZones, ivec2( k * ${ARMOR_PAINT_ZONE_TEXELS} + e, 0 ), 0 );
            if ( dot( apEd.xyz, apX ) + apEd.w > 0.001 ) { apIn = false; break; }
          }
          if ( apIn && abs( apS ) < apReach ) { apReach = abs( apS ); apCover = k; }
        }
        if ( apCover >= 0 ) { apOther = -1; apZone = apCover; apPx = 1e3; apBlendPx = 1e3; }
      }
    }
  }
  if ( apZone >= 0 ) {
    vec4 apPick = apRowT.y >= 0.0 ? vec4( apRowT.yzw, 1.0 )
      : texelFetch( uApZones, ivec2( apZone * ${ARMOR_PAINT_ZONE_TEXELS} + ${ARMOR_PAINT_ZONE_TEXELS} - 1, 0 ), 0 );
    vec3 apOwn = apPick.a > 0.5 ? apPick.rgb : vec3( 0.40, 0.45, 0.50 );
    apColor = apOwn;
    if ( apOther >= 0 ) {
      vec4 apNext = texelFetch( uApZones, ivec2( apOther * ${ARMOR_PAINT_ZONE_TEXELS} + ${ARMOR_PAINT_ZONE_TEXELS} - 1, 0 ), 0 );
      vec3 apNextC = apNext.a > 0.5 ? apNext.rgb : vec3( 0.40, 0.45, 0.50 );
      if ( apBlendPx < 1.5 ) apColor = mix( apNextC, apOwn, 0.5 + 0.5 * smoothstep( 0.0, 1.5, apBlendPx ) );
      apLine = ( 1.0 - smoothstep( 0.6, 1.8, apPx ) ) * clamp( 6.0 * distance( apNextC, apOwn ), 0.0, 1.0 );
    }
    apFlat = step( 3.5, uApPaint );
    apMix = 0.45;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.05 ), 0.85 * apFlat );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.1 ), 0.75 * ( 1.0 - apFlat ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( dot( diffuseColor.rgb, vec3( 0.299, 0.587, 0.114 ) ) ), 0.7 );
    diffuseColor.rgb = mix( diffuseColor.rgb, apColor, apMix );
    diffuseColor.rgb = mix( diffuseColor.rgb, apColor * 0.42, apLine * 0.8 );
  }
}
`;

const ARMOR_PAINT_EMISSIVE_GLSL = `
totalEmissiveRadiance += apColor * apMix * 0.08 * ( 1.0 - apLine );
`;

/** The dents a live wreck's hull and turret carry in the burn hook (wreckDents.ts plans them). */
export const LIVE_HULL_DENTS = 6;
export const LIVE_TURRET_DENTS = 4;

/**
 * The wreck's crumple in the vertex stage (destruction core, 2026-10-09; the owner: "destroyed vehicles should be crumpled
 * not just turn rusty"): a mesh drawn in the hull's or the turret's own frame (its world matrix is the rig group's — the
 * plates and fittings authored in that frame) takes that part's impact dents, (1 − r²/R²)² · depth along the dent's inward
 * direction, growing in over the blast's first 0.35 s; its normal follows the field's Jacobian so a dent reads in the light.
 * Instanced gear and meshes in frames of their own (wheels, track bands) are left as they are; the gun is bent on the CPU.
 */
const CRUMPLE_COMMON_GLSL = `
uniform float uBurnT;
uniform float uCrOn;
uniform mat4 uCrHullW;
uniform mat4 uCrTurW;
uniform vec4 uCrHull[ ${LIVE_HULL_DENTS} ];
uniform vec4 uCrHullDir[ ${LIVE_HULL_DENTS} ];
uniform vec4 uCrTur[ ${LIVE_TURRET_DENTS} ];
uniform vec4 uCrTurDir[ ${LIVE_TURRET_DENTS} ];
bool crSameFrame( mat4 a, mat4 b ) {
  vec4 d = abs( a[ 0 ] - b[ 0 ] ) + abs( a[ 1 ] - b[ 1 ] ) + abs( a[ 2 ] - b[ 2 ] ) + abs( a[ 3 ] - b[ 3 ] );
  return max( max( d.x, d.y ), max( d.z, d.w ) ) < 1e-4;
}
`;

const CRUMPLE_NORMAL_GLSL = `
vec3 crD = vec3( 0.0 );
#ifndef USE_INSTANCING
if ( uBurnT >= 0.0 && uCrOn > 0.5 ) {
  bool crHull = crSameFrame( modelMatrix, uCrHullW );
  bool crTur = !crHull && crSameFrame( modelMatrix, uCrTurW );
  if ( crHull || crTur ) {
    float crK = smoothstep( 0.0, 0.35, uBurnT );
    mat3 crJ = mat3( 0.0 );
    for ( int i = 0; i < ${LIVE_HULL_DENTS}; i++ ) {
      vec4 c = crHull ? uCrHull[ i ] : ( i < ${LIVE_TURRET_DENTS} ? uCrTur[ i ] : vec4( 0.0 ) );
      if ( c.w <= 0.0 ) continue;
      vec4 dd = crHull ? uCrHullDir[ i ] : uCrTurDir[ min( i, ${LIVE_TURRET_DENTS - 1} ) ];
      vec3 e = position - c.xyz;
      float r2 = dot( e, e );
      if ( r2 >= c.w ) continue;
      float q = 1.0 - r2 / c.w;
      crD += dd.xyz * ( q * q * dd.w );
      crJ += outerProduct( dd.xyz * dd.w, e * ( -4.0 * q / c.w ) );
    }
    crD *= crK;
    objectNormal = normalize( transpose( inverse( mat3( 1.0 ) + crJ * crK ) ) * objectNormal );
  }
}
#endif
`;

/**
 * Wrap `mat` IN PLACE with the burn mask, chaining its existing
 * onBeforeCompile stack (CSM cascade patch, camo overlay, ambient-floor
 * hook) so the material keeps its full live look until uBurnT rises past 0.
 *
 * In place, not a clone: vehicle materials are built per visual (procedural
 * set + per-tank camo clones), the camo overlay exists only as a
 * shader hook (a clone loses the paint — r6 verify: pale raw-bake M1A2
 * wreck), and three's CSM keys its uniform registry by the material captured
 * in the hook closure, so only the original object can chain it safely. The
 * mask idles at zero cost when uBurnT < 0 (resetDestroyed), so the wrap can
 * persist for the visual's lifetime.
 *
 * @param {THREE.Material} mat MeshStandardMaterial (or derived), per-visual
 * @param {object} burnU shared uniforms from makeBurnUniforms
 * @returns {boolean} true when the material now carries THIS tank's burn
 *   driver; false when not patchable (or owned by another visual's driver —
 *   caller falls back to the shared burnt material)
 */
/** The hook and program key a material had before applyBurnHook wrapped them (removeBurnHook puts them back). */
const BURN_HOOK_PRIOR = new WeakMap<THREE.Material, {
  hook: THREE.Material['onBeforeCompile']; key: THREE.Material['customProgramCacheKey'];
  wrapper: THREE.Material['onBeforeCompile']; ownHook: boolean; ownKey: boolean;
  defaults: Record<string, number[]> | undefined; ownDefaults: boolean;
}>();
type AttributeDefaults = { defaultAttributeValues?: Record<string, number[]> };

/**
 * Take this visual's disarmed burn hook off a material (2026-10-24, transitions-249): a surviving battle hero the Garage
 * adopts goes back to the hook chain and program key its Garage build compiled, so the first Return to Garage links
 * no burn-keyed variant of every Garage paint program (23-26 programs, 3-6 s desktop, 7-12 s on a 4x phone). The next
 * battle's prewarmBurn hooks it again (its burn programs stay with the material). A hook another visual's driver owns,
 * or a hook wrapped again since, is left alone.
 * @returns {boolean} true when the hook came off
 */
export function removeBurnHook(mat: THREE.Material | null | undefined, burnU: BurnUniforms): boolean {
  if (!mat) return false;
  mat = programVariantOrigin(mat);
  const prior = BURN_HOOK_PRIOR.get(mat);
  if (!prior || mat.userData.__burnU !== burnU || mat.onBeforeCompile !== prior.wrapper) return false;
  BURN_HOOK_PRIOR.delete(mat);
  if (prior.ownHook) mat.onBeforeCompile = prior.hook;
  else delete (mat as { onBeforeCompile?: unknown }).onBeforeCompile;
  if (prior.ownKey) mat.customProgramCacheKey = prior.key;
  else delete (mat as { customProgramCacheKey?: unknown }).customProgramCacheKey;
  if (prior.ownDefaults) (mat as AttributeDefaults).defaultAttributeValues = prior.defaults;
  else delete (mat as AttributeDefaults).defaultAttributeValues;
  delete mat.userData.__burnU;
  mat.needsUpdate = true;
  return true;
}

export function applyBurnHook(
  mat: THREE.Material | null | undefined,
  burnU: BurnUniforms,
): boolean {
  if (!mat || !('isMeshStandardMaterial' in mat) || mat.isMeshStandardMaterial !== true) return false;
  // a program-variant twin (engine/programVariants.ts) burns through its original: the hook, the key and the version
  // reach the twin from there, whichever of the two the wreck pass meets first
  mat = programVariantOrigin(mat);
  // shared-material guard: if some cache path ever hands two visuals the
  // same material instance, only the first owns the burn driver — the
  // second visual must not hijack it (its wreck falls back to mats.burnt).
  if (mat.userData.__burnU) return mat.userData.__burnU === burnU;
  mat.userData.__burnU = burnU;
  const prevHook = typeof mat.onBeforeCompile === 'function' ? mat.onBeforeCompile : null;
  const prevKey = mat.customProgramCacheKey;
  const prior = {
    hook: mat.onBeforeCompile, key: prevKey, wrapper: mat.onBeforeCompile,
    ownHook: Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile'),
    ownKey: Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey'),
    defaults: (mat as AttributeDefaults).defaultAttributeValues,
    ownDefaults: Object.prototype.hasOwnProperty.call(mat, 'defaultAttributeValues'),
  };
  BURN_HOOK_PRIOR.set(mat, prior);
  // (263) a draw whose geometry carries no panels reads 0, the per-point score, never another program's generic value
  (mat as AttributeDefaults).defaultAttributeValues = { ...(prior.defaults ?? {}), [ARMOR_PAINT_ZONE_ATTRIBUTE]: [0] };
  const paints = armorPaintMode(mat);
  mat.onBeforeCompile = function (shader, renderer) {
    if (prevHook) prevHook.call(this, shader, renderer);
    Object.assign(shader.uniforms, burnU);
    shader.uniforms.uApPaint = { value: paints };
    // (mode-sheen-perf-243) one mask a program: an energy skin compiles through its paint's live chain
    // (game/juggernautVisual.ts runVehicleHookChain) and outlives a kill, so the sweep can hook the skin and later its
    // paint (a detail mesh still wearing it): the inner mask stands, the outer adds only its (the same visual's) uniforms
    if (shader.vertexShader.includes('varying vec3 vBrnW;')) return;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vBrnW;\nattribute float ${ARMOR_PAINT_ZONE_ATTRIBUTE};\n${CRUMPLE_COMMON_GLSL}\n${ARMOR_PAINT_COMMON_GLSL}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${CRUMPLE_NORMAL_GLSL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
transformed += crD;
{
  vec4 brnP = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    brnP = instanceMatrix * brnP;
  #endif
  vBrnW = ( modelMatrix * brnP ).xyz;
}
${ARMOR_PAINT_VERTEX_GLSL}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${BURN_COMMON_GLSL}\n${ARMOR_PAINT_COMMON_GLSL}`)
      .replace('#include <roughnessmap_fragment>',
        `${BURN_DIFFUSE_GLSL}\n${ARMOR_PAINT_DIFFUSE_GLSL}\n#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.95, brnM );\nroughnessFactor = mix( roughnessFactor, 0.85, apFlat );`)
      .replace('#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nnormal = normalize( mix( normal, nonPerturbedNormal, 0.6 * apFlat ) );')
      .replace('#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\nmetalnessFactor = mix( metalnessFactor, 0.06, brnM );')
      .replace('#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>\n${BURN_EMISSIVE_GLSL}\n${ARMOR_PAINT_EMISSIVE_GLSL}`);
  };
  // the wrapped shader string differs from unwrapped materials sharing the
  // old cache key — suffix it so the program cache never aliases them
  mat.customProgramCacheKey = function () {
    return (typeof prevKey === 'function' ? prevKey.call(this) : '') + '|burn-r8';
  };
  prior.wrapper = mat.onBeforeCompile;
  mat.needsUpdate = true;
  return true;
}
