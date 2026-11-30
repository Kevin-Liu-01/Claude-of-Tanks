// src/game/garageDressing.ts — WORKSHOP SET DRESSING for the garage hangar
// (garage-scene r1). The bay read as a clean showroom: podium + a handful of
// crates. This module turns it into a WORKING tank workshop — benches with
// tools, pegboards, shell racks, real fleet tanks and their turret/gun rigs,
// turret and hull teardown states, armor racks, oil drums, jerrycans, welding cart with a faint
// arc glow, cable reels, an engine hoist with a hanging engine block, a big
// wall fan, extra hanging work lamps, two partial tanks and a recovered wreck.
//
// Contract with the rest of the game:
//  - FLEET-EXACT EXHIBITS: every Garage environment carries the same original T-90A
//    Burlak, Abrams, Leopard 2A5/A5NL, T-90M and K2 repair choreography.
//    Every vehicle comes from
//    the same first-party createTank builders as the playable fleet, loaded
//    only after the garage becomes quiet.
//  - BUILDS IN CHUNKS: first paint pumps only the static workshop shell, then
//    streams one real vehicle/component display per garage-idle window.
//    Deterministic captures still call ensureBuilt(). This keeps the complete
//    authored workshop without putting any background tank build on boot/switch.
//  - PEDESTAL READABILITY IS SACRED: everything sits outside the painted
//    KEEP-CLEAR ring, in the r≥14 m wall/corner band, dim (low-albedo mats,
//    one whisper-level fill light, emissive-faked lamp pools) — the hero on
//    the turntable stays the brightest, cleanest read in frame.
//  - CAMERA SAFE: the showroom orbit reaches r≈19.3 m at y≥3.1 m — anything
//    taller than ~2.9 m keeps its whole footprint beyond r≈20 m (the corner
//    bays sit at r 23-26 m), so a free 360° orbit never clips into dressing.
//  - BATTLE COST ZERO: main.ts toggles group.visible with the garage spots;
//    hidden subtrees (the dim fill light included) drop out of the render
//    list entirely, so battle frames never cull or draw any of this.
import * as THREE from 'three';
import {
  mulberry32, canvasTexture, makeHazardTexture,
} from '../ui/garageStage.ts';
import { FEATURED_SHOTS } from '../ui/featuredShots.ts';
import { createLazyChunk } from '../lazy/lazyChunk.ts';
import { GARAGE_SLIDESHOW_GLASS_BULGE, GARAGE_VERDANT_SLIDESHOW, garageSlideshowPose } from '../ui/garageSlideshowPlacement.ts';
import { buildGarageVerdantKit } from '../ui/garageVerdantKit.ts';
import {
  createGarageDecalMaterial, createGarageDisplayMaterial, garageDisplayRectHasAlpha, garageDisplaySignRect, garageDisplayRect,
  armGarageDisplayAtlas,
} from '../ui/garageDisplayAtlas.ts';
import { KitBuilder, kitRandom } from '../ui/garageKitGeometry.ts';
import { garageKitSkin } from '../ui/garageKitSkins.ts';
import { buildShadowBoard } from '../ui/garageWallKit.ts';
import { DECOR_KITS } from '../vehicles/decorations.ts';
import { optimizeGarageDressingSteps } from './garageDressingOptimization.ts';
import { getGarageVariant, type GarageVariant } from './garageVariants.ts';
import { VERDANT_GANTRY } from './garageGantry.ts';
import { GARAGE_HERO_HEADING_RAD, GARAGE_PLATFORM_GEOMETRY } from './garagePresentationPose.ts';
import { auditGarageWallBays, garageWallTransform } from './garageWallLayout.ts';
import {
  ABRAMS_FLAMMABLE_BAY_OFFSET,
  ABRAMS_WELDING_BAY_PLACEMENT,
  BURLAK_SCAFFOLD_CLEARANCE_OFFSET,
  getAbramsWeldingBayPlacement,
  GARAGE_SHELTER_FINISHES,
  getGarageWorkshopLayoutPose,
  LEOPARD_MOBILITY_BAY_LOCAL,
  LEOPARD_MOBILITY_BAY_OFFSET,
} from './garageWorkshopLayout.ts';

export interface GarageDressingEngineContext {
  readonly anisotropy?: number;
  readonly renderer?: THREE.WebGLRenderer;
  readonly scene?: THREE.Scene;
  readonly camera?: THREE.Camera;
  setupShadowMaterial?(material: THREE.Material): void;
  releaseShadowMaterial?(material: THREE.Material): boolean;
}

export interface GarageWorkshopVisual {
  readonly root: THREE.Group;
  resetForGaragePresentation?(): void;
  dispose(): void;
}

interface GarageWorkshopVisualOptions {
  readonly camoSeed?: number;
  readonly quality?: 'high' | 'ai' | 'low' | 'preview';
  readonly geometryQuality?: 'high' | 'low';
  readonly staticPreview?: boolean;
  readonly decor?: boolean;
  readonly deferStaticBatch?: boolean;
}

export interface GarageWorkshopFleet {
  ensureVisualBuilder(specId: string): Promise<void>;
  createVisual(
    specId: string,
    options?: Readonly<GarageWorkshopVisualOptions>,
  ): Promise<GarageWorkshopVisual>;
  dispose?(): void;
}

export interface GarageDressingExisting {
  readonly group?: THREE.Group;
  readonly bayFill?: THREE.PointLight;
  readonly variantId?: string;
  readonly workshopFleet?: GarageWorkshopFleet;
}

export interface GarageDressingRuntime {
  readonly group: THREE.Group;
  pump(stillValid?: () => boolean): Promise<boolean>;
  ensureBuilt(): Promise<void>;
  isBuilt(): boolean;
  setVariant(variantId: string): string;
  dispose(): void;
}

type Scale3 = number | [number, number, number];
type TrackedResource = { dispose(): void };

/** The workshop optimization's slice between task turns (ms; optimizeWorkshopDisplays). */
const OPTIMIZE_SLICE_MS = 8;

/** One task turn back to the browser: scheduler.yield where it exists, else a message-channel task (unthrottled hidden). */
function yieldTurn(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (typeof scheduler?.yield === 'function') return scheduler.yield();
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => { channel.port1.close(); resolve(); };
    channel.port2.postMessage(0);
  });
}

function countWorkshopTriangles(root: THREE.Object3D): number {
  let triangles = 0;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry = object.geometry;
    const one = (geometry.index?.count || geometry.getAttribute('position')?.count || 0) / 3;
    triangles += one * (object instanceof THREE.InstancedMesh ? object.count : 1);
  });
  return Math.round(triangles);
}

const WORKSHOP_FLEET_IDS = Object.freeze([
  't90a_burlak_proto', 'm1a1_abrams_hc', 'leo2a4m', 't90am', 'xk2_black_panther',
] as const);
const WORKSHOP_FLEET_ID_SET = new Set<string>(WORKSHOP_FLEET_IDS);
const WORKSHOP_PRESENTATION_OPTIONS = Object.freeze({
  // Full authored geometry and fittings with a fixed national delivery coat.
  // The worker path uses a map-free PBR palette; this explicit Factory choice
  // also prevents the recovery path from inheriting player/signature paint.
  quality: 'ai',
  camoPattern: 'factory',
  geometryQuality: 'high',
  staticPreview: true,
  decor: true,
  deferStaticBatch: true,
} as const);
const WORKSHOP_CHUNK_VEHICLE_IDS = Object.freeze([
  null, 't90a_burlak_proto', 'm1a1_abrams_hc', 'leo2a4m', 't90am', 'xk2_black_panther', null, null,
] as const);
const WORKSHOP_CHUNK_LABELS = Object.freeze([
  'core', 'burlak-bay', 'abrams-bay', 'leopard-a5nl-bay', 't90m-bay', 'k2-bay',
  'finalize', 'optimize',
] as const);
const SHARED_MAINTENANCE_BAY_IDS = Object.freeze([
  'burlak_gantry', 'abrams_welding', 't90m_relikt', 'rolled_k2',
] as const);
// The Abrams bay's quadrant follows its destination placement
// (garageWorkshopLayout.ts): Verdant's half-turned canister station in the
// south-east, the outdoor packs' station on the north floor (the bays' own
// compass: +x north).
const SHARED_MAINTENANCE_BAY_QUADRANTS = Object.freeze({
  verdant: Object.freeze(['north-east', 'south-east', 'south-west', 'north-west'] as const),
  outdoor: Object.freeze(['north-east', 'north', 'south-west', 'north-west'] as const),
});

// The slideshow is a field archive, not a location preview. Reuse the canonical player-facing captures so filenames
// cannot drift from disk. Every captured battlefield still with a map (garage r9: the slideshow opens on its own Garage's map still, so the
// rotation carries all of them); one current and, for the crossfade only, one incoming texture are resident.
const GARAGE_BATTLE_SCREEN_SHOTS = Object.freeze(
  FEATURED_SHOTS.filter((shot) => shot.maps?.length),
);
// (2026-11-11, owner: "we can also add all 78 to the galleries and other image areas") After them the owner's whole
// loading-screen gallery (src/ui/galleryShots.ts, all seventy-eight, each with its battlefield), loaded when the screen
// first starts, so its rows never join a boot chunk; a Garage whose battlefield has a gallery opener (GALLERY_OPENERS)
// opens on it, the rest on their featured still. Without the gallery the featured stills carry the screen alone.
interface BattleScreenShot { readonly img: string; readonly maps?: readonly string[] }
const galleryShotsChunk = createLazyChunk(() => import('../ui/galleryShots.ts'));
const BATTLE_SCREEN_HOLD_MS = 6_500;
const BATTLE_SCREEN_SCROLL_MS = 720;
const BATTLE_SCREEN_PANEL_W = 5.86;
const BATTLE_SCREEN_DECODE_W = 1024;
const BATTLE_SCREEN_DECODE_H = 576;

/** Load only the real fleet families used by the optional workshop. */
export async function prepareGarageDressing(
  engineCtx: GarageDressingEngineContext,
): Promise<GarageWorkshopFleet> {
  const { createGarageWorkshopTransfer } = await import('./garageWorkshopTransfer.ts');
  const transfer = createGarageWorkshopTransfer(engineCtx);
  return {
    async ensureVisualBuilder(specId: string) {
      if (!WORKSHOP_FLEET_ID_SET.has(specId)) {
        throw new Error(`Garage workshop does not own '${specId}'`);
      }
    },
    async createVisual(specId: string, options: Readonly<GarageWorkshopVisualOptions> = {}) {
      const camoSeed = typeof options.camoSeed === 'number' ? options.camoSeed : 4200;
      try {
        return await transfer.createVisual(specId, camoSeed);
      } catch (error) {
        // Module workers are supported by every production target, but keep a
        // deterministic recovery path for restrictive embedded browsers. Only
        // this exceptional path loads a playable builder on the render thread.
        console.warn('[garageDressing] workshop worker unavailable; using main-thread fallback', error);
        const { createTank, ensureTankBuilder } = await import('../vehicles/fleetFactory.ts');
        await ensureTankBuilder(specId);
        return createTank(specId, engineCtx, {
          ...WORKSHOP_PRESENTATION_OPTIONS,
          ...options,
          camoSeed,
          // Recovery must obey the same non-signature finish contract as the
          // worker path even if an internal caller accidentally passes paint.
          camoPattern: 'factory',
        });
      }
    },
    dispose() { transfer.dispose(); },
  };
}

/**
 * Build the (initially empty) workshop dressing rig.
 * @param {{anisotropy:number,setupShadowMaterial:Function}} engineCtx
 * @param {THREE.Vector3} pos garage stage center (ground level)
 * @param {{group?:THREE.Group,bayFill?:THREE.PointLight}} [existing]
 * @returns {{group:THREE.Group, pump:()=>boolean, ensureBuilt:()=>void,
 *            isBuilt:()=>boolean, dispose:()=>void}}
 */
export function createGarageDressing(
  engineCtx: GarageDressingEngineContext,
  pos: THREE.Vector3,
  existing: GarageDressingExisting = {},
): GarageDressingRuntime {
  const group = existing.group || new THREE.Group();
  group.name = 'garage_dressing';
  group.userData.perfOwner = 'garage/workshop';
  group.position.copy(pos);
  group.userData.workshopPartSource = 'playable-fleet-factory';
  group.userData.workshopModelMode = 'actual-fleet';
  group.userData.wallLayout = auditGarageWallBays();

  // Establish the dressing's final light set before the boot warm renders the
  // hero. Adding this light from a later build chunk changes Three's lighting
  // program keys and recompiles the already-visible tank mid-garage.
  const bayFill = existing.bayFill || new THREE.PointLight(0xb9c6d6, 10, 30, 1.8);
  if (!existing.bayFill) {
    bayFill.position.set(12.5, 6.2, 11.5);
    bayFill.castShadow = false;
    group.add(bayFill);
  }

  const rng = mulberry32(48151);
  const aniso = (engineCtx && engineCtx.anisotropy) || 4;
  const shadowMat = <T extends THREE.Material>(m: T): T => {
    if (engineCtx && engineCtx.setupShadowMaterial) engineCtx.setupShadowMaterial(m);
    return m;
  };
  const disposables: TrackedResource[] = [];
  const track = <T extends TrackedResource>(o: T): T => {
    disposables.push(o);
    return o;
  };
  const workshopVisuals: GarageWorkshopVisual[] = [];
  const workshopFleet = existing.workshopFleet;
  const preparedVehicleIds = new Set<string>();
  let disposed = false;
  const pausedWork = Symbol('garage dressing paused');
  let preparedVisual: { specId: string; visual: GarageWorkshopVisual } | null = null;
  let pendingTankReveal: THREE.Object3D | null = null;
  let abramsServiceFloorRoot: THREE.Group | null = null;
  let abramsBayRoot: THREE.Group | null = null;
  // The slideshow panel stands in Verdant's hall only (2026-10-11, the redesign; waves 393 and 398: "a battle-footage
  // monitor on stands in every yard", "blank navy wall panels"): its own owner, shown there. One panel since garage r9.
  const battleScreenOwner = new THREE.Group();
  battleScreenOwner.name = 'garage_battle_archive_displays';
  // Verdant's workshop furniture that the outdoor yards replace with their own kit (2026-10-11, waves 398 and 402: "the
  // same red box and drawer cabinet in every yard"): each piece sits in its bay, on its own owner, shown in Verdant only.
  const verdantKitOwners: THREE.Group[] = [];
  const verdantKit = (name: string): THREE.Group => {
    const owner = new THREE.Group();
    owner.name = `garage_verdant_kit_${name}`;
    legacyVerdantRoot.add(owner);
    verdantKitOwners.push(owner);
    return owner;
  };
  const hidePendingTankReveal = (): void => {
    if (pendingTankReveal) pendingTankReveal.visible = false;
  };
  let currentVariant = getGarageVariant(existing.variantId);
  const legacyVerdantRoot = new THREE.Group();
  legacyVerdantRoot.name = 'garage_verdant_original_workshop';
  legacyVerdantRoot.userData.variantSwitchOwner = true;
  legacyVerdantRoot.userData.layoutReceipt = 'pre-6c7b07533-original';
  const verdantInteriorRoot = new THREE.Group();
  verdantInteriorRoot.name = 'garage_verdant_interior_clutter';
  verdantInteriorRoot.userData.variantSwitchOwner = true;
  // This wall-supported layer belongs to the restored indoor shell, which is
  // presented from the opposite end of its legacy authoring view. Rotate it
  // with the shell while leaving `legacyVerdantRoot` untouched: the shared
  // four-bay service set and field-record display must keep their canonical
  // relationship to the hero in all ten Garage environments.
  verdantInteriorRoot.rotation.y = Math.PI;
  verdantInteriorRoot.updateMatrix();
  verdantInteriorRoot.userData.layoutRotationRad = Math.PI;
  const initialVerdant = currentVariant.id === 'verdant_motor_pool';
  legacyVerdantRoot.visible = true;
  verdantInteriorRoot.visible = initialVerdant;
  group.add(legacyVerdantRoot, verdantInteriorRoot);
  group.userData.garageVariantId = currentVariant.id;
  group.userData.garageMapId = currentVariant.mapId;
  group.userData.verdantOriginalLayoutReceipt = legacyVerdantRoot.userData.layoutReceipt;

  // --- shared palette (kept LOW-ALBEDO so nothing competes with the hero) ---
  const mat = {
    steelDark: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x26292d, roughness: 0.52, metalness: 0.6 }))),
    steelMid: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x41474e, roughness: 0.46, metalness: 0.68 }))),
    steelBright: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x9aa3ab, roughness: 0.32, metalness: 0.85 }))),
    redCab: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x6e2621, roughness: 0.46, metalness: 0.42 }))),
    redCabDark: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x4b1a16, roughness: 0.5, metalness: 0.4 }))),
    blueSteel: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x2a4257, roughness: 0.48, metalness: 0.5 }))),
    olive: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x424636, roughness: 0.72, metalness: 0.18 }))),
    timber: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x5d4d31, roughness: 0.86, metalness: 0 }))),
    timberDark: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x413620, roughness: 0.88, metalness: 0 }))),
    rubber: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x131517, roughness: 0.94, metalness: 0 }))),
    brass: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x766330, roughness: 0.38, metalness: 0.8 }))),
    safety: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x8a7420, roughness: 0.62, metalness: 0.15 }))),
    extRed: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x77201a, roughness: 0.42, metalness: 0.35 }))),
    bottleGreen: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x2d4634, roughness: 0.4, metalness: 0.55 }))),
    bottleBlue: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x2c3f52, roughness: 0.4, metalness: 0.55 }))),
    oily: track(shadowMat(new THREE.MeshStandardMaterial({ color: 0x1c1e20, roughness: 0.5, metalness: 0.72 }))),
    lamp: track(new THREE.MeshBasicMaterial({ color: 0xe8dcbd })),
  };

  // one-liner mesh placer: shared geometry, tracked once by the caller
  function put(
    geo: THREE.BufferGeometry,
    m: THREE.Material,
    x: number,
    y: number,
    z: number,
    ry = 0,
    rx = 0,
    rz = 0,
    s: Scale3 = 1,
    parent: THREE.Object3D = group,
    shadows = true,
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    if (Array.isArray(s)) mesh.scale.set(s[0], s[1], s[2]);
    else mesh.scale.setScalar(s);
    if (shadows) { mesh.castShadow = true; mesh.receiveShadow = true; }
    parent.add(mesh);
    return mesh;
  }

  // --- tiny canvas textures ---------------------------------------------------
  // pegboard: dark board, peg-hole grid, painted hanging-tool silhouettes —
  // one textured quad reads as a whole wall of wrenches/hammers/pliers.
  // soft radial pool for faked lamp light / under-bay work light
  function makePoolTexture(
    r0 = 'rgba(255,236,200,0.26)',
    r1 = 'rgba(255,236,200,0.08)',
  ): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 6, 64, 64, 63);
    grad.addColorStop(0, r0);
    grad.addColorStop(0.55, r1);
    grad.addColorStop(1, 'rgba(255,236,200,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return c;
  }

  // rubber tread skid arc
  function makeSkidTexture(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 128;
    const g = c.getContext('2d')!;
    for (const off of [-14, 14]) {
      g.strokeStyle = 'rgba(18,20,22,0.4)';
      g.lineWidth = 17;
      g.beginPath();
      g.moveTo(6, 118 + off * 0.4);
      g.quadraticCurveTo(120, 96 + off, 250, 22 + off * 0.6);
      g.stroke();
    }
    return c;
  }

  // Triple-A garage program (2026-09-15): the floor remembers the tanks that rolled onto
  // the turntable. One decal — a scuffed apron hugging the platform base (rubber and grit
  // ground into the concrete where tracks pivot), two faded tread lanes along the hero
  // heading (the way in and out), a few drips by the ramp. Everything stays OUTSIDE the
  // painted ring: the deck itself is masked clean, so the pedestal read is untouched.
  function makePedestalWearTexture(spanM: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    const N = 1024;
    c.width = N; c.height = N;
    const g = c.getContext('2d')!;
    const px = N / spanM; // texture px per metre
    const cx = N / 2, cy = N / 2;
    const baseR = GARAGE_PLATFORM_GEOMETRY.baseRadiusM * px;
    const wearRng = mulberry32(0x5eed);
    // scuffed apron: a soft annulus that fades outward
    const apron = g.createRadialGradient(cx, cy, baseR, cx, cy, baseR + 1.6 * px);
    apron.addColorStop(0, 'rgba(14,16,18,0.26)');
    apron.addColorStop(0.45, 'rgba(14,16,18,0.13)');
    apron.addColorStop(1, 'rgba(14,16,18,0)');
    g.fillStyle = apron;
    g.beginPath();
    g.arc(cx, cy, baseR + 1.6 * px, 0, Math.PI * 2);
    g.fill();
    // grit arcs: short rotational streaks where tracks turned on the spot
    g.lineCap = 'round';
    for (let i = 0; i < 140; i++) {
      const r = baseR + (0.1 + wearRng() * 1.2) * px;
      const a0 = wearRng() * Math.PI * 2;
      const len = (0.15 + wearRng() * 0.6) / (r / px);
      g.strokeStyle = `rgba(10,12,14,${(0.05 + wearRng() * 0.12).toFixed(3)})`;
      g.lineWidth = 1 + wearRng() * 2.2;
      g.beginPath();
      g.arc(cx, cy, r, a0, a0 + len);
      g.stroke();
    }
    // two heavier pivot scuffs
    for (const a of [0.9, 4.1]) {
      g.strokeStyle = 'rgba(12,13,15,0.16)';
      g.lineWidth = 0.34 * px;
      g.beginPath();
      g.arc(cx, cy, baseR + 0.55 * px, a, a + 0.85);
      g.stroke();
    }
    // tread lanes along the texture's vertical axis, through the platform, masked out later
    const gauge = 2.85 * px, laneW = 0.62 * px;
    const laneEnd = spanM / 2 * px - 6;
    for (const sx of [-1, 1]) {
      const x = cx + sx * gauge / 2;
      const fade = g.createLinearGradient(0, cy - laneEnd, 0, cy + laneEnd);
      fade.addColorStop(0, 'rgba(16,18,20,0)');
      fade.addColorStop(0.2, 'rgba(16,18,20,0.14)');
      fade.addColorStop(0.5, 'rgba(16,18,20,0.2)');
      fade.addColorStop(0.8, 'rgba(16,18,20,0.14)');
      fade.addColorStop(1, 'rgba(16,18,20,0)');
      g.fillStyle = fade;
      g.fillRect(x - laneW / 2, cy - laneEnd, laneW, laneEnd * 2);
      // tread bars
      g.fillStyle = 'rgba(10,12,14,0.16)';
      for (let y = cy - laneEnd; y < cy + laneEnd; y += 0.27 * px) {
        const d = Math.abs(y - cy) / laneEnd;
        if (wearRng() < 0.35 + d * 0.5) continue;
        g.fillRect(x - laneW / 2 + 2, y, laneW - 4, 0.09 * px);
      }
    }
    // drips by the approach edge
    for (const [dx, dy, r] of [[-0.6, baseR / px + 1.1, 0.22], [0.35, baseR / px + 1.7, 0.16], [1.1, -(baseR / px + 1.3), 0.19]]) {
      const drip = g.createRadialGradient(cx + dx * px, cy + dy * px, 0, cx + dx * px, cy + dy * px, r * px);
      drip.addColorStop(0, 'rgba(8,9,11,0.42)');
      drip.addColorStop(1, 'rgba(8,9,11,0)');
      g.fillStyle = drip;
      g.beginPath();
      g.arc(cx + dx * px, cy + dy * px, r * px, 0, Math.PI * 2);
      g.fill();
    }
    // the deck and its painted rim stay clean
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = '#000';
    g.beginPath();
    g.arc(cx, cy, baseR + 1.5, 0, Math.PI * 2);
    g.fill();
    g.globalCompositeOperation = 'source-over';
    return c;
  }

  const poolTex = track(canvasTexture(makePoolTexture()));
  const poolMat = track(new THREE.MeshBasicMaterial({
    map: poolTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    opacity: 0.5,
  }));
  // Heavy-bay grime: the oil, hydraulic fluid and tyre-dust a working service square collects, drawn once and laid
  // under the bays (2026-10-10: the floor under the Burlak gantry read as a blown-out clean slab).
  let bayGrimeMaterial: THREE.MeshBasicMaterial | null = null;
  function makeBayGrimeTexture(): HTMLCanvasElement {
    const S = 512;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d')!;
    // a private stream: the shared workshop rng keeps its sequence for every other authored placement
    const grimeRng = mulberry32(20261010);
    const blot = (x: number, y: number, r: number, a0: number, a1: number, squash: number): void => {
      g.save(); g.translate(x, y); g.rotate(grimeRng() * Math.PI); g.scale(1, squash);
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
      grad.addColorStop(0, `rgba(16,15,14,${a0})`); grad.addColorStop(0.6, `rgba(18,17,15,${a1})`); grad.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grad; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); g.restore();
    };
    // fewer, fainter broad blots (waves 408 and 419: "large soft dark blotches that read as dirty shadow artifacts"); the
    // small drips below carry the oil
    for (let i = 0; i < 70; i++) {
      const a = grimeRng() * Math.PI * 2, d = Math.sqrt(grimeRng()) * S * 0.36;
      blot(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 18 + grimeRng() * 46, 0.14 + grimeRng() * 0.08, 0.05, 0.5 + grimeRng() * 0.5);
    }
    for (let i = 0; i < 26; i++) {
      const a = grimeRng() * Math.PI * 2, d = Math.sqrt(grimeRng()) * S * 0.3;
      blot(S / 2 + Math.cos(a) * d, S / 2 + Math.sin(a) * d, 6 + grimeRng() * 22, 0.5, 0.22, 0.6 + grimeRng() * 0.4);
    }
    g.save();
    g.globalCompositeOperation = 'destination-in';
    const edge = g.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.5);
    edge.addColorStop(0, 'rgba(0,0,0,1)'); edge.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = edge; g.fillRect(0, 0, S, S);
    g.restore();
    return c;
  }
  function addBayGrime(parent: THREE.Object3D, x: number, z: number, sizeM: number, ry: number): void {
    bayGrimeMaterial ||= track(new THREE.MeshBasicMaterial({
      map: track(canvasTexture(makeBayGrimeTexture())), transparent: true, depthWrite: false,
    }));
    const grime = new THREE.Mesh(track(new THREE.PlaneGeometry(sizeM, sizeM)), bayGrimeMaterial);
    grime.name = 'garage_bay_grime';
    grime.rotation.set(-Math.PI / 2, 0, ry);
    grime.position.set(x, 0.019, z);
    grime.renderOrder = 1;
    parent.add(grime);
  }
  const stainC = makePoolTexture('rgba(13,13,15,0.5)', 'rgba(13,13,15,0.2)');
  const stainMat = track(new THREE.MeshBasicMaterial({
    map: track(canvasTexture(stainC)), transparent: true, depthWrite: false,
  }));

  // --- shared geometries -------------------------------------------------------
  const G = {
    box1: track(new THREE.BoxGeometry(1, 1, 1)),
    cyl: track(new THREE.CylinderGeometry(1, 1, 1, 14)),
    drum: track(new THREE.CylinderGeometry(0.42, 0.42, 1.15, 16)),
    caster: track(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 10)),
    lampShade: track(new THREE.CylinderGeometry(0.14, 0.72, 0.52, 18)),
    lampGlow: track(new THREE.CylinderGeometry(0.56, 0.56, 0.05, 18)),
    lampCable: track(new THREE.CylinderGeometry(0.018, 0.018, 1, 6)),
    jerrycan: track(new THREE.BoxGeometry(0.34, 0.5, 0.17)),
  };

  /** hanging work lamp (dressing only — the pool quad fakes its throw). */
  function workLamp(
    x: number,
    z: number,
    poolScale = 5.5,
    y = 7.4,
    parent: THREE.Object3D = group,
  ): void {
    put(G.lampShade, mat.steelDark, x, y, z, 0, 0, 0, 1, parent);
    const glow = put(G.lampGlow, mat.lamp, x, y - 0.26, z, 0, 0, 0, 1, parent, false);
    glow.castShadow = false;
    put(G.lampCable, mat.steelDark, x, y + 0.26 + (10 - y - 0.26) / 2, z,
      0, 0, 0, [1, (10 - y - 0.26), 1], parent, false);
    if (poolScale > 0.01) {
      const pool = new THREE.Mesh(track(new THREE.PlaneGeometry(1, 1)), poolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(x, 0.032, z);
      pool.scale.setScalar(poolScale);
      parent.add(pool);
    }
  }

  /** worn steel workbench with clutter (vice, welder box, grinder, cans). */
  // the shadow boards' one vertex-colour material (the Verdant kit's key), made with the first board
  let shadowBoardMaterial: THREE.MeshStandardMaterial | null = null;
  /**
   * A shadow tool board flush against a wall (garage r9 K2, replacing the flat canvas pegboards): its backing plate and
   * the kit's board, each tool hung in its own painted outline, built through the shared KitBuilder.
   */
  function pegboard(
    x: number,
    y: number,
    z: number,
    ry: number,
    w = 2.5,
    h = 1.55,
    wallBayId = '',
  ): void {
    const back = put(track(new THREE.BoxGeometry(w + 0.1, h + 0.1, 0.05)), mat.steelDark, x, y, z, ry, 0, 0, 1, group, false);
    back.castShadow = false;
    back.userData.wallBayId = wallBayId;
    const builder = new KitBuilder(kitRandom(0x5bd + wallBayId.length * 97), garageKitSkin('field_shed'));
    buildShadowBoard(builder, w, h);
    const built = builder.build(-10); // a wall piece: no ground AO
    shadowBoardMaterial ||= track(shadowMat(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.08 })));
    const board = new THREE.Mesh(track(built.solid), shadowBoardMaterial);
    built.display?.dispose(); built.decal?.dispose();
    board.position.set(x, y, z);
    board.rotation.y = ry;
    board.translateZ(0.04);
    board.userData.wallBayId = wallBayId;
    board.castShadow = false;
    board.receiveShadow = true;
    group.add(board);
  }

  function pegboardAt(wallBayId: string): void {
    const bay = garageWallTransform(wallBayId);
    pegboard(bay.x, bay.y, bay.z, bay.yaw, bay.width - 0.12, bay.height - 0.12, wallBayId);
  }

  /** rolling drawer toolbox (colorway via mats). */
  function toolChest(
    x: number,
    z: number,
    ry: number,
    bodyMat: THREE.Material,
    trimMat: THREE.Material,
    s = 1,
    parent: THREE.Object3D = group,
  ): THREE.Group {
    const t = new THREE.Group();
    t.position.set(x, 0, z);
    t.rotation.y = ry;
    t.scale.setScalar(s);
    parent.add(t);
    put(track(new THREE.BoxGeometry(1.15, 1.1, 0.62)), bodyMat, 0, 0.72, 0, 0, 0, 0, 1, t);
    put(track(new THREE.BoxGeometry(1.22, 0.06, 0.68)), trimMat, 0, 1.3, 0, 0, 0, 0, 1, t);
    put(track(new THREE.BoxGeometry(1.18, 0.08, 0.64)), trimMat, 0, 0.2, 0, 0, 0, 0, 1, t);
    const face = track(new THREE.BoxGeometry(1.02, 0.2, 0.04));
    const handle = track(new THREE.BoxGeometry(0.5, 0.028, 0.028));
    for (let i = 0; i < 4; i++) {
      put(face, bodyMat, 0, 1.16 - i * 0.25, 0.33, 0, 0, 0, 1, t);
      put(handle, mat.steelBright, 0, 1.2 - i * 0.25, 0.36, 0, 0, 0, 1, t, false);
    }
    for (const [wx, wz] of [[-0.46, -0.24], [0.46, -0.24], [-0.46, 0.24], [0.46, 0.24]]) {
      put(G.caster, mat.steelDark, wx, 0.07, wz, 0, 0, Math.PI / 2, 1, t, false);
    }
    // The back and ends are working faces too (2026-10-10, waves 338 and 357: "a blank maroon box"): a push bar across
    // the back, louvred end panels with a side handle, and a bench vice and a tray of sockets on the lid.
    const louvre = track(new THREE.BoxGeometry(0.02, 0.025, 0.42));
    for (const side of [-1, 1]) {
      for (let k = 0; k < 6; k++) put(louvre, trimMat, side * 0.585, 0.98 - k * 0.075, 0, 0, 0, 0, 1, t, false);
      put(track(new THREE.BoxGeometry(0.03, 0.03, 0.34)), mat.steelBright, side * 0.62, 1.08, 0, 0, 0, 0, 1, t, false);
    }
    const pushBar = track(new THREE.CylinderGeometry(0.018, 0.018, 1.0, 8));
    put(pushBar, mat.steelBright, 0, 1.12, -0.38, 0, 0, Math.PI / 2, 1, t, false);
    for (const side of [-1, 1]) {
      put(track(new THREE.BoxGeometry(0.03, 0.03, 0.08)), mat.steelBright, side * 0.48, 1.12, -0.34, 0, 0, 0, 1, t, false);
    }
    put(track(new THREE.BoxGeometry(0.9, 0.012, 0.03)), mat.lamp, 0, 0.95, -0.312, 0, 0, 0, 1, t, false);
    put(track(new THREE.BoxGeometry(0.16, 0.1, 0.14)), mat.steelDark, -0.38, 1.38, 0.08, 0, 0, 0, 1, t, false);
    put(track(new THREE.BoxGeometry(0.4, 0.04, 0.22)), mat.steelDark, 0.2, 1.35, 0.02, 0, 0, 0, 1, t, false);
    const socket = track(new THREE.CylinderGeometry(0.016, 0.016, 0.05, 6));
    for (let k = 0; k < 8; k++) put(socket, mat.steelBright, 0.04 + (k % 4) * 0.1, 1.39, -0.04 + Math.floor(k / 4) * 0.1, 0, 0, 0, 1, t, false);
    return t;
  }

  // the plates' one DISPLAY-LIT material (the wall signs' program key), made with the first plate
  let signMaterial: THREE.MeshStandardMaterial | null = null;
  function signDisplayMaterial(): THREE.MeshStandardMaterial {
    signMaterial ||= track(createGarageDisplayMaterial((material) => { shadowMat(material); }));
    return signMaterial;
  }
  // a bay numeral is paint with alpha: the decal material lays it on the dark plate
  let signDecal: THREE.MeshBasicMaterial | null = null;
  function signDecalMaterial(): THREE.MeshBasicMaterial {
    signDecal ||= track(createGarageDecalMaterial());
    return signDecal;
  }

  /** wall sign: a steel plate carrying its atlas pictogram (garageStage language). */
  function wallSign(
    text: string,
    x: number,
    y: number,
    z: number,
    ry: number,
    w = 2.0,
    h = 1.0,
    wallBayId = '',
    parent: THREE.Object3D = group,
    freestanding = parent === legacyVerdantRoot,
  ): void {
    // the plate's picture is a pictogram, numeral or readout of the Garages' one display atlas (garage r9 K3: "less
    // text, more pictograms"; type comes from the atlas generator, never the browser's canvas). The old canvas plate drew
    // its wear from this dressing's random stream and its 1,300 draws are still spent; the r9 shadow boards draw nothing
    // where the canvas pegboards drew some 42k, so the pieces placed after them (drum yaws, stains) take the r9 layout's
    // draws, not the pre-r9 ones. Deterministic either way.
    for (let draw = 0; draw < 1300; draw += 1) rng();
    const rectName = garageDisplaySignRect(text);
    const rect = garageDisplayRect(rectName);
    const painted = garageDisplayRectHasAlpha(rectName);
    const m = painted ? signDecalMaterial() : signDisplayMaterial();
    const mount = new THREE.Group();
    mount.position.set(x, 0, z);
    mount.rotation.y = ry;
    mount.name = freestanding
      ? `garage_freestanding_service_sign_${text.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
      : `garage_wall_sign_${wallBayId || 'panel'}`;
    mount.userData.mountMode = freestanding
      ? 'grounded-freestanding-frame'
      : 'wall-supported';
    parent.add(mount);
    // the picture at its own aspect inside the w x h bay, and the plate fitted round it with a narrow steel margin (garage
    // r9 g3, the blind critic: a square pictogram centred on a full-width plate read as a dark blank panel)
    const aspect = (rect.u1 - rect.u0) / (rect.v1 - rect.v0) * 2;
    const fitW = Math.min(w * 0.94, h * 0.9 * aspect), fitH = fitW / aspect;
    const plateW = fitW + 0.12;
    const back = put(track(new THREE.BoxGeometry(plateW, fitH + 0.12, 0.05)), mat.steelDark,
      0, y, 0, 0, 0, 0, 1, mount, false);
    back.userData.wallBayId = wallBayId;
    const boardGeometry = track(new THREE.PlaneGeometry(fitW, fitH));
    const uv = boardGeometry.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, rect.u0 + uv.getX(i) * (rect.u1 - rect.u0), rect.v0 + uv.getY(i) * (rect.v1 - rect.v0));
    const board = new THREE.Mesh(boardGeometry, m);
    armGarageDisplayAtlas(board, aniso);
    if (painted) board.renderOrder = 2;
    board.position.set(0, y, 0.032);
    board.translateZ(0.032);
    board.userData.wallBayId = wallBayId;
    mount.add(board);
    if (freestanding) {
      // These three labels used to borrow Verdant's wall even when the shared
      // fleet graph moved outdoors. Two posts, feet, a lower tie and diagonal
      // braces make each sign a self-contained yard fixture in all ten
      // Garages. Their bay terraces share y=0, so the supports cannot float.
      const postHeight = Math.max(0.8, y - h / 2 + 0.08);
      const postGeometry = track(new THREE.BoxGeometry(0.10, postHeight, 0.10));
      const footGeometry = track(new THREE.BoxGeometry(0.62, 0.08, 0.46));
      const braceGeometry = track(new THREE.BoxGeometry(0.08, 1.18, 0.08));
      const supportOffset = Math.max(0.38, plateW / 2 - 0.28);
      for (const side of [-1, 1]) {
        const post = put(postGeometry, mat.steelDark,
          side * supportOffset, postHeight / 2, 0, 0, 0, 0, 1, mount, false);
        post.name = 'garage_service_sign_ground_post';
        const foot = put(footGeometry, mat.steelMid,
          side * supportOffset, 0.04, 0, 0, 0, 0, 1, mount, false);
        foot.name = 'garage_service_sign_ground_foot';
        const brace = put(braceGeometry, mat.safety,
          side * (supportOffset - 0.16), 0.72, 0, 0, 0, side * 0.24, 1, mount, false);
        brace.name = 'garage_service_sign_connected_brace';
      }
      const tie = put(track(new THREE.BoxGeometry(supportOffset * 2 + 0.10, 0.10, 0.10)), mat.steelMid,
        0, Math.max(0.48, postHeight * 0.42), 0, 0, 0, 0, 1, mount, false);
      tie.name = 'garage_service_sign_lower_tie';
      mount.userData.supportConnections = 9;
    }
  }

  function wallSignAt(text: string, wallBayId: string): void {
    const bay = garageWallTransform(wallBayId);
    wallSign(text, bay.x, bay.y, bay.z, bay.yaw,
      bay.width - 0.12, bay.height - 0.12, wallBayId);
  }

  /** fire extinguisher on a wall bracket. */
  function extinguisher(
    x: number,
    y: number,
    z: number,
    ry: number,
    wallBayId = '',
  ): void {
    const e = new THREE.Group();
    e.position.set(x, y, z);
    e.rotation.y = ry;
    e.userData.wallBayId = wallBayId;
    group.add(e);
    put(track(new THREE.BoxGeometry(0.05, 0.4, 0.2)), mat.steelDark, -0.09, 0, 0, 0, 0, 0, 1, e, false);
    put(track(new THREE.CylinderGeometry(0.085, 0.085, 0.48, 12)), mat.extRed, 0, 0, 0, 0, 0, 0, 1, e);
    put(track(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 8)), mat.steelBright, 0, 0.28, 0, 0, 0, 0, 1, e, false);
    put(track(new THREE.TorusGeometry(0.07, 0.014, 6, 12, Math.PI * 1.3)), mat.rubber, 0.06, 0.16, 0, 0, Math.PI / 2, 0.6, 1, e, false);
  }

  function extinguisherAt(wallBayId: string): void {
    const bay = garageWallTransform(wallBayId);
    extinguisher(bay.x, bay.y, bay.z, bay.yaw, wallBayId);
  }

  /** Bounds only meshes that are actually visible through their parent chain. */
  function visibleWorldBounds(root: THREE.Object3D): THREE.Box3 {
    const bounds = new THREE.Box3();
    const local = new THREE.Box3();
    root.updateMatrixWorld(true);
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (mesh.userData.authoredShadowProxy || material?.colorWrite === false) return;
      for (let owner: THREE.Object3D | null = mesh;
        owner && owner !== root.parent; owner = owner.parent) {
        if (!owner.visible) return;
      }
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      if (!mesh.geometry.boundingBox) return;
      local.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
      bounds.union(local);
    });
    return bounds;
  }

  function seatVisibleRoot(root: THREE.Object3D, supportY: number): void {
    const bounds = visibleWorldBounds(root);
    if (bounds.isEmpty()) return;
    root.position.y += supportY - bounds.min.y;
    root.updateMatrixWorld(true);
  }

  function markModernPart<T extends THREE.Object3D>(
    object: T,
    sourceVehicleId: string,
    component: string,
  ): T {
    object.userData.sourceVehicleId = sourceVehicleId;
    object.userData.sourceEra = 'modern';
    object.userData.component = component;
    object.name = `dressing_${sourceVehicleId}_${component}`;
    return object;
  }

  // Carry the complete Abrams welding bay owner to its destination placement
  // (garageWorkshopLayout.ts): the owner's half-turned canister station in
  // Verdant, the station beside the camera in the nine outdoor packs. The
  // owner is its own static display owner, so the shared optimization keeps
  // it movable while the other bays merge into the shared root.
  function placeAbramsBay(variant: GarageVariant): void {
    if (!abramsBayRoot) return;
    const placement = getAbramsWeldingBayPlacement(variant);
    const verdant = placement === ABRAMS_FLAMMABLE_BAY_OFFSET;
    abramsBayRoot.position.set(placement.x, 0, placement.z);
    abramsBayRoot.rotation.y = placement.rotationRad;
    abramsBayRoot.updateMatrix();
    abramsBayRoot.userData.layoutRotationRad = placement.rotationRad;
    abramsBayRoot.userData.inwardAdvanceM = Number(Math.hypot(placement.x, placement.z).toFixed(2));
    abramsBayRoot.userData.serviceLandmark = verdant ? 'east-flammable-canisters' : 'west-center-hoist';
    if (verdant) {
      abramsBayRoot.userData.canisterCenterSeparationM = ABRAMS_FLAMMABLE_BAY_OFFSET.canisterCenterSeparationM;
      abramsBayRoot.userData.swappedWith = 'rolled_k2';
      delete abramsBayRoot.userData.heroSilhouettePx;
    } else {
      abramsBayRoot.userData.heroSilhouettePx = ABRAMS_WELDING_BAY_PLACEMENT.heroSilhouettePx;
      delete abramsBayRoot.userData.canisterCenterSeparationM;
      delete abramsBayRoot.userData.swappedWith;
    }
  }

  function placeAuthoredServiceBay(
    firstChildIndex: number,
    bayId: 'abrams_welding' | 'rolled_k2',
    sourceVehicleId: 'm1a1_abrams_hc' | 'xk2_black_panther',
  ): THREE.Group {
    const authoredChildren = legacyVerdantRoot.children.slice(firstChildIndex);
    const bayRoot = markModernPart(
      new THREE.Group(), sourceVehicleId, `${bayId}_service_bay`,
    );
    // The Abrams follows its destination placement (placeAbramsBay); K2 keeps
    // its half-turn into the Abrams's authored quadrant and its small
    // perimeter-crane clearance correction. Both are complete owner transforms
    // so tools and supports cannot drift away from the hull.
    bayRoot.userData.perimeterCraneClearance = true;
    for (const child of authoredChildren) bayRoot.add(child);
    legacyVerdantRoot.add(bayRoot);
    if (bayId === 'abrams_welding') {
      bayRoot.name = 'garage_abrams_welding_service_bay';
      abramsBayRoot = bayRoot;
      placeAbramsBay(currentVariant);
      return bayRoot;
    }
    bayRoot.name = `garage_${bayId}_half_turn`;
    bayRoot.rotation.y = Math.PI;
    const offset = { x: -0.35, z: -0.35 };
    bayRoot.position.set(offset.x, 0, offset.z);
    bayRoot.userData.layoutRotationRad = Math.PI;
    bayRoot.userData.inwardAdvanceM = Number(Math.hypot(offset.x, offset.z).toFixed(2));
    bayRoot.userData.swappedWith = 'abrams_welding';
    bayRoot.updateMatrix();
    return bayRoot;
  }

  // Work in progress without people (the owner, 2026-10-11: "remove the people, just make the garages (all of them)
  // redesigned to look a ton better"). A bay keeps only the kit that reads on its own: a rolling stand beside a hull, a
  // hot-work screen and a parked welding set, a pulled power pack on its stand. Each kit stands in its exhibit's floor
  // frame and is added before the bay owner captures its children, so it moves with its bay.
  function bayKitRoot(name: string, frame: Readonly<{ x: number; z: number; yaw: number }>,
    parent: THREE.Object3D): THREE.Group {
    const root = new THREE.Group();
    root.name = `garage_bay_kit_${name}`;
    root.position.set(frame.x, 0, frame.z);
    root.rotation.y = frame.yaw;
    parent.add(root);
    return root;
  }

  /** A rolling work stand with an open tool tray on its deck rail side (kit frame of `root`). */
  function addStandWithTray(root: THREE.Object3D, x: number, z: number, deckY: number): void {
    addWorkStand(root, x, z, 0, deckY);
    const tray = put(track(new THREE.BoxGeometry(0.46, 0.09, 0.24)), mat.redCab,
      x + 0.24, deckY + 0.045, z + 0.42, 0, 0, 0, 1, root);
    tray.name = 'garage_stand_tool_tray';
    put(track(new THREE.BoxGeometry(0.3, 0.02, 0.05)), mat.steelBright,
      x + 0.24, deckY + 0.1, z + 0.42, 0.3, 0, 0, 1, root, false);
  }

  /**
   * A rolling work stand (the kind every armour workshop pushes beside a hull): a grated deck on four posts with
   * casters, guard rails on three sides and a four-tread stair, all connected; `deckY` is the standing surface.
   */
  function addWorkStand(parent: THREE.Object3D, x: number, z: number, yaw: number, deckY: number): void {
    const stand = new THREE.Group();
    stand.name = 'garage_work_stand';
    stand.position.set(x, 0, z);
    stand.rotation.y = yaw;
    stand.userData.supportMode = 'connected-rolling-work-stand';
    stand.userData.deckY = deckY;
    parent.add(stand);
    const W = 1.0, L = 1.3, post = 0.06, rail = 0.95;
    put(track(new THREE.BoxGeometry(W, 0.05, L)), mat.steelMid, 0, deckY - 0.025, 0, 0, 0, 0, 1, stand)
      .name = 'garage_work_stand_deck';
    const postGeometry = track(new THREE.BoxGeometry(post, deckY, post));
    const railPostGeometry = track(new THREE.BoxGeometry(0.045, rail, 0.045));
    for (const [px, pz] of [[-W / 2 + 0.05, -L / 2 + 0.05], [W / 2 - 0.05, -L / 2 + 0.05], [-W / 2 + 0.05, L / 2 - 0.05], [W / 2 - 0.05, L / 2 - 0.05]]) {
      put(postGeometry, mat.safety, px, deckY / 2, pz, 0, 0, 0, 1, stand);
      put(G.caster, mat.rubber, px, 0.06, pz, 0, 0, Math.PI / 2, 0.9, stand, false);
      if (px > 0 || pz !== -L / 2 + 0.05) put(railPostGeometry, mat.safety, px, deckY + rail / 2, pz, 0, 0, 0, 1, stand);
    }
    const sideRail = track(new THREE.BoxGeometry(0.045, 0.045, L - 0.1));
    const endRail = track(new THREE.BoxGeometry(W - 0.1, 0.045, 0.045));
    for (const y of [deckY + rail, deckY + rail * 0.5]) {
      put(sideRail, mat.safety, W / 2 - 0.05, y, 0, 0, 0, 0, 1, stand);
      put(endRail, mat.safety, 0, y, L / 2 - 0.05, 0, 0, 0, 1, stand);
    }
    const braceGeometry = track(new THREE.BoxGeometry(0.04, 0.04, Math.hypot(L - 0.1, deckY * 0.8)));
    for (const px of [-W / 2 + 0.05, W / 2 - 0.05]) {
      put(braceGeometry, mat.steelDark, px, deckY * 0.45, 0, 0, Math.atan2(deckY * 0.8, L - 0.1), 0, 1, stand);
    }
    const treadGeometry = track(new THREE.BoxGeometry(W - 0.12, 0.04, 0.24));
    for (let step = 1; step <= 4; step++) {
      put(treadGeometry, mat.steelMid, 0, deckY * step / 5, -L / 2 - 0.12 - (4 - step) * 0.22,
        0, 0, 0, 1, stand);
    }
    const stringerLength = Math.hypot(deckY, 0.95);
    const stringerGeometry = track(new THREE.BoxGeometry(0.05, 0.08, stringerLength));
    for (const px of [-W / 2 + 0.08, W / 2 - 0.08]) {
      put(stringerGeometry, mat.safety, px, deckY / 2, -L / 2 - 0.47, 0, -Math.atan2(deckY, 0.95), 0, 1, stand);
    }
  }

  /**
   * A MIG welding set on its trolley: the power unit with dials and a wire-feed door, a shielding-gas bottle strapped
   * to the back, the torch lead leaving the front. Every welding cable in the workshop starts at one.
   */
  function addWeldingSet(parent: THREE.Object3D, x: number, z: number, yaw: number): THREE.Group {
    const set = new THREE.Group();
    set.name = 'garage_welding_set';
    set.position.set(x, 0, z);
    set.rotation.y = yaw;
    parent.add(set);
    put(track(new THREE.BoxGeometry(0.62, 0.05, 0.9)), mat.steelDark, 0, 0.16, 0, 0, 0, 0, 1, set);
    put(track(new THREE.BoxGeometry(0.5, 0.62, 0.68)), mat.blueSteel, 0, 0.5, 0.04, 0, 0, 0, 1, set);
    put(track(new THREE.BoxGeometry(0.42, 0.24, 0.02)), mat.steelDark, 0, 0.62, 0.39, 0, 0, 0, 1, set, false);
    for (const dx of [-0.11, 0.11]) {
      put(track(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 10)), mat.steelBright, dx, 0.66, 0.405,
        0, Math.PI / 2, 0, 1, set, false);
    }
    put(track(new THREE.CylinderGeometry(0.11, 0.11, 1.15, 12)), mat.bottleGreen, 0, 0.75, -0.42, 0, 0, 0, 1, set);
    put(track(new THREE.CylinderGeometry(0.035, 0.05, 0.12, 8)), mat.brass, 0, 1.38, -0.42, 0, 0, 0, 1, set, false);
    put(track(new THREE.BoxGeometry(0.05, 0.05, 0.36)), mat.steelMid, 0.2, 1.0, -0.26, 0, 0, 0, 1, set, false);
    for (const [cx, cz] of [[-0.25, 0.36], [0.25, 0.36], [-0.25, -0.36], [0.25, -0.36]]) {
      put(G.caster, mat.rubber, cx, 0.07, cz, 0, 0, Math.PI / 2, 1, set, false);
    }
    set.userData.servicePurpose = 'welding-power-and-gas';
    return set;
  }

  /** An air impact wrench and its coiled hose on the floor, with a tray of road-arm bolts beside it. */
  function addImpactWrenchKit(parent: THREE.Object3D, x: number, z: number, yaw: number): void {
    const kit = new THREE.Group();
    kit.name = 'garage_impact_wrench_kit';
    kit.position.set(x, 0, z);
    kit.rotation.y = yaw;
    parent.add(kit);
    put(track(new THREE.BoxGeometry(0.62, 0.07, 0.4)), mat.redCabDark, 0, 0.035, 0, 0, 0, 0, 1, kit);
    const bolt = track(new THREE.CylinderGeometry(0.022, 0.022, 0.12, 6));
    for (let i = 0; i < 9; i++) {
      put(bolt, mat.steelBright, -0.22 + (i % 3) * 0.2, 0.09, -0.12 + Math.floor(i / 3) * 0.12,
        0, 0, Math.PI / 2, 1, kit, false);
    }
    put(track(new THREE.BoxGeometry(0.1, 0.14, 0.24)), mat.steelDark, 0.62, 0.07, 0.1, 0.4, 0, 0, 1, kit);
    put(track(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 8)), mat.steelMid, 0.62, 0.09, -0.08, 0.4, Math.PI / 2, 0, 1, kit, false);
    const hose = new THREE.TorusGeometry(0.22, 0.014, 5, 22);
    for (let loop = 0; loop < 3; loop++) {
      put(track(hose), mat.rubber, 1.05 + loop * 0.03, 0.016 + loop * 0.028, 0.32 - loop * 0.02,
        0, Math.PI / 2, 0, 1, kit, false);
    }
  }

  let leopardDiscFillGeometry: THREE.BufferGeometry | null = null;
  /** A Leopard 2 road-wheel disc (axle along X) to fill the fleet wheel's tyre round its hub. */
  function leopardDiscFill(): THREE.BufferGeometry {
    if (!leopardDiscFillGeometry) {
      // a closed disc between the tyre's inner lip and the hub (axle along X, like the fleet wheel geometry): to the 264
      // wheel's tyre lip (r 0.3187), inside its 0.348 tread
      leopardDiscFillGeometry = track(new THREE.CylinderGeometry(0.32, 0.32, 0.26, 20, 1, false).rotateZ(Math.PI / 2));
    }
    return leopardDiscFillGeometry;
  }

  /**
   * A welding set parked at a bay with nobody on the torch (2026-10-11: hot work needs a welder, so no arc, glow or
   * light): the MIG set, its lead across the floor and up to the torch laid on a stand deck. Points are in the frame of
   * `parent`; `torchAxis` runs from the torch's handle toward its nozzle.
   */
  function addParkedWeldingSet(
    parent: THREE.Object3D, weldSet: THREE.Vector3, weldSetYaw: number, via: readonly THREE.Vector3[],
    torchRest: THREE.Vector3, torchAxis: THREE.Vector3,
  ): void {
    addWeldingSet(parent, weldSet.x, weldSet.z, weldSetYaw);
    const cableMaterial = track(shadowMat(new THREE.MeshStandardMaterial({
      color: 0x141618, roughness: 0.88, metalness: 0.05,
    })));
    const cable = new THREE.CatmullRomCurve3([new THREE.Vector3(weldSet.x, 0.28, weldSet.z), ...via, torchRest]);
    const cableMesh = new THREE.Mesh(track(new THREE.TubeGeometry(cable, 32, 0.033, 7)), cableMaterial);
    cableMesh.name = 'verdant_original_welding_cable';
    cableMesh.castShadow = true;
    parent.add(cableMesh);
    const axis = torchAxis.clone().normalize();
    const along = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);
    const handle = put(track(new THREE.CylinderGeometry(0.03, 0.034, 0.24, 10)), mat.rubber,
      torchRest.x + axis.x * 0.12, torchRest.y, torchRest.z + axis.z * 0.12, 0, 0, 0, 1, parent);
    handle.quaternion.copy(along);
    const nozzle = put(track(new THREE.CylinderGeometry(0.016, 0.022, 0.12, 8)), mat.brass,
      torchRest.x + axis.x * 0.3, torchRest.y, torchRest.z + axis.z * 0.3, 0, 0, 0, 1, parent, false);
    nozzle.quaternion.copy(along);
  }

  /**
   * A pulled tank power pack on its service stand: engine block with its exhaust manifolds and air cleaner, the
   * transmission at one end, two cooling-fan shrouds on top, all on a four-leg stand (scene frame of `root`).
   */
  function addPowerPackOnStand(root: THREE.Object3D, x: number, z: number, yaw: number): void {
    const pack = new THREE.Group();
    pack.name = 'garage_power_pack_stand';
    pack.position.set(x, 0, z);
    pack.rotation.y = yaw;
    pack.userData.servicePurpose = 'power-pack-service';
    root.add(pack);
    const legGeometry = track(new THREE.BoxGeometry(0.1, 0.46, 0.1));
    for (const [lx, lz] of [[-1.05, -0.5], [1.05, -0.5], [-1.05, 0.5], [1.05, 0.5]]) {
      put(legGeometry, mat.safety, lx, 0.23, lz, 0, 0, 0, 1, pack);
      put(track(new THREE.BoxGeometry(0.28, 0.03, 0.28)), mat.steelDark, lx, 0.015, lz, 0, 0, 0, 1, pack);
    }
    for (const lz of [-0.5, 0.5]) put(track(new THREE.BoxGeometry(2.3, 0.1, 0.12)), mat.steelMid, 0, 0.48, lz, 0, 0, 0, 1, pack);
    put(track(new THREE.BoxGeometry(1.55, 0.72, 0.95)), mat.olive, -0.2, 0.9, 0, 0, 0, 0, 1, pack);
    put(track(new THREE.BoxGeometry(0.62, 0.66, 1.05)), mat.steelDark, 0.88, 0.87, 0, 0, 0, 0, 1, pack);
    for (const lz of [-0.5, 0.5]) {
      put(track(new THREE.CylinderGeometry(0.07, 0.07, 1.4, 10)), mat.steelBright, -0.2, 1.1, lz * 1.06,
        0, 0, Math.PI / 2, 1, pack);
    }
    put(track(new THREE.BoxGeometry(0.5, 0.3, 0.6)), mat.steelMid, -0.55, 1.41, 0, 0, 0, 0, 1, pack);
    for (const fx of [0.12, 0.62]) {
      put(track(new THREE.CylinderGeometry(0.26, 0.26, 0.12, 18)), mat.steelDark, fx, 1.32, 0, 0, 0, 0, 1, pack);
      put(track(new THREE.CylinderGeometry(0.2, 0.2, 0.02, 14)), mat.rubber, fx, 1.39, 0, 0, 0, 0, 1, pack, false);
    }
    put(track(new THREE.TorusGeometry(0.16, 0.025, 6, 14)), mat.rubber, -1.02, 0.95, 0.2, 0, Math.PI / 2, 0, 1, pack);
  }

  /** A welding curtain on its frame: two posts on feet, a top rail, an orange screen (scene frame of `root`). */
  function addWeldCurtain(root: THREE.Object3D, x: number, z: number, yaw: number,
    screen: readonly [number, number] = [2.0, 1.95]): void {
    const frame = new THREE.Group();
    frame.name = 'garage_weld_curtain';
    frame.position.set(x, 0, z);
    frame.rotation.y = yaw;
    frame.userData.servicePurpose = 'hot-work-screen';
    root.add(frame);
    const [W, H] = screen;
    for (const px of [-W / 2, W / 2]) {
      put(track(new THREE.BoxGeometry(0.045, H, 0.045)), mat.steelDark, px, H / 2, 0, 0, 0, 0, 1, frame);
      put(track(new THREE.BoxGeometry(0.06, 0.04, 0.62)), mat.steelDark, px, 0.02, 0, 0, 0, 0, 1, frame);
    }
    put(track(new THREE.BoxGeometry(W, 0.04, 0.04)), mat.steelDark, 0, H, 0, 0, 0, 0, 1, frame);
    const curtain = new THREE.Mesh(track(new THREE.PlaneGeometry(W - 0.08, H - 0.22)), track(shadowMat(
      new THREE.MeshStandardMaterial({
        color: 0xd2621c, emissive: 0x3a1404, roughness: 0.6, metalness: 0,
        transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false,
      }))));
    curtain.name = 'garage_weld_curtain_screen';
    curtain.position.set(0, H / 2 + 0.08, 0);
    curtain.castShadow = false;
    curtain.receiveShadow = true;
    frame.add(curtain);
  }

  async function createLegacyVisual(
    specId: 't90a_burlak_proto' | 'm1a1_abrams_hc' | 'leo2a4m' | 't90am' | 'xk2_black_panther',
    camoSeed: number,
  ): Promise<GarageWorkshopVisual> {
    if (preparedVisual?.specId === specId) return preparedVisual.visual;
    if (!workshopFleet) throw new Error('garage workshop fleet was not prepared');
    const visual = await workshopFleet.createVisual(specId, {
      camoSeed,
      ...WORKSHOP_PRESENTATION_OPTIONS,
    });
    if (disposed) {
      visual.dispose();
      throw pausedWork;
    }
    // A completed transfer remains privately owned if Battle starts while it
    // is in flight. The same next chunk reuses it after return; no bay assembly
    // or reveal runs during covered Battle loading.
    preparedVisual = { specId, visual };
    workshopVisuals.push(visual);
    (group.userData.workshopTransferTimings ||= []).push({
      specId,
      ...visual.root.userData.workshopTransferTimings,
      finish: visual.root.userData.workshopFinish,
      textureCount: visual.root.userData.workshopTextureCount,
      materialCount: visual.root.userData.workshopMaterialCount,
      payload: visual.root.userData.workshopTransferPayload,
    });
    visual.resetForGaragePresentation?.();
    return visual;
  }

  function requireGarageWork(stillValid: () => boolean): void {
    if (disposed || !stillValid()) throw pausedWork;
  }

  /**
   * A barrel stand under a turret's gun (2026-10-10, wave 357: "its long gun barrel unsupported"): a splayed A-frame
   * on a base plate with a rubber-lined V-block under the barrel at `along` of its length, painted the Garage's
   * safety colour. Built in the workshop frame from the gun's own world pose.
   */
  function addBarrelStand(gunRoot: THREE.Object3D | undefined, along: number, name: string): void {
    if (!gunRoot) return;
    legacyVerdantRoot.updateMatrixWorld(true);
    const origin = gunRoot.getWorldPosition(new THREE.Vector3());
    const axis = new THREE.Vector3(0, 0, 1).transformDirection(gunRoot.matrixWorld);
    const bounds = new THREE.Box3().setFromObject(gunRoot);
    if (bounds.isEmpty()) return;
    // the barrel's reach along its axis: the farthest bounds corner
    let reach = 0;
    for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) reach = Math.max(reach, new THREE.Vector3(x, y, z).sub(origin).dot(axis));
    }
    if (reach < 1.5) return;
    const atWorld = origin.clone().addScaledVector(axis, reach * along);
    const at = legacyVerdantRoot.worldToLocal(atWorld.clone());
    const top = at.y - 0.1;
    if (top < 0.4) return;
    const stand = new THREE.Group();
    stand.name = name;
    stand.position.set(at.x, 0, at.z);
    const axisLocal = legacyVerdantRoot.worldToLocal(atWorld.clone().add(axis)).sub(at);
    stand.rotation.y = Math.atan2(axisLocal.x, axisLocal.z);
    stand.userData.supportMode = 'a-frame-barrel-stand';
    legacyVerdantRoot.add(stand);
    put(track(new THREE.BoxGeometry(0.62, 0.04, 0.44)), mat.steelDark, 0, 0.02, 0, 0, 0, 0, 1, stand);
    const leg = track(new THREE.BoxGeometry(0.07, Math.hypot(top - 0.08, 0.24), 0.07));
    for (const side of [-1, 1]) {
      put(leg, mat.safety, side * 0.12, (top - 0.04) / 2, 0, 0, 0, side * Math.atan2(0.24, top - 0.08), 1, stand);
    }
    put(track(new THREE.BoxGeometry(0.34, 0.06, 0.08)), mat.safety, 0, top * 0.45, 0, 0, 0, 0, 1, stand);
    for (const side of [-1, 1]) {
      put(track(new THREE.BoxGeometry(0.14, 0.05, 0.12)), mat.steelMid, side * 0.07, top - 0.01, 0, 0, 0, side * -0.6, 1, stand);
    }
    put(track(new THREE.BoxGeometry(0.1, 0.02, 0.1)), mat.rubber, 0, top + 0.01, 0, 0, 0, 0, 1, stand);
  }

  function placeGunRig(
    source: THREE.Object3D | undefined,
    sourceVehicleId: string,
    x: number,
    y: number,
    z: number,
    scale = 1,
  ): THREE.Group | null {
    if (!source) return null;
    const holder = markModernPart(new THREE.Group(), sourceVehicleId, 'gun_assembly');
    holder.position.set(x, y, z);
    holder.rotation.y = Math.PI / 2;
    holder.scale.setScalar(scale);
    const gun = source.clone(true);
    gun.position.set(0, 0, 0);
    gun.rotation.set(0, 0, 0);
    gun.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    holder.add(gun);
    legacyVerdantRoot.add(holder);
    return holder;
  }

  function serviceMachineGun(
    parent: THREE.Object3D,
    variant: 'm2' | 'dshk',
    shield: boolean,
    x: number,
    seed: number,
  ): THREE.Group {
    const sourceId = variant === 'dshk' ? 't90am' : 'm1a1_abrams_hc';
    const component = variant === 'dshk' ? 'dshk_service_mount' : 'm2_service_mount';
    const mg = markModernPart(new THREE.Group(), sourceId, component);
    mg.position.set(x, 1.02, 0);
    mg.rotation.y = Math.PI / 2;
    mg.scale.setScalar(1.18);
    const parts = DECOR_KITS.aamg({ rng: mulberry32(seed), v: variant, shield, ring: false });
    for (const part of parts) {
      const material = part.mat === 'kit' ? mat.olive : mat.oily;
      const mesh = new THREE.Mesh(track(part.geo), material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mg.add(mesh);
    }
    parent.add(mg);
    return mg;
  }

  // The Garage's one slideshow (garage r9, 2026-10-17; the owner: "remove that screen glitching through the floor ... we
  // already have one"): the old primary archive monitor stood inside Verdant's back-wall mezzanine, its deck slicing the
  // picture, so it is not built at all; the west-wall screen the owner kept is the only display and owns the driver. It is
  // a CRT again (garage 231; the owner, 2026-10-21: "make it a crt screen like the one we removed"): bulged glass, the
  // picture barrel-warped into rounded corners, raster lines, a slow hum bar and vignetted corners, in the kit's CRT
  // housing (garageDisplayKit.ts buildSlideshowFrame), still dimmed and drained toward grey (the re-judge, 2026-10-15).
  // Its stills are decoded at 1024 x 576 (createImageBitmap resize, a canvas where that is missing): 3.1 MB resident
  // each instead of 10.55 MB, the current image alone at rest and the next one only for the 720 ms crossfade.
  let battleScreenMaterial: THREE.ShaderMaterial | null = null;
  let battleScreenMesh: THREE.Mesh | null = null;
  // Verdant's screen root (its CRT housing is Verdant's kit's) and the yard mount the outdoor Garages hang the same screen
  // on, at the pose their pack builds its housing (garageSlideshowPlacement.ts): one screen, one material, one driver
  let battleScreenVerdantRoot: THREE.Group | null = null;
  const battleScreenYardRoot = new THREE.Group();
  battleScreenYardRoot.name = 'garage_slideshow_yard_mount';
  battleScreenYardRoot.visible = false;
  group.add(battleScreenYardRoot);
  let battleScreenShown = false;
  let battleScreenFallbackTexture: THREE.Texture | null = null;
  let battleScreenCurrentTexture: THREE.Texture | null = null;
  let battleScreenNextTexture: THREE.Texture | null = null;
  let battleScreenTimer: number | null = null;
  let battleScreenFrame: number | null = null;
  let battleScreenGeneration = 0;
  let battleScreenIndex = 0;
  let battleScreenLoading = false;
  let battleScreenTransitionStartedAt = 0;
  // the arriving Garage's own still, taken the moment the screen is free (an arrival during a load or a crossfade used to
  // leave the previous Garage's still up for a whole hold and then cycle past its own)
  let battleScreenWanted: number | null = null;
  // the rotation: the featured stills, and the gallery's once it has loaded (with its openers' places in the rotation)
  let battleScreenShots: readonly BattleScreenShot[] = GARAGE_BATTLE_SCREEN_SHOTS;
  let battleScreenOpeners: ReadonlyMap<string, number> = new Map();

  /** The gallery joins the rotation (once); a failed load leaves the featured stills, and the next start asks again. */
  async function joinGalleryToBattleScreen(): Promise<void> {
    if (battleScreenShots !== GARAGE_BATTLE_SCREEN_SHOTS) return;
    const gallery = await galleryShotsChunk.load().catch(() => null);
    if (!gallery || battleScreenShots !== GARAGE_BATTLE_SCREEN_SHOTS) return;
    const first = GARAGE_BATTLE_SCREEN_SHOTS.length;
    const index = new Map(gallery.GALLERY_SHOTS.map((shot, n) => [shot.id, first + n]));
    battleScreenShots = Object.freeze([...GARAGE_BATTLE_SCREEN_SHOTS,
      ...gallery.GALLERY_SHOTS.map((shot) => ({ img: shot.img, maps: [shot.map] }))]);
    battleScreenOpeners = new Map(Object.entries(gallery.GALLERY_OPENERS).flatMap(([map, id]) => {
      const at = index.get(id);
      return at === undefined ? [] : [[map, at] as const];
    }));
    group.userData.battleScreenImageCount = battleScreenShots.length;
  }

  function disposeBattleScreenTexture(texture: THREE.Texture | null): void {
    if (!texture || texture === battleScreenFallbackTexture) return;
    const image = texture.image as { close?: () => void } | null;
    texture.dispose();
    if (image && typeof image.close === 'function') image.close();
  }

  function decodeBattleScreenImage(src: string): Promise<THREE.Texture | null> {
    const finish = (texture: THREE.Texture): THREE.Texture => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(4, aniso);
      texture.minFilter = THREE.LinearMipmapLinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = true;
      texture.userData.archiveSource = src;
      texture.needsUpdate = true;
      return texture;
    };
    const viaCanvas = (): Promise<THREE.Texture | null> => new Promise((resolve) => {
      const image = new Image();
      image.decoding = 'async';
      image.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = BATTLE_SCREEN_DECODE_W;
        canvas.height = BATTLE_SCREEN_DECODE_H;
        const context = canvas.getContext('2d');
        if (!context) { resolve(null); return; }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(finish(new THREE.CanvasTexture(canvas)));
      };
      image.onerror = () => resolve(null);
      image.src = src;
    });
    if (typeof createImageBitmap !== 'function' || typeof fetch !== 'function') return viaCanvas();
    return fetch(src)
      .then((response) => (response.ok ? response.blob() : Promise.reject(new Error(`archive ${response.status}`))))
      .then((blob) => createImageBitmap(blob, {
        resizeWidth: BATTLE_SCREEN_DECODE_W,
        resizeHeight: BATTLE_SCREEN_DECODE_H,
        resizeQuality: 'high',
        imageOrientation: 'flipY',
      }))
      .then((bitmap) => {
        const texture = new THREE.Texture(bitmap as unknown as HTMLImageElement);
        texture.flipY = false; // flipped at decode
        return finish(texture);
      })
      .catch(() => viaCanvas());
  }

  function loadBattleScreenTexture(index: number): Promise<THREE.Texture | null> {
    const shot = battleScreenShots[index];
    if (!shot) return Promise.resolve(null);
    const generation = battleScreenGeneration;
    return decodeBattleScreenImage(shot.img).then((texture) => {
      if (texture && generation !== battleScreenGeneration) {
        disposeBattleScreenTexture(texture);
        return null;
      }
      return texture;
    });
  }

  function scheduleBattleScreenAdvance(delay = BATTLE_SCREEN_HOLD_MS): void {
    if (battleScreenTimer !== null || battleScreenFrame !== null || battleScreenLoading
        || !battleScreenMaterial || !battleScreenCurrentTexture) return;
    battleScreenTimer = window.setTimeout(() => {
      battleScreenTimer = null;
      // The garage phase owner removes this whole root from the scene during
      // battle. Stop here instead of polling; onBeforeRender restarts the
      // archive on the first garage-return frame, preserving zero battle cost.
      if (!group.parent || !group.visible || !battleScreenShown || document.hidden) return;
      void advanceBattleScreen();
    }, delay);
  }

  function finishBattleScreenTransition(nextIndex: number): void {
    if (!battleScreenMaterial || !battleScreenNextTexture) return;
    disposeBattleScreenTexture(battleScreenCurrentTexture);
    battleScreenCurrentTexture = battleScreenNextTexture;
    battleScreenNextTexture = null;
    battleScreenIndex = nextIndex;
    battleScreenMaterial.uniforms.uImageA.value = battleScreenCurrentTexture;
    battleScreenMaterial.uniforms.uImageB.value = battleScreenCurrentTexture;
    battleScreenMaterial.uniforms.uTransition.value = 0;
    battleScreenFrame = null;
    group.userData.battleScreenResidentImageCount = 1;
    group.userData.battleScreenCurrentImage = battleScreenShots[battleScreenIndex]?.img || '';
    if (group.parent && group.visible && !document.hidden && !takeWantedBattleScreen()) scheduleBattleScreenAdvance();
  }

  /** The screen is free: show the arriving Garage's still now (true), or carry on the cycle (false). */
  function takeWantedBattleScreen(): boolean {
    const wanted = battleScreenWanted;
    if (wanted === null || wanted === battleScreenIndex) {
      battleScreenWanted = null;
      return false;
    }
    if (battleScreenTimer !== null) { window.clearTimeout(battleScreenTimer); battleScreenTimer = null; }
    void advanceBattleScreen(wanted); // which clears the wanted still as it takes it
    return true;
  }

  function animateBattleScreenTransition(now: number, nextIndex: number): void {
    if (!battleScreenMaterial || !battleScreenNextTexture) {
      battleScreenFrame = null;
      return;
    }
    if (!group.parent || !group.visible || document.hidden) {
      finishBattleScreenTransition(nextIndex);
      return;
    }
    const elapsed = Math.max(0, now - battleScreenTransitionStartedAt);
    const linear = Math.min(1, elapsed / BATTLE_SCREEN_SCROLL_MS);
    battleScreenMaterial.uniforms.uTransition.value = linear * linear * (3 - 2 * linear);
    if (linear >= 1) {
      finishBattleScreenTransition(nextIndex);
      return;
    }
    battleScreenFrame = window.requestAnimationFrame((time) => {
      animateBattleScreenTransition(time, nextIndex);
    });
  }

  async function advanceBattleScreen(targetIndex: number | null = null): Promise<void> {
    if (!battleScreenMaterial || !battleScreenCurrentTexture
        || battleScreenFrame !== null || battleScreenLoading
        || battleScreenShots.length < 2) return;
    const nextIndex = targetIndex ?? battleScreenWanted ?? (battleScreenIndex + 1) % battleScreenShots.length;
    const takesWanted = nextIndex === battleScreenWanted;
    if (takesWanted) battleScreenWanted = null;
    battleScreenLoading = true;
    const texture = await loadBattleScreenTexture(nextIndex);
    battleScreenLoading = false;
    if (!texture || !battleScreenMaterial) {
      if (takesWanted && battleScreenWanted === null) battleScreenWanted = nextIndex; // the retry tries it again
      if (group.parent && group.visible && !document.hidden) scheduleBattleScreenAdvance(1_500);
      return;
    }
    battleScreenNextTexture = texture;
    group.userData.battleScreenResidentImageCount = 2;
    battleScreenMaterial.uniforms.uImageB.value = texture;
    battleScreenTransitionStartedAt = performance.now();
    battleScreenFrame = window.requestAnimationFrame((time) => {
      animateBattleScreenTransition(time, nextIndex);
    });
  }

  /**
   * The slideshow opens on its Garage's own battlefield still, then cycles: the gallery's opener for that battlefield
   * (GALLERY_OPENERS) once the gallery has joined, else its first still with that map (FEATURED_SHOTS' maps field).
   */
  function battleScreenStartIndex(mapId: string): number {
    const opener = battleScreenOpeners.get(mapId);
    if (opener !== undefined) return opener;
    const index = battleScreenShots.findIndex((shot) => shot.maps?.includes(mapId));
    return index >= 0 ? index : 0;
  }

  async function startBattleScreen(fallback: THREE.Texture): Promise<void> {
    if (!battleScreenMaterial || !battleScreenShots.length) return;
    battleScreenCurrentTexture = fallback;
    // an arrival while the gallery loads waits as the wanted still (openSlideshowOnGarage), as during a texture load
    battleScreenLoading = true;
    await joinGalleryToBattleScreen();
    if (!battleScreenMaterial) { battleScreenLoading = false; return; }
    battleScreenWanted = null; // the start below is the current Garage's, in the rotation as it now stands
    battleScreenIndex = battleScreenStartIndex(currentVariant.mapId);
    group.userData.battleScreenWantedImage = battleScreenShots[battleScreenIndex].img;
    battleScreenLoading = true;
    const texture = await loadBattleScreenTexture(battleScreenIndex);
    battleScreenLoading = false;
    if (!texture || !battleScreenMaterial) return;
    battleScreenCurrentTexture = texture;
    battleScreenMaterial.uniforms.uImageA.value = texture;
    battleScreenMaterial.uniforms.uImageB.value = texture;
    group.userData.battleScreenResidentImageCount = 1;
    group.userData.battleScreenCurrentImage = battleScreenShots[battleScreenIndex].img;
    if (!takeWantedBattleScreen()) scheduleBattleScreenAdvance();
  }

  /** Hang the one screen on Verdant's panel, or on the yard mount at an outdoor Garage's slideshow pose. */
  function placeSlideshowScreen(isVerdant: boolean): boolean {
    const pose = isVerdant ? null : garageSlideshowPose(currentVariant.architecture);
    if (battleScreenMesh) {
      if (pose) {
        battleScreenYardRoot.position.set(pose.position[0], pose.position[1], pose.position[2]);
        battleScreenYardRoot.rotation.set(0, pose.yaw, 0);
        battleScreenYardRoot.add(battleScreenMesh);
        battleScreenMesh.position.set(0, 0, 0);
        battleScreenMesh.scale.setScalar(pose.width / BATTLE_SCREEN_PANEL_W);
      } else if (battleScreenVerdantRoot) {
        battleScreenVerdantRoot.add(battleScreenMesh);
        battleScreenMesh.position.set(0, 0, GARAGE_VERDANT_SLIDESHOW.glassZ);
        battleScreenMesh.scale.setScalar(1);
      }
      // the workshop optimizer freezes every static matrix under the dressing (matrixAutoUpdate off): a moved mount
      // and screen write their own
      battleScreenYardRoot.updateMatrix();
      battleScreenMesh.updateMatrix();
    }
    battleScreenYardRoot.visible = pose !== null;
    group.userData.battleScreenPlacement = pose ? 'yard-pose' : isVerdant ? 'verdant-west-wall' : 'none';
    return isVerdant || pose !== null;
  }

  /**
   * On arriving in a Garage the slideshow opens on that Garage's own map still, then cycles. During a load or a crossfade
   * the still waits as the wanted one and is taken the moment the screen is free.
   */
  function openSlideshowOnGarage(): void {
    const start = battleScreenStartIndex(currentVariant.mapId);
    group.userData.battleScreenWantedImage = battleScreenShots[start]?.img || '';
    if (battleScreenFrame !== null || battleScreenLoading) {
      battleScreenWanted = start;
      return;
    }
    battleScreenWanted = null;
    if (start !== battleScreenIndex) {
      if (battleScreenTimer !== null) { window.clearTimeout(battleScreenTimer); battleScreenTimer = null; }
      void advanceBattleScreen(start);
      return;
    }
    scheduleBattleScreenAdvance();
  }

  function setVariant(variantId: string): string {
    currentVariant = getGarageVariant(variantId);
    group.userData.garageVariantId = currentVariant.id;
    group.userData.garageMapId = currentVariant.mapId;
    // Verdant keeps its hall's own paint; outdoors the exhibit's frames take the pack's shelter paint and one safety
    // yellow, so the bays and the facility around them read as one construction (wave 357: "three-colour tangles").
    if (currentVariant.id === 'verdant_motor_pool') {
      mat.safety.color.setHex(currentVariant.accent);
      // Verdant's hall steel in a neutral works grey, not navy (2026-10-11, wave 402: "drowned in a flat dark-navy cast")
      mat.blueSteel.color.setHex(0x4b504e);
    } else {
      const finish = GARAGE_SHELTER_FINISHES[currentVariant.architecture] ?? GARAGE_SHELTER_FINISHES.field_shed;
      mat.safety.color.setHex(0xa8862c);
      mat.blueSteel.color.setHex(finish.frame);
    }
    bayFill.color.setHex(currentVariant.lightTint);
    const [layoutX, layoutZ, layoutYaw] = getGarageWorkshopLayoutPose(currentVariant);
    legacyVerdantRoot.position.set(layoutX, 0, layoutZ);
    legacyVerdantRoot.rotation.y = layoutYaw;
    legacyVerdantRoot.updateMatrix();
    const isVerdant = currentVariant.id === 'verdant_motor_pool';
    placeAbramsBay(currentVariant);
    // One demand-loaded four-bay exhibit is shared by every Garage. The four
    // diagonally opposed service stations already fill all quadrants, while
    // this tiny layout pose shifts/rotates the complete set against each
    // environment's landmark. Verdant alone keeps wall-mounted interior
    // clutter because only its enclosed shell provides real supporting walls;
    // all four authored service bays are part of this shared root and remain
    // visible in every Garage. The slideshow panel stands in Verdant only.
    legacyVerdantRoot.visible = true;
    verdantInteriorRoot.visible = isVerdant;
    battleScreenOwner.visible = isVerdant;
    for (const owner of verdantKitOwners) owner.visible = isVerdant;
    battleScreenShown = placeSlideshowScreen(isVerdant);
    group.userData.battleScreenVisible = battleScreenShown;
    if (battleScreenShown && battleScreenCurrentTexture) openSlideshowOnGarage();
    group.userData.verdantOriginalVisible = legacyVerdantRoot.children.length > 0;
    group.userData.workshopTriangleCount = group.userData.verdantOriginalTriangleCount || 0;
    group.userData.activeWorkshopTriangleCount =
      group.userData.verdantOriginalTriangleCount || 0;
    group.userData.workshopExhibitCount = 5;
    group.userData.sharedMaintenanceBayCount = 4;
    group.userData.sharedMaintenanceBayIds = [...SHARED_MAINTENANCE_BAY_IDS];
    group.userData.sharedMaintenanceBayQuadrants = [
      ...SHARED_MAINTENANCE_BAY_QUADRANTS[isVerdant ? 'verdant' : 'outdoor'],
    ];
    // Verdant's Abrams and K2 bays exchange quadrants as two half-turned owners;
    // outdoors only the K2 keeps that swap.
    group.userData.swappedServiceBayIds = isVerdant ? ['abrams_welding', 'rolled_k2'] : ['rolled_k2'];
    group.userData.abramsServiceLandmark = isVerdant ? 'east-flammable-canisters' : 'west-center-hoist';
    group.userData.workshopOrbitCoverageDegrees = 360;
    group.userData.workshopSceneMode = isVerdant
      ? 'verdant-workshop' : 'environment-service-exhibits';
    return currentVariant.id;
  }

  function prepareK2TeardownHull(
    tank: THREE.Object3D,
    hull: THREE.Object3D | undefined,
    turret: THREE.Object3D | undefined,
  ): void {
    if (turret) turret.visible = false;
    if (hull) {
      // The tracks and road wheels come off before a hull goes in the rotisserie (wave 393: "its road wheels still
      // bolted on along both edges, which no depot would do"); the suspension arms, hubs, idlers and sprockets stay, so
      // the hull keeps its anatomy (wave 377: "an anonymous dark-green box"). The wheels lie stacked beside the rig and
      // the shoes on their pallet.
      const removedGear: THREE.Object3D[] = [];
      hull.traverse((object) => {
        const name = object.name || '';
        if (/^(gearTrack|gearThrownLinks|gearShadow|hullRunningGearTrack|k2_track_rubber)/.test(name)
          || (/^gearRoadWheel/.test(name) && !/Hub/.test(name))) {
          removedGear.push(object);
        }
      });
      const hiddenGearOwner = new THREE.Group();
      hiddenGearOwner.name = 'verdant_original_removed_k2_running_gear';
      hiddenGearOwner.visible = false;
      tank.add(hiddenGearOwner);
      for (const object of removedGear) hiddenGearOwner.attach(object);
    }
    tank.traverse((object) => {
      if (object.userData.authoredShadowProxy) object.visible = false;
    });
  }

  /**
   * The rolled K2 reads as a stripped hull, not a slab (2026-10-10, wave 357: "a featureless dark-green slab with a few
   * knobs"): with its tracks off and its wheels on, the hull shows what a teardown exposes, in the hull's own frame so
   * it rolls with it: the engine deck lifted off with the bay open and its harnesses hanging, the driver's hatch swung
   * open and the belly escape hatch out, and the bolt rows where the mine plate came off.
   */
  function addK2StrippedAnatomy(tank: THREE.Object3D, hull: THREE.Object3D | undefined): void {
    if (!hull) return;
    tank.updateMatrixWorld(true);
    const inverse = tank.matrixWorld.clone().invert();
    const box = new THREE.Box3();
    const local = new THREE.Box3();
    hull.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible || !mesh.geometry) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      local.copy(mesh.geometry.boundingBox!).applyMatrix4(inverse.clone().multiply(mesh.matrixWorld));
      box.union(local);
    });
    if (box.isEmpty()) return;
    const anatomy = markModernPart(new THREE.Group(), 'xk2_black_panther', 'stripped_hull_anatomy');
    anatomy.name = 'k2_stripped_hull_anatomy';
    tank.add(anatomy);
    const halfWidth = (box.max.x - box.min.x) / 2;
    const cx = (box.max.x + box.min.x) / 2;
    const top = box.max.y;
    const belly = box.min.y;
    const front = box.max.z;
    const rear = box.min.z;
    const length = front - rear;
    // the engine deck lifted off: a dark open bay with its frame, the radiator core and hanging harnesses
    const bayLength = Math.min(2.2, length * 0.3);
    const bayZ = rear + bayLength / 2 + 0.25;
    put(track(new THREE.BoxGeometry(halfWidth * 1.5, 0.02, bayLength)), mat.rubber, cx, top + 0.005, bayZ, 0, 0, 0, 1, anatomy);
    for (const sx of [-1, 1]) {
      put(track(new THREE.BoxGeometry(0.08, 0.06, bayLength)), mat.steelMid, cx + sx * halfWidth * 0.76, top + 0.03, bayZ,
        0, 0, 0, 1, anatomy);
    }
    for (const sz of [-1, 1]) {
      put(track(new THREE.BoxGeometry(halfWidth * 1.6, 0.06, 0.08)), mat.steelMid, cx, top + 0.03, bayZ + sz * bayLength / 2,
        0, 0, 0, 1, anatomy);
    }
    put(track(new THREE.BoxGeometry(halfWidth * 1.1, 0.12, 0.5)), mat.steelDark, cx, top + 0.07, bayZ - bayLength * 0.25,
      0, 0, 0, 1, anatomy);
    const harness = track(new THREE.CylinderGeometry(0.018, 0.018, 0.55, 6));
    for (let lead = 0; lead < 4; lead++) {
      put(harness, lead % 2 ? mat.rubber : mat.extRed, cx - halfWidth * 0.5 + lead * halfWidth * 0.32, top + 0.25,
        bayZ + bayLength * 0.2, 0.2 * lead, 0.5 + lead * 0.15, 0, 1, anatomy);
    }
    // the driver's hatch swung open on its hinge, the belly escape hatch out beside its ring
    const hatch = track(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 18));
    put(hatch, mat.olive, cx + halfWidth * 0.35, top + 0.3, front - 0.85, 0, 0, 1.2, 1, anatomy);
    put(track(new THREE.TorusGeometry(0.33, 0.03, 6, 20).rotateX(Math.PI / 2)), mat.steelDark,
      cx + halfWidth * 0.1, top + 0.01, front - 0.85, 0, 0, 0, 1, anatomy);
    put(track(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 18)), mat.rubber, cx - halfWidth * 0.2, belly - 0.012,
      (front + rear) / 2 + 0.6, 0, 0, 0, 1, anatomy);
    put(track(new THREE.TorusGeometry(0.31, 0.025, 6, 20).rotateX(Math.PI / 2)), mat.steelMid, cx - halfWidth * 0.2,
      belly - 0.02, (front + rear) / 2 + 0.6, 0, 0, 0, 1, anatomy);
    // belly bolt rows where the add-on mine plate came off
    const bolt = track(new THREE.CylinderGeometry(0.018, 0.018, 0.03, 6));
    for (let row = 0; row < 2; row++) {
      for (let k = 0; k < 14; k++) {
        put(bolt, mat.steelBright, cx + (row ? 1 : -1) * halfWidth * 0.62, belly - 0.012,
          rear + length * (0.15 + k * 0.05), 0, 0, 0, 1, anatomy, false);
      }
    }
    anatomy.userData.exposed = ['open-engine-bay', 'hanging-harnesses', 'open-drivers-hatch', 'belly-escape-hatch',
      'mine-plate-bolt-rows'];
  }

  function addK2RoadWheelStacks(
    tires: THREE.Mesh | undefined,
    discs: THREE.Mesh | undefined,
  ): void {
    if (!tires?.geometry || !discs?.geometry) return;
    if (!tires.geometry.boundingBox) tires.geometry.computeBoundingBox();
    const size = new THREE.Vector3();
    tires.geometry.boundingBox?.getSize(size);
    const rise = Math.max(0.14, size.x * 0.92);
    const wheelPositions: Array<readonly [number, number, number]> = [];
    for (const [x, z, count] of [[-21.25, -8.65, 4], [-20.20, -9.75, 4]] as const) {
      for (let index = 0; index < count; index++) {
        wheelPositions.push([x, 0.10 + rise * (index + 0.5), z]);
      }
    }
    const wheelTires = markModernPart(
      new THREE.InstancedMesh(tires.geometry, tires.material, wheelPositions.length),
      'xk2_black_panther',
      'road_wheel_tires',
    );
    const wheelDiscs = markModernPart(
      new THREE.InstancedMesh(discs.geometry, discs.material, wheelPositions.length),
      'xk2_black_panther',
      'road_wheel_discs',
    );
    const wheelRotation = new THREE.Euler(0, 0, Math.PI / 2);
    const wheelMatrix = new THREE.Matrix4();
    wheelPositions.forEach(([x, y, z], index) => {
      wheelMatrix.makeRotationFromEuler(wheelRotation).setPosition(x, y, z);
      wheelTires.setMatrixAt(index, wheelMatrix);
      wheelDiscs.setMatrixAt(index, wheelMatrix);
    });
    wheelTires.instanceMatrix.needsUpdate = true;
    wheelDiscs.instanceMatrix.needsUpdate = true;
    wheelTires.castShadow = wheelTires.receiveShadow = true;
    wheelDiscs.castShadow = wheelDiscs.receiveShadow = true;
    legacyVerdantRoot.add(wheelTires, wheelDiscs);
    track(wheelTires);
    track(wheelDiscs);
  }

  function addServiceRoadWheelDolly(
    parent: THREE.Object3D,
    sourceVehicleId: 't90a_burlak_proto' | 'm1a1_abrams_hc',
    tires: THREE.Mesh | undefined,
    discs: THREE.Mesh | undefined,
    x: number,
    z: number,
    yaw: number,
  ): void {
    if (!tires?.geometry || !discs?.geometry) return;
    if (!tires.geometry.boundingBox) tires.geometry.computeBoundingBox();
    const tireSize = new THREE.Vector3();
    tires.geometry.boundingBox?.getSize(tireSize);
    const wheelRadius = Math.max(0.32, tireSize.y / 2, tireSize.z / 2);
    const dollyLength = Math.max(3.0, wheelRadius * 8.3);
    const dolly = markModernPart(
      new THREE.Group(), sourceVehicleId, 'connected_road_wheel_dolly',
    );
    dolly.name = `garage_${sourceVehicleId}_road_wheel_service_dolly`;
    dolly.position.set(x, 0, z);
    dolly.rotation.y = yaw;
    dolly.userData.supportMode = 'connected-caster-wheel-service-dolly';
    dolly.userData.supportedWheelCount = 4;
    parent.add(dolly);

    const baseRailGeometry = track(new THREE.BoxGeometry(0.12, 0.12, dollyLength));
    const crossmemberGeometry = track(new THREE.BoxGeometry(1.08, 0.10, 0.12));
    const keeperGeometry = track(new THREE.BoxGeometry(0.09, 0.09, dollyLength - 0.3));
    for (const railX of [-0.42, 0.42]) {
      put(baseRailGeometry, mat.steelDark, railX, 0.16, 0,
        0, 0, 0, 1, dolly).name = `${dolly.name}_connected_base_rail`;
    }
    for (const crossZ of [-dollyLength / 2 + 0.12, dollyLength / 2 - 0.12]) {
      put(crossmemberGeometry, mat.safety, 0, 0.17, crossZ,
        0, 0, 0, 1, dolly).name = `${dolly.name}_connected_crossmember`;
      for (const casterX of [-0.42, 0.42]) {
        put(G.caster, mat.rubber, casterX, 0.07, crossZ,
          0, 0, Math.PI / 2, 0.85, dolly, false).name = `${dolly.name}_caster`;
      }
    }
    put(keeperGeometry, mat.steelMid, -0.20, 0.25 + wheelRadius, 0,
      0, 0, 0, 1, dolly).name = `${dolly.name}_wheel_keeper`;

    const wheelPositions = [-3, -1, 1, 3].map((slot) => (
      [0, 0.25 + wheelRadius, slot * wheelRadius * 1.02] as const
    ));
    const wheelTires = markModernPart(
      new THREE.InstancedMesh(tires.geometry, tires.material, wheelPositions.length),
      sourceVehicleId,
      'service_road_wheel_tires',
    );
    const wheelDiscs = markModernPart(
      new THREE.InstancedMesh(discs.geometry, discs.material, wheelPositions.length),
      sourceVehicleId,
      'service_road_wheel_discs',
    );
    const wheelMatrix = new THREE.Matrix4();
    wheelPositions.forEach(([wheelX, wheelY, wheelZ], index) => {
      wheelMatrix.makeTranslation(wheelX, wheelY, wheelZ);
      wheelTires.setMatrixAt(index, wheelMatrix);
      wheelDiscs.setMatrixAt(index, wheelMatrix);
    });
    wheelTires.instanceMatrix.needsUpdate = true;
    wheelDiscs.instanceMatrix.needsUpdate = true;
    wheelTires.castShadow = wheelTires.receiveShadow = true;
    wheelDiscs.castShadow = wheelDiscs.receiveShadow = true;
    dolly.add(wheelTires, wheelDiscs);
    track(wheelTires);
    track(wheelDiscs);
  }

  function addK2TrackShoePallet(pads: THREE.Mesh | undefined): void {
    if (!pads?.geometry) return;
    const pallet = markModernPart(new THREE.Group(), 'xk2_black_panther', 'track_shoe_pallet');
    pallet.position.set(-21.15, 0, -13.45);
    pallet.rotation.y = -0.12;
    legacyVerdantRoot.add(pallet);
    put(track(new THREE.BoxGeometry(1.75, 0.11, 1.15)), mat.timberDark,
      0, 0.06, 0, 0, 0, 0, 1, pallet);
    const shoes = markModernPart(
      new THREE.InstancedMesh(pads.geometry, pads.material, 8),
      'xk2_black_panther',
      'track_shoes',
    );
    const shoeRotation = new THREE.Euler();
    const shoeMatrix = new THREE.Matrix4();
    let shoeIndex = 0;
    for (let row = 0; row < 4; row++) {
      for (let column = 0; column < 2; column++) {
        shoeRotation.set(Math.PI, column % 2 ? 0.035 : -0.035, 0);
        shoeMatrix.makeRotationFromEuler(shoeRotation).setPosition(
          -0.38 + column * 0.76,
          0.19,
          -0.35 + row * 0.23,
        );
        shoes.setMatrixAt(shoeIndex++, shoeMatrix);
      }
    }
    shoes.instanceMatrix.needsUpdate = true;
    shoes.castShadow = shoes.receiveShadow = true;
    pallet.add(shoes);
    track(shoes);
  }

  function addCoreShellRack(): void {
    const rack = new THREE.Group();
    rack.position.set(22.1, 0, 1.8);
    rack.rotation.y = -Math.PI / 2;
    group.add(rack);
    put(track(new THREE.BoxGeometry(2.3, 0.08, 0.8)), mat.steelMid,
      0, 0.06, 0, 0, 0, 0, 1, rack);
    put(track(new THREE.BoxGeometry(2.3, 0.06, 0.7)), mat.steelMid,
      0, 0.62, 0, 0, 0, 0, 1, rack);
    const post = track(new THREE.BoxGeometry(0.07, 1.25, 0.07));
    for (const px of [-1.1, 1.1]) {
      put(post, mat.safety, px, 0.62, -0.3, 0, 0, 0, 1, rack);
      put(post, mat.safety, px, 0.62, 0.3, 0, 0, 0, 1, rack);
    }
    // The rounds stay in their sealed transport containers (2026-10-10, wave 357: "live shells stand in an open rack
    // under a FLAMMABLE sign"): green ammunition boxes with latches and rope handles on both shelves, a stencil band,
    // and the empty pallet beside the rack.
    const ammoBox = track(new THREE.BoxGeometry(0.98, 0.28, 0.3));
    const latch = track(new THREE.BoxGeometry(0.06, 0.08, 0.02));
    const handle = track(new THREE.BoxGeometry(0.16, 0.025, 0.03));
    const band = track(new THREE.BoxGeometry(0.4, 0.06, 0.004));
    for (const shelfY of [0.24, 0.79]) {
      for (const [boxX, boxZ] of [[-0.52, -0.16], [0.52, -0.16], [-0.52, 0.17], [0.52, 0.17]] as const) {
        put(ammoBox, mat.olive, boxX, shelfY, boxZ, 0, 0, 0, 1, rack);
        for (const lx of [-0.3, 0.3]) put(latch, mat.steelMid, boxX + lx, shelfY + 0.02, boxZ + 0.152, 0, 0, 0, 1, rack, false);
        put(handle, mat.rubber, boxX, shelfY + 0.155, boxZ, 0, 0, 0, 1, rack, false);
        put(band, mat.safety, boxX, shelfY - 0.06, boxZ + 0.152, 0, 0, 0, 1, rack, false);
      }
    }
    rack.userData.storage = 'sealed-ammunition-containers';
    put(track(new THREE.BoxGeometry(1.1, 0.1, 0.8)), mat.timberDark,
      0.2, 0.05, 0.95, 0.2, 0, 0, 1, rack);
  }

  const chunks: Array<(stillValid: () => boolean) => void | Promise<void>> = [];

  // ==========================================================================
  // CHUNK 1 — static workshop clutter on every wall + floor decals
  // ==========================================================================
  function buildBattleArchiveMonitors(): number {
    // The Garage's one slideshow screen (garage r9). The old primary stood at (0, 4.15, -18.25) inside the back-wall
    // mezzanine, whose deck, column and rails cut through its picture (the owner's screenshot, 2026-10-17): it is not
    // built, so neither its parts nor the static merge's copies of them exist. The west-hall screen the owner kept stands
    // free of the wall, its lit face turned back into the yard (+X) toward the hero; since garage 231 it is a CRT's
    // bulged glass in the CRT housing Verdant's kit builds on its stand (the slideshow clearance receipt keeps every
    // deck, rail and column out of it). A shader crossfades two resident textures; it never uploads a canvas every
    // frame, and the timer sleeps completely while the garage is detached for battle.
    const screenRoot = new THREE.Group();
    screenRoot.name = 'garage_slideshow_panel';
    screenRoot.position.set(-18.35, 4.15, 2.4);
    // Local +Z is the lit face. The west-side installation must point that face back into the service yard (+X),
    // otherwise the camera sees only the housing and the screen reads as a black slab.
    screenRoot.rotation.y = Math.PI / 2;
    screenRoot.userData.mountMode = 'freestanding-west';
    screenRoot.userData.displayFacing = 'inward-to-hero';
    group.userData.battleScreenFacing = 'inward-to-hero';
    legacyVerdantRoot.add(battleScreenOwner);
    battleScreenOwner.add(screenRoot);
    battleScreenVerdantRoot = screenRoot;

    const fallbackTexture = track(new THREE.DataTexture(
      new Uint8Array([10, 20, 18, 255]), 1, 1, THREE.RGBAFormat,
    ));
    battleScreenFallbackTexture = fallbackTexture;
    fallbackTexture.colorSpace = THREE.SRGBColorSpace;
    fallbackTexture.needsUpdate = true;
    battleScreenMaterial = track(new THREE.ShaderMaterial({
      toneMapped: false,
      uniforms: {
        uImageA: { value: fallbackTexture },
        uImageB: { value: fallbackTexture },
        uTransition: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uImageA;
        uniform sampler2D uImageB;
        uniform float uTransition;
        uniform float uTime;
        varying vec2 vUv;

        // Each still is exposed for the panel by its own mean (its smallest mip, one texel): a night street or a
        // furnace salvo lifts toward the bright fields shots instead of reading as a dark slab (the r9 blind critic: "a
        // dark urban-street frame, much less legible than the bright tank still"); a bright still is left as it is.
        vec3 exposed(sampler2D image, vec2 uv) {
          vec3 mean = texture2D(image, vec2(0.5), 16.0).rgb;
          float lift = clamp(log(0.2) / log(clamp(dot(mean, vec3(0.2126, 0.7152, 0.0722)), 0.01, 0.99)), 0.6, 1.0);
          return pow(texture2D(image, uv).rgb, vec3(lift));
        }

        void main() {
          // the tube's face: the picture bows with the glass (a barrel warp) and rounds off at its corners into dark glass
          vec2 c = vUv * 2.0 - 1.0;
          c *= 1.0 + dot(c, c) * 0.04;
          vec2 uv = clamp(c * 0.5 + 0.5, 0.001, 0.999);
          float d = length(max(abs(c) * vec2(1.778, 1.0) - vec2(1.658, 0.88), 0.0)) - 0.12;
          vec3 color = mix(exposed(uImageA, uv), exposed(uImageB, uv), uTransition);
          // raster lines and the phosphor stripes, each fading to its mean before it can alias (far, or on a phone)
          float y = uv.y * 180.0, x = uv.x * 320.0;
          color *= 1.0 + 0.3 * (1.0 - smoothstep(0.3, 0.7, fwidth(y))) * cos(6.2832 * y);
          color *= 1.0 + 0.1 * (1.0 - smoothstep(0.3, 0.7, fwidth(x))) * cos(6.2832 * (x - vec3(0.0, 0.333, 0.667)));
          // a slow hum bar rolling up the picture (20 s a pass) and the tube's darker corners
          float r = (fract(uv.y - uTime * 0.05) - 0.5) * 5.0;
          color *= (1.0 + 0.05 * exp(-r * r)) * (1.0 - 0.32 * smoothstep(0.3, 2.2, dot(c, c)));
          // dimmed and drained toward grey beside the hero (the re-judge, 2026-10-15: the screens were "the brightest
          // and most saturated rectangles in the frame after the tank")
          float luma = dot(color, vec3(0.299, 0.587, 0.114));
          color = mix(vec3(luma), color, 0.55) * 0.62;
          // the unlit glass round the picture (its edge a pixel soft; never a zero-width smoothstep), its sheen high left
          float aa = max(fwidth(d), 1e-4);
          color = mix(vec3(0.012, 0.016, 0.015), color, 1.0 - smoothstep(-aa, aa, d));
          color += 0.018 * (1.0 - smoothstep(0.0, 0.42, length((vUv - vec2(0.28, 0.78)) * vec2(1.6, 1.0))));
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }
      `,
    }));
    battleScreenMaterial.name = 'garage_slideshow_material';
    // 16:9 at 5.86 x 3.296 m: the CRT's glass, its 48 triangles bowed out to 1.5 % of its width at the centre and
    // flush with the housing's face plane at its edges (garageSlideshowPlacement.ts GARAGE_SLIDESHOW_GLASS_BULGE)
    const screenGeometry = track(new THREE.PlaneGeometry(BATTLE_SCREEN_PANEL_W, BATTLE_SCREEN_PANEL_W * 9 / 16, 6, 4));
    const glass = screenGeometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < glass.count; i++) {
      const u = glass.getX(i) / (BATTLE_SCREEN_PANEL_W / 2), v = glass.getY(i) / (BATTLE_SCREEN_PANEL_W * 9 / 32);
      glass.setZ(i, (1 - u * u) * (1 - v * v) * GARAGE_SLIDESHOW_GLASS_BULGE * BATTLE_SCREEN_PANEL_W);
    }
    screenGeometry.computeBoundingSphere();
    battleScreenMesh = put(screenGeometry, battleScreenMaterial,
      0, 0, GARAGE_VERDANT_SLIDESHOW.glassZ, 0, 0, 0, 1, screenRoot, false);
    battleScreenMesh.name = 'garage_slideshow_screen';
    battleScreenMesh.userData.keepWorkshopMesh = true;
    battleScreenMesh.userData.mountMode = 'freestanding-west';
    battleScreenMesh.onBeforeRender = () => {
      // the hum bar's clock, wrapped at 1,000 s (fifty whole passes, so the wrap never jumps)
      if (battleScreenMaterial) battleScreenMaterial.uniforms.uTime.value = (performance.now() % 1e6) * 1e-3;
      if (battleScreenTimer === null && battleScreenFrame === null
          && group.userData.battleScreenCurrentImage) scheduleBattleScreenAdvance();
    };
    group.userData.mapImageCount = 0;
    group.userData.battleScreenMode = 'crt-crossfade-slideshow';
    group.userData.battleScreenWallBay = 'west-freestanding';
    group.userData.battleScreenDisplayCount = 1;
    group.userData.battleScreenImageCount = battleScreenShots.length;
    group.userData.battleScreenResidentImageLimit = 2;
    group.userData.battleScreenResidentImageCount = 0;
    group.userData.battleScreenDecodeSize = [BATTLE_SCREEN_DECODE_W, BATTLE_SCREEN_DECODE_H];
    battleScreenShown = placeSlideshowScreen(currentVariant.id === 'verdant_motor_pool');
    group.userData.battleScreenVisible = battleScreenShown;
    void startBattleScreen(fallbackTexture);
    const interiorChildrenStart = group.children.length;
    return interiorChildrenStart;
  }

  function buildVerdantFactoryArchitecture(): void {
    // Verdant is the only fully enclosed Garage, so give its volume a real
    // second storey and tank-production circulation rather than treating the
    // ceiling as a black lid. Everything below is built from two shared unit
    // geometries and is later instanced/merged by the existing quiet-workshop
    // optimizer; the added architectural depth therefore does not multiply
    // draw submissions or create switch-time work.
    const factoryArchitecture = new THREE.Group();
    factoryArchitecture.name = 'verdant_multilevel_factory_architecture';
    factoryArchitecture.userData.factoryProcessZones = 5;
    factoryArchitecture.userData.elevatedAccessSystems = 4;
    factoryArchitecture.userData.secureStorageSystems = 2;
    factoryArchitecture.userData.structuralConnections = 354;
    factoryArchitecture.userData.unsupportedParts = 0;
    verdantInteriorRoot.add(factoryArchitecture);
    const factoryBox = track(new THREE.BoxGeometry(1, 1, 1));
    const factoryCylinder = track(new THREE.CylinderGeometry(1, 1, 1, 12, 1));
    const factoryPut = (
      material: THREE.Material,
      x: number,
      y: number,
      z: number,
      width: number,
      height: number,
      depth: number,
      ry = 0,
      rz = 0,
      shadows = true,
    ): THREE.Mesh => put(
      factoryBox, material, x, y, z, ry, 0, rz,
      [width, height, depth], factoryArchitecture, shadows,
    );
    const factoryCylinderPut = (
      material: THREE.Material,
      x: number,
      y: number,
      z: number,
      radius: number,
      height: number,
      rx = 0,
      rz = 0,
    ): THREE.Mesh => put(
      factoryCylinder, material, x, y, z, 0, rx, rz,
      [radius, height, radius], factoryArchitecture,
    );
    const factoryChainLink = track(new THREE.TorusGeometry(0.062, 0.014, 5, 10));
    const chainUp = new THREE.Vector3(0, 1, 0);
    const addFactoryChain = (
      name: string,
      start: THREE.Vector3,
      end: THREE.Vector3,
    ): THREE.Group => {
      const chainRoot = new THREE.Group();
      chainRoot.name = name;
      chainRoot.position.copy(start);
      const delta = end.clone().sub(start);
      const length = delta.length();
      chainRoot.quaternion.setFromUnitVectors(chainUp, delta.normalize());
      const linkCount = Math.max(2, Math.ceil(length / 0.115));
      const spacing = length / linkCount;
      for (let index = 0; index < linkCount; index += 1) {
        put(factoryChainLink, mat.steelBright,
          0, (index + 0.5) * spacing, 0,
          index % 2 ? Math.PI / 2 : 0, 0, 0, 1, chainRoot, false);
      }
      factoryArchitecture.add(chainRoot);
      return chainRoot;
    };
    const addFactoryCable = (
      name: string,
      points: readonly THREE.Vector3[],
      material: THREE.Material = mat.rubber,
      radius = 0.034,
    ): THREE.Mesh => {
      const path = new THREE.CatmullRomCurve3([...points], false, 'centripetal');
      const cable = new THREE.Mesh(
        track(new THREE.TubeGeometry(path, Math.max(8, points.length * 6), radius, 6, false)),
        material,
      );
      cable.name = name;
      cable.castShadow = false;
      cable.receiveShadow = false;
      factoryArchitecture.add(cable);
      return cable;
    };

    function buildFactoryStructure(): void {
    // Back-wall mezzanine: ground-seated columns, continuous transverse beams,
    // deck, toe boards, two-height rails and a connected rung ladder.
    factoryPut(mat.steelDark, 0, 4.38, 18.65, 37.0, 0.28, 3.6);
    factoryPut(mat.steelMid, 0, 4.12, 18.65, 37.4, 0.34, 0.42);
    for (const x of [-18, -9, 0, 9, 18]) {
      factoryPut(mat.steelMid, x, 2.08, 19.75, 0.34, 4.16, 0.34);
      factoryPut(mat.steelMid, x, 2.08, 17.15, 0.34, 4.16, 0.34);
      factoryPut(mat.steelDark, x, 0.10, 19.75, 0.92, 0.20, 0.92);
      factoryPut(mat.steelDark, x, 0.10, 17.15, 0.92, 0.20, 0.92);
      factoryPut(mat.safety, x, 5.14, 16.95, 0.10, 1.42, 0.10, 0, 0, false);
    }
    for (const y of [4.62, 5.56]) {
      factoryPut(mat.safety, 0, y, 16.95, 36.4, 0.10, 0.10, 0, 0, false);
    }
    for (const x of [-18.5, 18.5]) {
      factoryPut(mat.safety, x, 4.72, 18.65, 0.10, 0.80, 3.4, 0, 0, false);
    }
    factoryPut(mat.steelMid, -17.15, 2.24, 15.95, 0.16, 4.48, 0.16);
    factoryPut(mat.steelMid, -18.35, 2.24, 15.95, 0.16, 4.48, 0.16);
    for (let rung = 0; rung < 11; rung += 1) {
      factoryPut(mat.steelBright, -17.75, 0.34 + rung * 0.39, 15.95,
        1.28, 0.08, 0.10, 0, 0, false);
    }

    // Two inspection overhangs reach from the mezzanine toward active service
    // bays. Each has its own front supports and guard rails—no floating decks.
    for (const x of [-10.5, 10.5]) {
      factoryPut(mat.steelMid, x, 4.34, 14.75, 5.8, 0.24, 4.4);
      for (const frontX of [x - 2.55, x + 2.55]) {
        factoryPut(mat.steelMid, frontX, 2.12, 12.65, 0.26, 4.24, 0.26);
        factoryPut(mat.steelDark, frontX, 0.10, 12.65, 0.78, 0.20, 0.78);
        factoryPut(mat.safety, frontX, 5.02, 12.55, 0.10, 1.28, 0.10, 0, 0, false);
      }
      for (const y of [4.58, 5.48]) {
        factoryPut(mat.safety, x, y, 12.55, 5.7, 0.10, 0.10, 0, 0, false);
      }
    }
    }

    function buildFactoryCraneSystem(): void {
    // Roof-supported travelling crane with its grounded columns outside every
    // authored service-bay envelope. The previous +/-15.4 by +/-16.8 corners
    // landed directly through the Burlak and rolled-K2 displays. Perimeter
    // columns preserve the same crane silhouette while leaving every tank and
    // maintenance aisle physically clear.
    const craneRunwayX = 21.0;
    const craneColumnZ = 20.4;
    for (const x of [-craneRunwayX, craneRunwayX]) {
      for (const z of [-craneColumnZ, craneColumnZ]) {
        factoryPut(mat.steelDark, x, 0.12, z, 0.98, 0.24, 0.98);
        factoryPut(mat.steelMid, x, 4.08, z, 0.42, 8.16, 0.42);
      }
      factoryPut(mat.steelMid, x, 7.96, 0, 0.52, 0.42, 41.2);
      factoryPut(mat.safety, x, 8.20, 0, 0.22, 0.16, 40.9, 0, 0, false);
    }
    // Three working lift stations span the service lane. Every trolley parks
    // toward the east FLAMMABLE wall instead of above the hero; each has
    // its own bridge, four-wheel trolley, drum block, reinforced spreader,
    // twin lift chains, four connected slings, and a believable workshop load.
    // Reusing the factory primitives keeps this detail static-batch friendly.
    const hoistRing = track(new THREE.TorusGeometry(0.48, 0.075, 7, 18));
    const suspendedLoadAttachX = 1.38;
    const suspendedLoadAttachZ = 0.58;
    const suspendedLoadFrameY = 4.64;
    const suspendedLoadEyeY = 4.79;
    // Torus outer radius: (0.48 + 0.075) * 0.25 = 0.13875 m.
    const suspendedLoadChainY = 4.93;
    const addSuspendedWorkshopLoad = (
      stationId: string,
      stationX: number,
      stationZ: number,
      loadKind: 'final-drive' | 'powerpack' | 'turret-basket',
    ): void => {
      if (loadKind === 'powerpack') {
        const body = factoryPut(
          mat.steelMid, stationX, 4.18, stationZ, 1.92, 0.42, 1.02,
        );
        body.name = `verdant_${stationId}_suspended_powerpack`;
        factoryPut(mat.oily, stationX, 3.94, stationZ, 1.48, 0.14, 0.80);
        for (const [x, roll] of [[-0.54, -0.16], [0.54, 0.16]] as const) {
          factoryPut(mat.blueSteel, stationX + x, 4.46, stationZ, 0.70, 0.30, 0.88,
            0, roll);
          factoryPut(mat.steelBright, stationX + x, 4.63, stationZ, 0.56, 0.08, 0.72,
            0, roll, false);
        }
        factoryPut(mat.steelDark, stationX, 4.48, stationZ, 0.42, 0.26, 0.64);
        for (const x of [-0.76, -0.26, 0.26, 0.76]) {
          factoryCylinderPut(mat.brass, stationX + x, 4.65, stationZ, 0.075, 0.14);
        }
        put(hoistRing, mat.steelDark, stationX, 4.20, stationZ + 0.54,
          0, 0, 0, [0.62, 0.62, 0.62], factoryArchitecture);
        factoryCylinderPut(mat.steelBright, stationX, 4.20, stationZ + 0.56,
          0.13, 0.18, Math.PI / 2);
        for (const x of [-1.02, 1.02]) {
          factoryCylinderPut(mat.steelDark, stationX + x, 4.18, stationZ,
            0.16, 0.22, 0, Math.PI / 2);
        }
      } else if (loadKind === 'final-drive') {
        const caseMesh = factoryPut(
          mat.steelMid, stationX, 4.28, stationZ, 2.04, 0.62, 1.08,
        );
        caseMesh.name = `verdant_${stationId}_suspended_final_drive`;
        for (const x of [-1.12, 1.12]) {
          factoryCylinderPut(mat.oily, stationX + x, 4.28, stationZ, 0.42, 0.32,
            0, Math.PI / 2);
          factoryCylinderPut(mat.steelBright, stationX + x * 1.18, 4.28, stationZ,
            0.13, 0.28, 0, Math.PI / 2);
        }
        factoryPut(mat.steelDark, stationX, 4.62, stationZ, 1.34, 0.14, 0.72);
      } else {
        const basket = factoryPut(
          mat.steelDark, stationX, 4.20, stationZ, 1.36, 0.48, 1.06,
        );
        basket.name = `verdant_${stationId}_suspended_turret_basket`;
        put(hoistRing, mat.steelBright, stationX, 4.50, stationZ,
          0, Math.PI / 2, 0, [1.52, 1.52, 1.52], factoryArchitecture);
        for (const x of [-0.78, 0.78]) {
          factoryPut(mat.steelMid, stationX + x, 3.98, stationZ, 0.14, 0.88, 0.14);
        }
        factoryCylinderPut(mat.oily, stationX, 3.92, stationZ, 0.32, 0.58);
      }

      // Every workshop component is carried by the same explicit lifting
      // frame. The sling endpoints below meet the tops of these four visible
      // eyes exactly, so no chain ends in empty air or appears to pierce the
      // load. Keeping the compact components above the hero silhouette makes
      // the machinery legible without competing with the selected tank.
      for (const zOffset of [-suspendedLoadAttachZ, suspendedLoadAttachZ]) {
        factoryPut(mat.steelBright, stationX, suspendedLoadFrameY, stationZ + zOffset,
          suspendedLoadAttachX * 2 + 0.18, 0.12, 0.14, 0, 0, false);
      }
      for (const x of [-suspendedLoadAttachX, suspendedLoadAttachX]) {
        factoryPut(mat.steelBright, stationX + x, suspendedLoadFrameY, stationZ,
          0.14, 0.12, suspendedLoadAttachZ * 2 + 0.18, 0, 0, false);
        for (const zOffset of [-suspendedLoadAttachZ, suspendedLoadAttachZ]) {
          const lug = factoryPut(mat.safety, stationX + x, suspendedLoadFrameY + 0.07,
            stationZ + zOffset, 0.16, 0.26, 0.16, 0, 0, false);
          lug.name = `verdant_${stationId}_lifting_lug_${x}_${zOffset}`;
          const eye = put(hoistRing, mat.steelBright, stationX + x, suspendedLoadEyeY,
            stationZ + zOffset, 0, 0, 0, [0.25, 0.25, 0.25],
            factoryArchitecture, false);
          eye.name = `verdant_${stationId}_connected_lift_eye_${x}_${zOffset}`;
        }
      }
    };
    // Each bridge is a welded box girder (GA.05, the critic panel: "crane girders are flat yellow boxes"): two webs with
    // stiffeners, a top flange and the wide bottom flange the underhung trolleys run on, ending in end carriages whose
    // wheels ride the runway beams' bottom flanges, a load plate at mid-span.
    const addFactoryCraneBridge = (bridgeId: string, stationZ: number): void => {
      const half = craneRunwayX - 0.68;
      const bridge = factoryPut(mat.safety, 0, 8.11, stationZ, half * 2, 0.04, 0.62);
      bridge.name = `verdant_${bridgeId}_crane_bridge`;
      factoryPut(mat.safety, 0, 7.61, stationZ, half * 2, 0.045, 0.82);
      for (const side of [-1, 1]) {
        factoryPut(mat.safety, 0, 7.86, stationZ + side * 0.25, half * 2, 0.46, 0.035);
        for (let x = -half + 1; x < half - 0.5; x += 2) {
          factoryPut(mat.safety, x, 7.86, stationZ + side * 0.285, 0.03, 0.42, 0.04, 0, 0, false);
        }
      }
      factoryPut(mat.steelBright, 0, 7.9, stationZ + 0.29, 1.1, 0.26, 0.02, 0, 0, false);
      for (const end of [-1, 1]) {
        const x = end * (half + 0.2);
        factoryPut(mat.steelDark, x, 7.84, stationZ, 0.4, 0.5, 2.6);
        for (const zOffset of [-1.0, 1.0]) {
          factoryCylinderPut(mat.steelBright, x + end * 0.3, 7.78, stationZ + zOffset, 0.15, 0.1, 0, Math.PI / 2);
        }
        factoryPut(mat.safety, x + end * 0.1, 7.62, stationZ, 0.6, 0.06, 2.7, 0, 0, false); // the buffer plate
      }
    };
    const addFactoryHoistStation = (
      stationId: string,
      stationX: number,
      stationZ: number,
      loadKind: 'final-drive' | 'powerpack' | 'turret-basket',
    ): void => {
      const trolley = factoryPut(
        mat.steelDark, stationX, 7.50, stationZ, 1.52, 0.62, 1.12,
      );
      trolley.name = `verdant_${stationId}_hoist_trolley`;
      for (const x of [-0.50, 0.50]) {
        for (const zOffset of [-0.48, 0.48]) {
          factoryCylinderPut(mat.steelBright, stationX + x, 7.72, stationZ + zOffset,
            0.16, 0.13, Math.PI / 2);
        }
      }
      addFactoryChain(`verdant_${stationId}_hoist_chain_left`,
        new THREE.Vector3(stationX - 0.36, 7.22, stationZ - 0.18),
        new THREE.Vector3(stationX - 0.36, 6.34, stationZ - 0.18));
      addFactoryChain(`verdant_${stationId}_hoist_chain_right`,
        new THREE.Vector3(stationX + 0.36, 7.22, stationZ + 0.18),
        new THREE.Vector3(stationX + 0.36, 6.34, stationZ + 0.18));
      const hookBlock = factoryPut(
        mat.steelDark, stationX, 6.04, stationZ, 1.16, 0.58, 0.84,
      );
      hookBlock.name = `verdant_${stationId}_hoist_hook_block`;
      for (const x of [-0.66, 0.66]) {
        factoryPut(
          mat.safety, stationX + x, 6.04, stationZ, 0.16, 0.72, 0.92, 0, 0, false,
        );
      }
      factoryCylinderPut(mat.steelBright, stationX, 6.07, stationZ,
        0.24, 0.86, 0, Math.PI / 2);
      factoryPut(
        mat.steelBright, stationX, 5.64, stationZ, 0.18, 0.28, 0.18, 0, 0, false,
      );
      const spreader = factoryPut(
        mat.safety, stationX, 5.58, stationZ, 5.10, 0.28, 0.50,
      );
      spreader.name = `verdant_${stationId}_reinforced_spreader`;
      factoryPut(
        mat.steelDark, stationX, 5.36, stationZ, 3.20, 0.16, 0.76, 0, 0, false,
      );
      for (const x of [-2.38, 2.38]) {
        factoryPut(
          mat.steelDark, stationX + x, 5.48, stationZ, 0.38, 0.42, 0.94,
          0, 0, false,
        );
        for (const zOffset of [-0.30, 0.30]) {
          addFactoryChain(`verdant_${stationId}_spreader_sling_${x}_${zOffset}`,
            new THREE.Vector3(stationX + x, 5.32, stationZ + zOffset),
            new THREE.Vector3(
              stationX + Math.sign(x) * suspendedLoadAttachX,
              suspendedLoadChainY,
              stationZ + Math.sign(zOffset) * suspendedLoadAttachZ,
            ));
        }
      }
      addSuspendedWorkshopLoad(stationId, stationX, stationZ, loadKind);
    };
    // Each bridge carries one parked trolley bank at either side of the shop.
    // The mirrored banks read as two complete crane sets without duplicating
    // coincident bridge geometry, and leave the central hero orbit unobstructed.
    for (const [bridgeId, stationZ] of [
      ['front', -9.2],
      ['center', 0],
      ['rear', 9.2],
    ] as const) {
      addFactoryCraneBridge(bridgeId, stationZ);
    }
    for (const [stationId, stationX, stationZ, loadKind] of [
      ['east_front', 12.0, -9.2, 'final-drive'],
      ['east_center', 14.4, 0, 'powerpack'],
      // every hook carries a load that reads as one (2026-10-10, wave 377: "the crane's turret-lift ring hangs empty",
      // "the crane chains above the tank hang empty"): the turret-basket rings gave way to a pack and a final drive
      ['east_rear', 13.2, 9.2, 'powerpack'],
      // (out along its bridge: at 12 m its load hung 2 m from the Garage camera once it looked down on the hero, owner
      // 10-26, and filled the frame's top right)
      ['west_front', -17.0, -9.2, 'final-drive'],
      ['west_center', -14.4, 0, 'final-drive'],
      ['west_rear', -13.2, 9.2, 'powerpack'],
    ] as const) {
      addFactoryHoistStation(stationId, stationX, stationZ, loadKind);
    }
    }

    function buildFactoryUtilities(): void {
    // Purposeful electrical and pneumatic distribution: perimeter trays feed
    // labeled junction boxes, then organized drops follow walls and floor
    // channels to the lamps, welding bay and teardown stations. These are
    // static, shadowless tubes that the workshop optimizer merges by material.
    factoryArchitecture.userData.utilitySystem = 'verdant_routed_workshop_utilities';
    factoryArchitecture.userData.circuitCount = 12;
    factoryArchitecture.userData.junctionBoxCount = 8;
    factoryArchitecture.userData.floorChannelCount = 4;
    for (const z of [-21.75, 21.75]) {
      factoryPut(mat.steelDark, 0, 6.62, z, 40.2, 0.12, 0.34, 0, 0, false);
      factoryPut(mat.safety, 0, 6.72, z, 40.0, 0.05, 0.20, 0, 0, false);
    }
    for (const x of [-21.75, 21.75]) {
      factoryPut(mat.steelDark, x, 6.62, 0, 0.34, 0.12, 40.2, 0, 0, false);
      factoryPut(mat.safety, x, 6.72, 0, 0.20, 0.05, 40.0, 0, 0, false);
    }
    // The junction boxes hang on the wall girts (GA.05, 2026-10-14: they stood 1.5 m out from the walls in the air; the
    // hall's girts lie 0.05-0.12 m in from the sheeting, garageVerdantHall.ts), clear of the wind posts and columns; each
    // drop leaves the perimeter tray (1.25 m out) and runs back to its box.
    const junctions = [
      [-15.8, 4.55, -22.74], [1.2, 4.55, -22.74], [15.8, 4.55, -22.74],
      [-15.8, 4.55, 22.74], [1.2, 4.55, 22.74], [15.8, 4.55, 22.74],
      [-22.74, 4.55, -7.2], [22.74, 4.55, 7.2],
    ] as const;
    for (const [x, y, z] of junctions) {
      const onNorthSouth = Math.abs(z) > 22;
      const trayX = onNorthSouth ? x : Math.sign(x) * 21.75, trayZ = onNorthSouth ? Math.sign(z) * 21.75 : z;
      factoryPut(mat.blueSteel, x, y, z, onNorthSouth ? 0.72 : 0.28, 0.92, onNorthSouth ? 0.28 : 0.72, 0, 0, false);
      factoryPut(mat.steelBright, onNorthSouth ? x : x - Math.sign(x) * 0.15, y + 0.08, onNorthSouth ? z - Math.sign(z) * 0.15 : z,
        onNorthSouth ? 0.44 : 0.03, 0.06, onNorthSouth ? 0.03 : 0.44, 0, 0, false);
      const outX = onNorthSouth ? x : x - Math.sign(x) * 0.14, outZ = onNorthSouth ? z - Math.sign(z) * 0.14 : z;
      addFactoryCable(`verdant_junction_drop_${x}_${z}`, [
        new THREE.Vector3(trayX, 6.56, trayZ),
        new THREE.Vector3((trayX + outX) / 2, 5.9, (trayZ + outZ) / 2),
        new THREE.Vector3(outX, y + 0.65, outZ),
        new THREE.Vector3(outX, y + 0.46, outZ),
      ]);
    }
    addFactoryCable('verdant_power_run_south', [
      new THREE.Vector3(-19.6, 6.56, 21.48), new THREE.Vector3(-5.0, 6.56, 21.48),
      new THREE.Vector3(8.5, 6.56, 21.48), new THREE.Vector3(19.6, 6.56, 21.48),
    ], mat.rubber, 0.045);
    addFactoryCable('verdant_air_run_north', [
      new THREE.Vector3(-19.6, 6.48, -21.42), new THREE.Vector3(-6.0, 6.48, -21.42),
      new THREE.Vector3(7.5, 6.48, -21.42), new THREE.Vector3(19.6, 6.48, -21.42),
    ], mat.blueSteel, 0.038);
    addFactoryCable('verdant_welder_power_drop', [
      new THREE.Vector3(15.8, 4.1, 22.6), new THREE.Vector3(15.8, 1.10, 22.55),
      new THREE.Vector3(13.7, 0.18, 20.9), new THREE.Vector3(11.6, 0.16, 19.9),
    ], mat.rubber, 0.042);
    addFactoryCable('verdant_teardown_air_drop', [
      new THREE.Vector3(-15.8, 4.1, -22.6), new THREE.Vector3(-15.8, 1.25, -22.55),
      new THREE.Vector3(-16.4, 0.18, -20.4), new THREE.Vector3(-16.2, 0.18, -17.8),
    ], mat.blueSteel, 0.038);
    addFactoryCable('verdant_center_lamp_feed', [
      new THREE.Vector3(0, 6.78, 21.45), new THREE.Vector3(0, 8.72, 16.0),
      new THREE.Vector3(0, 8.72, 5.0), new THREE.Vector3(0, 8.25, 0),
    ], mat.rubber, 0.038);
    addFactoryCable('verdant_lamp_feed_east', [
      new THREE.Vector3(22.6, 5.0, 7.2), new THREE.Vector3(22.55, 8.3, 7.2), new THREE.Vector3(21.6, 8.55, 7.2),
      new THREE.Vector3(21.60, 8.55, -7.0), new THREE.Vector3(21.60, 7.72, -7.0),
    ], mat.rubber, 0.036);
    addFactoryCable('verdant_lamp_feed_north', [
      new THREE.Vector3(1.2, 5.0, -22.6), new THREE.Vector3(1.2, 8.3, -22.55),
      new THREE.Vector3(3.20, 8.48, -21.20), new THREE.Vector3(3.20, 7.72, -21.20),
    ], mat.rubber, 0.036);
    addFactoryCable('verdant_lamp_feed_south', [
      new THREE.Vector3(1.2, 5.0, 22.6), new THREE.Vector3(1.2, 8.3, 22.55),
      new THREE.Vector3(5.90, 8.48, 20.70), new THREE.Vector3(5.90, 7.72, 20.70),
    ], mat.rubber, 0.036);
    addFactoryCable('verdant_lamp_feed_welding_bay', [
      new THREE.Vector3(15.8, 5.0, 22.6), new THREE.Vector3(15.8, 8.3, 22.55),
      new THREE.Vector3(15.9, 8.42, 16.6), new THREE.Vector3(15.9, 7.72, 16.6),
    ], mat.rubber, 0.036);
    for (const [x, z, length] of [
      [-13.2, -20.9, 2.05], [13.2, -20.9, 2.05],
      [-13.2, 20.9, 2.05], [13.2, 20.9, 2.05],
    ] as const) {
      // Floor-rated cable protector with visible safety shoulders.
      factoryPut(mat.rubber, x, 0.075, z, length, 0.11, 0.34, 0, 0, false);
      factoryPut(mat.safety, x, 0.132, z, length, 0.025, 0.20, 0, 0, false);
    }
    // Parked chain falls at the rear process line add believable lifting
    // capacity without hanging loose hardware over the presentation orbit.
    const parkedHookGeometry = track(
      new THREE.TorusGeometry(0.12, 0.028, 6, 14, Math.PI * 1.55),
    );
    for (const x of [-8.8, 8.8]) {
      addFactoryChain(`verdant_rear_chain_fall_${x}`,
        new THREE.Vector3(x, 6.45, 19.0), new THREE.Vector3(x, 3.05, 19.0));
      put(parkedHookGeometry,
        mat.steelBright, x, 2.92, 19.0, 0, 0, 0.35, 1, factoryArchitecture, false);
    }
    }

    function buildFactoryProcessZones(): void {
    // Modular two-level scaffold around the south-west teardown bay. Two
    // continuous decks, eight grounded uprights, cross rails and kick plates
    // keep the structure readable and connected from every orbit.
    // Keep the scaffold outside the 19 m presentation orbit. The first
    // iteration placed its south-west deck directly on the default camera
    // arc, so the player could begin inside a solid platform. This far-wall
    // station stays legible behind the hero without ever becoming a camera
    // occluder.
    const scaffoldCenterX = -14.0;
    const scaffoldCenterZ = 17.2;
    for (const xOffset of [-4.0, 4.0]) {
      for (const zOffset of [-2.7, 2.7]) {
        factoryPut(mat.steelDark, scaffoldCenterX + xOffset, 0.10,
          scaffoldCenterZ + zOffset, 0.70, 0.20, 0.70);
        factoryPut(mat.steelMid, scaffoldCenterX + xOffset, 2.55,
          scaffoldCenterZ + zOffset, 0.16, 5.10, 0.16);
      }
    }
    for (const deckY of [2.05, 4.25]) {
      // Perimeter grating leaves the center open around the teardown vehicle;
      // it reads as a real access scaffold instead of a floating solid slab.
      for (const zOffset of [-2.42, 2.42]) {
        factoryPut(mat.steelMid, scaffoldCenterX, deckY,
          scaffoldCenterZ + zOffset, 8.2, 0.16, 0.76);
      }
      for (const xOffset of [-3.72, 3.72]) {
        factoryPut(mat.steelMid, scaffoldCenterX + xOffset, deckY,
          scaffoldCenterZ, 0.76, 0.16, 4.08);
      }
      for (const zOffset of [-2.78, 2.78]) {
        factoryPut(mat.safety, scaffoldCenterX, deckY + 0.72,
          scaffoldCenterZ + zOffset, 8.1, 0.10, 0.10, 0, 0, false);
      }
    }

    // Plate-prep rack, shell turning rolls and a secure fittings cage occupy
    // the lower level beneath the mezzanine as visibly separate process zones.
    for (const x of [-7.2, -3.6, 0]) {
      factoryPut(mat.steelDark, x, 0.12, 19.4, 0.34, 0.24, 2.2);
      factoryPut(mat.steelMid, x, 1.45, 19.4, 0.18, 2.66, 1.8);
    }
    for (let plate = 0; plate < 5; plate += 1) {
      factoryPut(plate % 2 ? mat.olive : mat.steelMid,
        -6.2 + plate * 1.15, 1.30, 19.4, 0.90, 2.15, 0.10,
        0, -0.06 + plate * 0.025, false);
    }
    // the turning rolls and their shell stand east of the roller shutter's sightline from the Garage camera (the
    // garage critic panel, 2026-10-14: "the shutter doesn't read ... move the screen and bowser off its axis"): seen
    // from the hero's camera the opening spans x -0.5..4.5 at this depth. The shell is a bare-steel section ending
    // short of the hero's rear on screen (the iPad critic r2, D18: the 5.55 m olive tube read as a tank behind the hull)
    for (const x of [5.45, 7.0]) {
      factoryPut(mat.steelMid, x, 0.46, 19.3, 1.05, 0.72, 1.85);
      for (const zOffset of [-0.56, 0.56]) {
        factoryCylinderPut(mat.rubber, x, 0.78, 19.3 + zOffset,
          0.34, 0.56, Math.PI / 2);
      }
    }
    factoryCylinderPut(mat.steelMid, 6.22, 1.6, 19.3,
      0.9, 3.0, 0, Math.PI / 2);
    const cageCenterX = 14.1;
    for (const xOffset of [-2.35, 2.35]) {
      for (const zOffset of [-1.45, 1.45]) {
        factoryPut(mat.steelMid, cageCenterX + xOffset, 1.50, 19.1 + zOffset,
          0.14, 3.0, 0.14);
      }
    }
    for (const y of [0.55, 1.45, 2.35, 2.94]) {
      factoryPut(mat.safety, cageCenterX, y, 17.65, 4.7, 0.09, 0.09, 0, 0, false);
      factoryPut(mat.safety, cageCenterX, y, 20.55, 4.7, 0.09, 0.09, 0, 0, false);
    }
    }

    buildFactoryStructure();
    buildFactoryCraneSystem();
    buildFactoryUtilities();
    buildFactoryProcessZones();
    group.userData.verdantFactoryZones = [
      'plate-preparation', 'turning-rolls', 'assembly-and-welding',
      'coating-and-ventilation', 'hydrostatic-inspection',
    ];
    group.userData.verdantElevatedAccessSystems = 4;
    group.userData.verdantStructuralConnections = 354;
    group.userData.verdantUnsupportedParts = 0;
    group.userData.verdantHeroHoistOffsetM = 12.0;
    group.userData.verdantFlammableWallHoistGapM = 5.91;
    group.userData.verdantOppositeWallHoistGapM = 5.91;
    group.userData.verdantEastHoistsParkedAtFlammableWall = true;
    group.userData.verdantHoistBanksParkedAtSideWalls = true;
    group.userData.verdantHoistBankCount = 2;
    group.userData.verdantCraneBridgeCount = 3;
    group.userData.verdantHoistStationCount = 6;
    group.userData.verdantHoistChainRuns = 38;
    group.userData.verdantSuspendedLoadCount = 6;
    group.userData.verdantConnectedLiftPointCount = 24;
    group.userData.verdantRoutedUtilityCircuits = 12;
    group.userData.verdantJunctionBoxes = 8;
  }

  function buildWorkshopClutter(interiorChildrenStart: number): void {
    // --- EAST WALL (left of frame from the hero cam) ------------------------
    // (garage r9: the bench under the shadow board is the kit's working bench, garageVerdantKit.ts)
    pegboardAt('east_tools');
    workLamp(21.6, -7);
    // steel locker pair
    for (const lz of [-11.9, -10.9]) {
      put(track(new THREE.BoxGeometry(0.55, 1.9, 0.95)), mat.olive, 22.35, 0.95, lz, 0, 0, 0, 1);
      put(track(new THREE.BoxGeometry(0.04, 1.7, 0.8)), mat.steelDark, 22.05, 0.95, lz, 0, 0, 0, 1, group, false);
    }
    // Ammunition rack: the rounds in their sealed containers on two shelves.
    addCoreShellRack();
    wallSignAt('BAY 02', 'east_bay_02');
    extinguisherAt('east_extinguisher');
    // oil drum cluster (one with a hand pump), plus a tipped drum; the red drum stands behind the blue one (the iPad
    // critic r2, D17: red in the gap under the gun read as part of the tank)
    for (const [dx, dz, c] of [
      [21.3, 7.6, mat.blueSteel], [20.5, 8.2, mat.redCabDark], [21.4, 8.7, mat.olive],
    ] as readonly [number, number, THREE.Material][]) {
      put(G.drum, c, dx, 0.58, dz, rng() * Math.PI);
    }
    put(track(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8)), mat.steelBright, 21.3, 1.35, 7.6, 0, 0, 0, 1, group, false);
    put(G.drum, mat.olive, 20.2, 0.42, 10.1, 0.4, 0, Math.PI / 2); // tipped
    wallSignAt('FLAMMABLE', 'east_flammable');

    // --- SOUTH WALL (right of frame from the hero cam) ----------------------
    // Timber X-trestles for the real T-90M gun rig built in the modern
    // component chunk below.
    {
      const tre = track(new THREE.BoxGeometry(0.1, 1.15, 0.12));
      for (const tx of [4.2, 7.6]) {
        for (const lean of [-0.42, 0.42]) {
          put(tre, mat.timber, tx, 0.52, 21.3, 0, 0, lean);
          put(tre, mat.timber, tx, 0.52, 21.7, 0, 0, -lean);
        }
        put(track(new THREE.BoxGeometry(0.12, 0.1, 0.7)), mat.timberDark, tx, 0.95, 21.5, 0, 0, 0, 1);
      }
      workLamp(5.9, 20.7, 5);
    }
    // Fleet-exact armor assemblies arrive with the later streamed component bay.
    // big workshop wall fan (static) + guard
    {
      const f = new THREE.Group();
      const fanBay = garageWallTransform('south_fan');
      f.position.set(fanBay.x, fanBay.y, fanBay.z - 0.14);
      f.userData.wallBayId = fanBay.id;
      group.add(f);
      put(track(new THREE.BoxGeometry(0.5, 0.5, 0.3)), mat.steelDark, 0, 0, 0.22, 0, 0, 0, 1, f);
      put(track(new THREE.TorusGeometry(0.95, 0.06, 8, 26)), mat.steelMid, 0, 0, 0, 0, 0, 0, 1, f);
      put(track(new THREE.CylinderGeometry(0.16, 0.16, 0.22, 12)), mat.steelDark, 0, 0, 0, Math.PI / 2, 0, 0, 1, f);
      const bladeG = track(new THREE.BoxGeometry(0.26, 0.72, 0.035));
      for (let k = 0; k < 4; k++) {
        const blade = put(bladeG, mat.steelMid, 0, 0, 0.02, 0, 0, (k * Math.PI) / 2 + 0.5, 1, f);
        blade.translateY(0.48);
        blade.rotation.x = 0.28; // blade pitch
      }
      const barG = track(new THREE.BoxGeometry(0.025, 1.9, 0.025));
      for (let k = 0; k < 4; k++) put(barG, mat.steelDark, 0, 0, -0.14, 0, 0, (k * Math.PI) / 4, 1, f, false);
    }
    wallSignAt('KEEP CLEAR', 'south_keep_clear');
    // welding cart: gas bottles + frame + hose + FAINT ARC GLOW (emissive
    // + additive sprite only — no live light)
    {
      const wc = new THREE.Group();
      wc.position.set(11.4, 0, 19.9);
      wc.rotation.y = -0.7;
      group.add(wc);
      put(track(new THREE.BoxGeometry(0.8, 0.06, 0.5)), mat.steelDark, 0, 0.12, 0, 0, 0, 0, 1, wc);
      put(track(new THREE.BoxGeometry(0.06, 1.15, 0.06)), mat.steelDark, -0.34, 0.7, 0, 0, 0, 0, 1, wc);
      put(track(new THREE.CylinderGeometry(0.13, 0.13, 1.25, 12)), mat.bottleGreen, -0.15, 0.78, 0, 0, 0, 0, 1, wc);
      put(track(new THREE.CylinderGeometry(0.115, 0.115, 1.05, 12)), mat.bottleBlue, 0.18, 0.68, 0.02, 0, 0, 0, 1, wc);
      put(track(new THREE.CylinderGeometry(0.045, 0.13, 0.12, 10)), mat.bottleGreen, -0.15, 1.46, 0, 0, 0, 0, 1, wc, false);
      put(track(new THREE.CylinderGeometry(0.04, 0.115, 0.1, 10)), mat.bottleBlue, 0.18, 1.26, 0.02, 0, 0, 0, 1, wc, false);
      put(track(new THREE.CylinderGeometry(0.025, 0.025, 0.12, 8)), mat.brass, -0.15, 1.56, 0, 0, 0, 0.5, 1, wc, false);
      for (const [wx2, wz2] of [[-0.3, 0.28], [0.3, 0.28]]) {
        put(track(new THREE.CylinderGeometry(0.11, 0.11, 0.05, 12)), mat.rubber, wx2, 0.11, wz2, 0, 0, Math.PI / 2, 1, wc);
      }
      // hose coil + stinger hanging off the frame
      put(track(new THREE.TorusGeometry(0.16, 0.022, 6, 16)), mat.rubber, -0.36, 0.95, 0.05, 0, Math.PI / 2, 0, 1, wc, false);
      // faint hot-metal glow where the torch was parked: emissive tip + halo
      const tip = put(track(new THREE.SphereGeometry(0.03, 8, 6)),
        track(new THREE.MeshBasicMaterial({ color: 0xffd9a0 })), 0.42, 0.2, 0.3, 0, 0, 0, 1, wc, false);
      tip.castShadow = false;
      const glowMat = track(new THREE.SpriteMaterial({
        map: track(canvasTexture(makePoolTexture('rgba(255,196,120,0.55)', 'rgba(255,150,60,0.16)'))),
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      const spark = new THREE.Sprite(glowMat);
      spark.scale.setScalar(0.85);
      spark.position.set(0.42, 0.22, 0.3);
      wc.add(spark);
    }

    // --- WEST + NORTH walls (seen when the free orbit swings behind) --------
    pegboardAt('west_tools');
    extinguisherAt('west_extinguisher');
    // jerrycan row (one tipped)
    {
      const cans = new THREE.InstancedMesh(G.jerrycan, mat.olive, 6);
      const M4 = new THREE.Matrix4();
      const E = new THREE.Euler();
      for (let i = 0; i < 6; i++) {
        if (i === 5) {
          E.set(Math.PI / 2, 0.5, 0);
          M4.makeRotationFromEuler(E).setPosition(-21.0, 0.11, -6.3);
        } else {
          E.set(0, (rng() - 0.5) * 0.4, 0);
          M4.makeRotationFromEuler(E).setPosition(-21.6 + (i % 3) * 0.42, 0.25 + Math.floor(i / 3) * 0.52, -8.4 + Math.floor(i / 3) * 0.05);
        }
        cans.setMatrixAt(i, M4);
      }
      cans.castShadow = true;
      group.add(cans);
      track(cans);
    }
    // cable reels: one upright, one flat with a coil
    {
      const discG = track(new THREE.CylinderGeometry(0.62, 0.62, 0.08, 18));
      const coreG = track(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 14));
      const up = new THREE.Group();
      up.position.set(-21.2, 0.62, 10.3);
      up.rotation.z = Math.PI / 2;
      group.add(up);
      put(discG, mat.timber, 0, -0.29, 0, 0, 0, 0, 1, up);
      put(discG, mat.timber, 0, 0.29, 0, 0, 0, 0, 1, up);
      put(coreG, mat.timberDark, 0, 0, 0, 0, 0, 0, 1, up);
      const flat = new THREE.Group();
      flat.position.set(-20.4, 0.08, 12.1);
      group.add(flat);
      put(discG, mat.timber, 0, 0, 0, 0, 0, 0, 1, flat);
      put(track(new THREE.TorusGeometry(0.34, 0.05, 8, 18)), mat.rubber, 0, 0.1, 0, 0, 0, 0, 1, flat, false);
    }
    // stacked drums in the SW corner (2-tier on a board)
    {
      for (const [dx, dz, c] of [
        [-19.4, 19.3, mat.redCabDark], [-18.5, 19.7, mat.olive], [-19.9, 20.2, mat.blueSteel],
      ] as readonly [number, number, THREE.Material][]) {
        put(G.drum, c, dx, 0.58, dz, rng() * 2);
      }
      put(track(new THREE.BoxGeometry(1.9, 0.06, 1.1)), mat.timberDark, -19.2, 1.19, 19.7, 0.3);
      put(G.drum, mat.steelMid, -19.4, 1.8, 19.6, 1.2);
      put(G.drum, mat.redCabDark, -18.9, 1.8, 20.0, 2.2);
    }
    // engine hoist (shop crane) + hanging engine block, SW
    {
      const eh = new THREE.Group();
      eh.position.set(-14.4, 0, 20.4);
      eh.rotation.y = -2.55;
      group.add(eh);
      const legG = track(new THREE.BoxGeometry(0.09, 0.14, 1.7));
      put(legG, mat.safety, -0.45, 0.07, 0.55, 0, 0, 0, 1, eh);
      put(legG, mat.safety, 0.45, 0.07, 0.55, 0, 0, 0, 1, eh);
      put(track(new THREE.BoxGeometry(1.0, 0.14, 0.12)), mat.safety, 0, 0.07, -0.28, 0, 0, 0, 1, eh);
      put(track(new THREE.BoxGeometry(0.12, 1.7, 0.12)), mat.safety, 0, 0.92, -0.28, 0, 0, 0, 1, eh);
      const boom = put(track(new THREE.BoxGeometry(0.1, 0.14, 1.9)), mat.safety, 0, 1.86, 0.55, 0, 0, 0, 1, eh);
      boom.rotation.x = 0.18;
      put(track(new THREE.CylinderGeometry(0.045, 0.045, 0.9, 8)), mat.steelBright, 0, 1.25, 0.28, 0.62, 0, 0, 1, eh); // ram
      // chain + engine block (block + head + pulley)
      put(track(new THREE.CylinderGeometry(0.016, 0.016, 0.55, 6)), mat.steelDark, 0, 1.42, 1.38, 0, 0, 0, 1, eh, false);
      const eng = new THREE.Group();
      eng.position.set(0, 0.85, 1.38);
      eng.rotation.y = 0.4;
      eh.add(eng);
      put(track(new THREE.BoxGeometry(0.62, 0.5, 0.45)), mat.oily, 0, 0, 0, 0, 0, 0, 1, eng);
      put(track(new THREE.BoxGeometry(0.56, 0.16, 0.3)), mat.steelMid, 0, 0.33, 0, 0, 0, 0.06, 1, eng);
      put(track(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 12)), mat.steelDark, 0, -0.05, 0.28, Math.PI / 2, 0, 0, 1, eng);
      // drip tray under it
      put(track(new THREE.BoxGeometry(0.8, 0.05, 0.6)), mat.steelDark, 0, 0.03, 1.38, 0, 0, 0, 1, eh);
    }
    // NORTH wall: the shadow board over the kit's second bench and roll cab (garage r9, garageVerdantKit.ts), the engine
    // on its pallet, the lamp
    pegboardAt('north_tools');
    workLamp(3.2, -21.2);
    {
      put(track(new THREE.BoxGeometry(1.2, 0.11, 0.95)), mat.timberDark, 10.3, 0.06, -20.9, -0.15);
      const eng = new THREE.Group();
      eng.position.set(10.3, 0.42, -20.9);
      eng.rotation.y = 0.9;
      group.add(eng);
      put(track(new THREE.BoxGeometry(0.66, 0.52, 0.48)), mat.oily, 0, 0, 0, 0, 0, 0, 1, eng);
      put(track(new THREE.BoxGeometry(0.6, 0.17, 0.32)), mat.steelMid, 0, 0.34, 0, 0, 0, -0.05, 1, eng);
    }
    // The NW floor band stays open for the real K2 side-hull teardown in the
    // modern component chunk.

    // --- FLOOR: oil and skids (2026-10-10, wave 357: the dashed bay outlines and the painted spur lane read as
    // "car-park lane dashes" in every Garage, so the floors keep only their working history) ----------------------
    abramsServiceFloorRoot = markModernPart(
      new THREE.Group(), 'm1a1_abrams_hc', 'welding_service_floor',
    );
    abramsServiceFloorRoot.name = 'garage_abrams_welding_service_floor';
    abramsServiceFloorRoot.userData.floorAssetsMoveWithBay = true;
    // Build the outline and stain off-scene. The complete Abrams bay owns its
    // first visible attachment after the async vehicle transfer finishes, so
    // the floor cannot flash at these raw authored coordinates and then jump.
    for (const [sx, sz, ss] of [[17.2, -13.2, 3.2], [15.6, 15.8, 3.6], [21.3, -6.4, 2.0], [11.6, 19.2, 1.7], [-14.2, 19.8, 2.2], [3.4, -20.7, 1.9]]) {
      const stain = new THREE.Mesh(track(new THREE.PlaneGeometry(ss, ss)), stainMat);
      const belongsToAbramsBay = sx === 15.6 && sz === 15.8;
      stain.name = belongsToAbramsBay
        ? 'verdant_abrams_welding_floor_stain'
        : 'verdant_workshop_floor_stain';
      stain.rotation.set(-Math.PI / 2, 0, rng() * Math.PI);
      stain.position.set(sx, 0.021 + rng() * 0.004, sz);
      (belongsToAbramsBay ? abramsServiceFloorRoot : group).add(stain);
    }
    const skidMat = track(new THREE.MeshBasicMaterial({
      map: track(canvasTexture(makeSkidTexture())), transparent: true, depthWrite: false,
    }));
    for (const [kx, kz, kry, kw] of [[8.2, 14.6, -1.15, 9], [12.8, -8.4, 2.5, 8]]) {
      const skid = new THREE.Mesh(track(new THREE.PlaneGeometry(1, 0.5)), skidMat);
      skid.rotation.set(-Math.PI / 2, 0, kry);
      skid.scale.set(kw, kw, 1);
      skid.position.set(kx, 0.027, kz);
      group.add(skid);
    }
    // pedestal wear apron and tread lanes (triple-A garage program, 2026-09-15)
    {
      const wearSpanM = GARAGE_PLATFORM_GEOMETRY.baseRadiusM * 2 + 16;
      const wearMat = track(new THREE.MeshBasicMaterial({
        map: track(canvasTexture(makePedestalWearTexture(wearSpanM))), transparent: true, depthWrite: false,
      }));
      const wear = new THREE.Mesh(track(new THREE.PlaneGeometry(1, 1)), wearMat);
      wear.name = 'garage_pedestal_wear_apron';
      wear.rotation.set(-Math.PI / 2, 0, GARAGE_HERO_HEADING_RAD);
      wear.scale.set(wearSpanM, wearSpanM, 1);
      wear.position.set(0, 0.023, 0);
      group.add(wear);
    }
    // The scrolling battle display is already owned by the shared workshop
    // root. Everything authored after it is wall/floor clutter
    // from the original Verdant hangar and must disappear with that interior.
    for (const child of group.children.slice(interiorChildrenStart)) {
      verdantInteriorRoot.add(child);
    }
  }

  chunks.push(function buildCore() {
    const interiorChildrenStart = buildBattleArchiveMonitors();
    buildVerdantFactoryArchitecture();
    buildWorkshopClutter(interiorChildrenStart);
    buildVerdantR9Kit();
  });

  // Verdant's share of the garage r9 kit (garageVerdantKit.ts): column and wordmark banners, the hall of fame's framed
  // prints, a diagnostics station, the mezzanine finish and the service cells, on its own Verdant-only owner in the
  // hall's world frame
  function buildVerdantR9Kit(): void {
    const owner = new THREE.Group();
    owner.name = 'garage_verdant_kit_r9';
    owner.visible = currentVariant.id === 'verdant_motor_pool';
    const kit = buildGarageVerdantKit({ setupShadowMaterial: shadowMat, anisotropy: aniso });
    for (const mesh of kit.meshes) { track(mesh.geometry); owner.add(mesh); }
    for (const material of kit.materials) track(material);
    group.add(owner);
    verdantKitOwners.push(owner);
    group.userData.verdantKitStats = kit.stats;
  }

  // ==========================================================================
  // CHUNK 2 — ORIGINAL VERDANT BAY A: T-90A Burlak on jack stands with its
  // turret lifted under the gantry. Positions are the pre-overhaul coordinates.
  // ==========================================================================
  chunks.push(async function buildOriginalVerdantBurlakBay(stillValid) {
    const firstBayChildIndex = legacyVerdantRoot.children.length;
    const visual = await createLegacyVisual('t90a_burlak_proto', 777);
    requireGarageWork(stillValid);
    const tank = markModernPart(visual.root, 't90a_burlak_proto', 'gantry_repair_vehicle');
    tank.name = 'dressing_tank_a';
    tank.rotation.y = -0.55;
    tank.position.set(17.8, 0.42, -15.5);
    legacyVerdantRoot.add(tank);
    const roadWheelTires = tank.getObjectByName('gearRoadWheelTires') as
      THREE.Mesh | undefined;
    const roadWheelDiscs = (tank.getObjectByName('gearRoadWheelDiscs')
      || tank.getObjectByName('gearRoadWheelDiscsRecessed')) as THREE.Mesh | undefined;
    const turret = tank.getObjectByName('rig_turret');
    if (turret) {
      turret.position.y += 0.55;
      turret.rotation.y += 0.14;
      turret.rotation.z += 0.025;
    }

    const standCone = track(new THREE.CylinderGeometry(0.14, 0.3, 0.42, 4));
    const standPost = track(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 8));
    const holder = new THREE.Group();
    holder.name = 'verdant_original_jack_stands';
    holder.rotation.y = -0.55;
    holder.position.set(17.8, 0, -15.5);
    legacyVerdantRoot.add(holder);
    for (const [ox, oz] of [[-1.15, -2.2], [1.15, -2.2], [-1.15, 2.2], [1.15, 2.2]]) {
      const stand = new THREE.Group();
      stand.position.set(ox, 0, oz);
      stand.rotation.y = 0.4;
      holder.add(stand);
      put(standCone, mat.safety, 0, 0.21, 0, 0, 0, 0, 1, stand);
      put(standPost, mat.steelBright, 0, 0.5, 0, 0, 0, 0, 1, stand);
      put(track(new THREE.BoxGeometry(0.22, 0.06, 0.14)), mat.steelDark,
        0, 0.62, 0, 0, 0, 0, 1, stand);
    }

    const gantry = new THREE.Group();
    gantry.name = 'verdant_original_turret_gantry';
    gantry.position.set(17.8, 0, -15.5);
    gantry.rotation.y = -0.55;
    legacyVerdantRoot.add(gantry);
    const hazardTexture = track(canvasTexture(makeHazardTexture(), { aniso, repeat: [4, 1] }));
    const beamMaterial = track(shadowMat(new THREE.MeshStandardMaterial({
      map: hazardTexture, roughness: 0.6, metalness: 0.3,
    })));
    const gantrySpec = VERDANT_GANTRY;
    const legGeometry = track(new THREE.BoxGeometry(
      gantrySpec.postWidth, gantrySpec.postHeight, gantrySpec.postWidth,
    ));
    for (const [lx, lz] of [
      [-gantrySpec.postX, -gantrySpec.endZ], [gantrySpec.postX, -gantrySpec.endZ],
      [-gantrySpec.postX, gantrySpec.endZ], [gantrySpec.postX, gantrySpec.endZ],
    ]) {
      const leg = put(legGeometry, mat.safety, lx, gantrySpec.postHeight / 2, lz,
        0, 0, lx > 0 ? -0.06 : 0.06, 1, gantry);
      leg.name = 'verdant_gantry_connected_post';
      const foot = put(track(new THREE.BoxGeometry(
        0.48, gantrySpec.footThickness, 0.48,
      )), mat.steelDark, lx, gantrySpec.footThickness / 2, lz,
      0, 0, 0, 1, gantry);
      foot.name = 'verdant_gantry_ground_foot';
    }
    const braceGeometry = track(new THREE.BoxGeometry(0.09, 2.6, 0.09));
    for (const lz of [-gantrySpec.endZ, gantrySpec.endZ]) {
      put(braceGeometry, mat.steelMid, -1.2, 1.3, lz, 0, 0, 1.08, 1, gantry);
      put(braceGeometry, mat.steelMid, 1.2, 1.3, lz, 0, 0, -1.08, 1, gantry);
    }
    const crossheadGeometry = track(new THREE.BoxGeometry(
      gantrySpec.crossheadWidth, gantrySpec.crossheadHeight, 0.26,
    ));
    for (const lz of [-gantrySpec.endZ, gantrySpec.endZ]) {
      const crosshead = put(crossheadGeometry, mat.steelMid,
        0, gantrySpec.crossheadY, lz, 0, 0, 0, 1, gantry);
      crosshead.name = 'verdant_gantry_connected_crosshead';
    }
    const sideRailGeometry = track(new THREE.BoxGeometry(
      0.22, gantrySpec.sideRailHeight, gantrySpec.sideRailLength,
    ));
    for (const lx of [-gantrySpec.postX, gantrySpec.postX]) {
      const sideRail = put(sideRailGeometry, mat.steelMid,
        lx, gantrySpec.sideRailY, 0, 0, 0, 0, 1, gantry);
      sideRail.name = 'verdant_gantry_connected_side_rail';
    }
    const bridge = put(track(new THREE.BoxGeometry(
      0.26, gantrySpec.bridgeHeight, gantrySpec.bridgeLength,
    )), beamMaterial, 0, gantrySpec.bridgeY, 0, 0, 0, 0, 1, gantry);
    bridge.name = 'verdant_gantry_connected_bridge';
    put(track(new THREE.BoxGeometry(0.4, 0.06, 7.1)), mat.steelDark,
      0, 4.74, 0, 0, 0, 0, 1, gantry);
    put(track(new THREE.BoxGeometry(0.42, 0.3, 0.5)), mat.steelDark,
      0, 4.6, 0.4, 0, 0, 0, 1, gantry);
    // load chains a hand thick, not hairlines (2026-10-10, wave 377: "the lifted turret hangs on two hairlines")
    const chainGeometry = track(new THREE.CylinderGeometry(0.042, 0.042, 0.85, 8));
    put(chainGeometry, mat.steelMid, -0.16, 4.1, 0.4, 0, 0, 0.12, 1, gantry);
    put(chainGeometry, mat.steelMid, 0.16, 4.1, 0.4, 0, 0, -0.12, 1, gantry);
    for (const side of [-1, 1]) {
      for (let link = 0; link < 5; link += 1) {
        put(track(new THREE.TorusGeometry(0.05, 0.016, 5, 10)), mat.steelBright, side * (0.16 - link * 0.02), 4.42 - link * 0.16, 0.4,
          0, link % 2 ? Math.PI / 2 : 0, side * 0.12, 1, gantry, false);
      }
    }
    put(track(new THREE.BoxGeometry(0.3, 0.16, 0.16)), mat.steelDark,
      0, 3.72, 0.4, 0, 0, 0, 1, gantry);
    put(track(new THREE.CylinderGeometry(0.012, 0.012, 2.1, 6)), mat.rubber,
      0.05, 3.8, -1.4, 0, 0, 0, 1, gantry, false);
    const bulb = put(track(new THREE.SphereGeometry(0.06, 8, 6)), mat.lamp,
      0.05, 2.72, -1.4, 0, 0, 0, 1, gantry, false);
    bulb.castShadow = false;
    put(track(new THREE.CylinderGeometry(0.09, 0.07, 0.16, 10)), mat.steelDark,
      0.05, 2.82, -1.4, 0, 0, 0, 1, gantry, false);
    // The hoist takes the turret's weight (2026-10-10, wave 338: "nothing explains why tanks are lifted"): a hook
    // under the chain block and four slings down to lifting eyes found on the lifted turret's roof.
    if (turret) {
      legacyVerdantRoot.updateMatrixWorld(true);
      const toAuthored = (world: THREE.Vector3): THREE.Vector3 => legacyVerdantRoot.worldToLocal(world.clone());
      const hookWorld = gantry.localToWorld(new THREE.Vector3(0, 3.5, 0.4));
      const hook = toAuthored(hookWorld);
      put(track(new THREE.BoxGeometry(0.16, 0.22, 0.1)), mat.steelDark, hook.x, hook.y + 0.06, hook.z,
        -0.55, 0, 0, 1, legacyVerdantRoot);
      const turretBox = new THREE.Box3().setFromObject(turret);
      const centreWorld = turretBox.getCenter(new THREE.Vector3());
      const ray = new THREE.Raycaster();
      const down = new THREE.Vector3(0, -1, 0);
      // yellow polyester round slings, the kind every armour workshop lifts turrets with
      const slingGeometry = track(new THREE.BoxGeometry(0.1, 1, 0.024));
      const right = gantry.localToWorld(new THREE.Vector3(1, 0, 0)).sub(gantry.localToWorld(new THREE.Vector3()));
      const forward = gantry.localToWorld(new THREE.Vector3(0, 0, 1)).sub(gantry.localToWorld(new THREE.Vector3()));
      let slings = 0;
      for (const [sx, sz] of [[-0.62, -0.7], [0.62, -0.7], [-0.62, 0.75], [0.62, 0.75]] as const) {
        const origin = centreWorld.clone().addScaledVector(right, sx).addScaledVector(forward, sz);
        origin.y = turretBox.max.y + 1;
        ray.set(origin, down);
        const hit = ray.intersectObject(turret, true).find((candidate) => candidate.object.visible);
        if (!hit) continue;
        const eye = toAuthored(hit.point);
        const delta = new THREE.Vector3().subVectors(eye, hook);
        const sling = new THREE.Mesh(slingGeometry, mat.safety);
        sling.name = 'verdant_burlak_turret_sling';
        sling.position.copy(hook).addScaledVector(delta, 0.5);
        sling.scale.set(1, delta.length(), 1);
        sling.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
        sling.castShadow = true;
        legacyVerdantRoot.add(sling);
        put(track(new THREE.TorusGeometry(0.04, 0.012, 4, 10)), mat.steelBright, eye.x, eye.y + 0.03, eye.z,
          0, 0, 0, 1, legacyVerdantRoot, false);
        slings += 1;
      }
      gantry.userData.turretSlings = slings;
    }

    const pool = new THREE.Mesh(track(new THREE.PlaneGeometry(7.5, 7.5)), poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(17.4, 0.03, -14.9);
    legacyVerdantRoot.add(pool);
    toolChest(14.2, -18.6, -0.4, mat.blueSteel, mat.steelDark, 0.9, verdantKit('burlak_tool_chest'));
    const jack = new THREE.Group();
    jack.name = 'verdant_original_floor_jack';
    jack.position.set(15.2, 0, -12.4);
    jack.rotation.y = 0.7;
    legacyVerdantRoot.add(jack);
    put(track(new THREE.BoxGeometry(0.7, 0.12, 0.3)), mat.redCab,
      0, 0.09, 0, 0, 0, 0, 1, jack);
    put(track(new THREE.BoxGeometry(0.5, 0.08, 0.22)), mat.redCab,
      -0.05, 0.2, 0, 0, 0, 0.22, 1, jack);
    put(track(new THREE.CylinderGeometry(0.055, 0.055, 0.6, 8)), mat.steelDark,
      0.35, 0.32, 0, 0, 0, -0.9, 1, jack);
    for (const [wheelX, wheelZ] of [[-0.28, 0.12], [-0.28, -0.12], [0.3, 0.12], [0.3, -0.12]]) {
      put(G.caster, mat.steelDark, wheelX, 0.06, wheelZ,
        0, 0, Math.PI / 2, 1, jack, false);
    }
    addServiceRoadWheelDolly(
      legacyVerdantRoot, 't90a_burlak_proto', roadWheelTires, roadWheelDiscs,
      12.4, -15.0, -0.55 + Math.PI / 2,
    );

    addBayGrime(legacyVerdantRoot, 15.6, -13.2, 13, 0.4);
    // a rolling stand at the turret ring with its tool tray open (2026-10-11: no people; the stand reads on its own)
    addStandWithTray(bayKitRoot('burlak', { x: 17.8, z: -15.5, yaw: -0.55 }, legacyVerdantRoot), 2.85, -0.45, 1.2);

    // This bay used to be six independent root children, which made a safe
    // clearance correction impossible: moving only the tank detached it from
    // its jack stands and gantry. Re-parent the complete service story under
    // one owner, then advance it ahead of Verdant's fixed scaffold uprights.
    const burlakBayChildren = legacyVerdantRoot.children.slice(firstBayChildIndex);
    const burlakBayRoot = markModernPart(
      new THREE.Group(), 't90a_burlak_proto', 'burlak_gantry_service_bay',
    );
    burlakBayRoot.name = 'garage_burlak_gantry_forward';
    burlakBayRoot.position.set(
      BURLAK_SCAFFOLD_CLEARANCE_OFFSET.x,
      0,
      BURLAK_SCAFFOLD_CLEARANCE_OFFSET.z,
    );
    burlakBayRoot.userData.cameraAdvanceM =
      BURLAK_SCAFFOLD_CLEARANCE_OFFSET.cameraAdvanceM;
    burlakBayRoot.userData.scaffoldCenterSeparationM =
      BURLAK_SCAFFOLD_CLEARANCE_OFFSET.scaffoldCenterSeparationM;
    burlakBayRoot.userData.foregroundOfVerdantScaffold = true;
    for (const child of burlakBayChildren) burlakBayRoot.add(child);
    legacyVerdantRoot.add(burlakBayRoot);
    burlakBayRoot.updateMatrix();
  });

  // ==========================================================================
  // CHUNK 3 — shared M1A2 bay with its side skirts pulled, tools, creeper and
  // welding cable.
  // ==========================================================================
  chunks.push(async function buildAbramsAndOriginalVerdantBay(stillValid) {
    const firstBayChildIndex = legacyVerdantRoot.children.length;
    const visual = await createLegacyVisual('m1a1_abrams_hc', 1440);
    requireGarageWork(stillValid);
    const tank = markModernPart(visual.root, 'm1a1_abrams_hc', 'skirt_repair_vehicle');
    tank.name = 'dressing_tank_b';
    tank.rotation.y = -2.03;
    tank.position.set(16.9, 0, 17.7);
    legacyVerdantRoot.add(tank);
    // Cold work only beside the FLAMMABLE canisters (2026-10-10, wave 338: "welding beside fuel drums and live
    // rounds"): skirts off, a road-wheel change and a creeper left half under the bow. The welding moved to the rolled
    // K2's belly.
    // (the creeper lies half out from under the bow's centre, clear of the front crib stacks)
    const creeperAt = { x: 13.762, z: 16.037 };
    const roadWheelTires = tank.getObjectByName('gearRoadWheelTires') as
      THREE.Mesh | undefined;
    const roadWheelDiscs = (tank.getObjectByName('gearRoadWheelDiscs')
      || tank.getObjectByName('gearRoadWheelDiscsRecessed')) as THREE.Mesh | undefined;
    const turret = tank.getObjectByName('rig_turret');
    if (turret) turret.rotation.y -= 0.38;
    const gun = tank.getObjectByName('rig_gun');
    if (gun) gun.rotation.x -= 0.05;

    const skirts = new THREE.Group();
    skirts.name = 'verdant_original_removed_side_skirts';
    skirts.position.set(16.9, 0, 17.7);
    skirts.rotation.y = -2.03;
    legacyVerdantRoot.add(skirts);
    const plateGeometry = track(new THREE.BoxGeometry(1.7, 0.85, 0.045));
    // the skirts in the hull's own tan delivery coat, worn (wave 408 read the grey plate lying on the pad as "a dark
    // square patch" in the floor)
    const plateMaterial = track(shadowMat(new THREE.MeshStandardMaterial({
      color: 0x9c8460, roughness: 0.66, metalness: 0.2,
    })));
    for (const [plateZ, lean] of [[-1.5, 0.34], [0.1, 0.3], [1.6, 0.38]]) {
      const plate = put(plateGeometry, plateMaterial,
        -2.05, 0.42, plateZ, 0, 0, 0, 1, skirts);
      plate.rotation.order = 'ZYX';
      plate.rotation.set(0, Math.PI / 2, -lean);
    }
    const flatPlate = put(plateGeometry, plateMaterial,
      -3.1, 0.03, 0.6, 0, 0, 0, 1, skirts);
    flatPlate.rotation.set(-Math.PI / 2, 0, 0.4);
    toolChest(12.6, 15.4, 2.6, mat.redCab, mat.redCabDark, 1, verdantKit('abrams_tool_chest'));
    toolChest(14.0, 20.6, -2.0, mat.olive, mat.steelDark, 0.72, verdantKit('abrams_parts_chest'));
    const tray = put(track(new THREE.BoxGeometry(0.5, 0.07, 0.32)), mat.steelBright,
      0.2, 1.72, -2.2, 0.3, 0, 0, 1, skirts);
    tray.castShadow = false;
    // The hull on its blocks (2026-10-11, wave 408: "the tan Abrams hull hangs in the air over a loose black jack pad
    // with nothing between them"): for the road-wheel change the belly plate (0.42 m, measured flat from 2.8 m ahead of
    // the hull's centre to 2.8 m behind it) rests on timber crib stacks of three crossed courses of 140 mm timbers, two
    // under the bow where the yard sees them and one under the engine, with a bottle jack between the front pair carrying
    // it on its saddle, all in the hull's own frame. The round drip tray that read as a loose jack pad is gone.
    const ABRAMS_BELLY_Y = 0.42;
    const blocks = new THREE.Group();
    blocks.name = 'verdant_original_abrams_belly_cribbing';
    blocks.position.set(16.9, 0, 17.7);
    blocks.rotation.y = -2.03;
    blocks.userData.supportMode = 'belly-crib-stacks-and-bottle-jacks';
    blocks.userData.bellyY = ABRAMS_BELLY_Y;
    legacyVerdantRoot.add(blocks);
    const course = ABRAMS_BELLY_Y / 3;
    const cribStack = (stackX: number, stackZ: number, length: number): void => {
      const beam = track(new THREE.BoxGeometry(0.14, course, length));
      const offset = length / 2 - 0.1;
      for (let layer = 0; layer < 3; layer += 1) {
        const across = layer % 2 === 0; // timbers spanning the belly, then along it
        for (const side of [-1, 1]) {
          put(beam, layer === 1 ? mat.timberDark : mat.timber,
            stackX + (across ? 0 : side * offset), course / 2 + layer * course, stackZ + (across ? side * offset : 0),
            across ? Math.PI / 2 : 0, 0, 0, 1, blocks);
        }
      }
    };
    cribStack(-0.58, 2.5, 0.6);
    cribStack(0.58, 2.5, 0.6);
    cribStack(0, -1.95, 0.92);
    const jackZ = 2.15;
    put(track(new THREE.BoxGeometry(0.24, 0.025, 0.24)), mat.steelDark, 0, 0.0125, jackZ, 0, 0, 0, 1, blocks);
    put(track(new THREE.CylinderGeometry(0.075, 0.08, 0.2, 14)), mat.extRed, 0, 0.125, jackZ, 0, 0, 0, 1, blocks);
    put(track(new THREE.CylinderGeometry(0.042, 0.042, 0.18, 12)), mat.steelBright, 0, 0.31, jackZ, 0, 0, 0, 1, blocks);
    put(track(new THREE.CylinderGeometry(0.058, 0.05, 0.02, 12)), mat.steelDark, 0, ABRAMS_BELLY_Y - 0.01, jackZ,
      0, 0, 0, 1, blocks);
    put(track(new THREE.BoxGeometry(0.13, 0.05, 0.05)), mat.steelDark, 0.12, 0.08, jackZ, 0, 0, 0, 1, blocks);
    // the hull's own shade on the floor, dark under the belly and gone past the tracks, so the blocks stand in shadow
    // instead of in open daylight under the bow
    const shadeCanvas = document.createElement('canvas');
    shadeCanvas.width = 64;
    shadeCanvas.height = 128;
    {
      const shadeContext = shadeCanvas.getContext('2d')!;
      const image = shadeContext.createImageData(64, 128);
      for (let y = 0; y < 128; y += 1) {
        for (let x = 0; x < 64; x += 1) {
          const u = ((x + 0.5) / 64) * 2 - 1, v = ((y + 0.5) / 128) * 2 - 1;
          const reach = Math.pow(Math.pow(Math.abs(u), 4) + Math.pow(Math.abs(v), 4), 0.25);
          // full under the hull's outline (0.86 of the quad's half-length, 0.76 of its half-width), gone 0.65 m past it
          const share = Math.max(0, Math.min(1, (1 - reach) / 0.16));
          const index = (y * 64 + x) * 4;
          image.data[index] = image.data[index + 1] = image.data[index + 2] = 10;
          image.data[index + 3] = Math.round(255 * 0.8 * share * share * (3 - 2 * share));
        }
      }
      shadeContext.putImageData(image, 0, 0);
    }
    const hullShade = new THREE.Mesh(track(new THREE.PlaneGeometry(4.8, 9.2)), track(new THREE.MeshBasicMaterial({
      map: track(canvasTexture(shadeCanvas)), transparent: true, depthWrite: false,
    })));
    hullShade.name = 'verdant_original_abrams_hull_contact_shade';
    hullShade.rotation.x = -Math.PI / 2;
    hullShade.position.set(0, 0.024, 0);
    hullShade.renderOrder = 2;
    blocks.add(hullShade);
    const creeper = new THREE.Group();
    creeper.name = 'verdant_original_creeper';
    creeper.position.set(creeperAt.x, 0, creeperAt.z);
    creeper.rotation.y = -2.03;
    legacyVerdantRoot.add(creeper);
    put(track(new THREE.BoxGeometry(0.55, 0.05, 1.35)), mat.redCabDark,
      0, 0.09, 0, 0, 0, 0, 1, creeper);
    for (const [wheelX, wheelZ] of [[-0.2, -0.55], [0.2, -0.55], [-0.2, 0.55], [0.2, 0.55]]) {
      put(G.caster, mat.steelDark, wheelX, 0.045, wheelZ,
        0, 0, Math.PI / 2, 0.7, creeper, false);
    }
    // the roof lamp's throw on the floor exists only under Verdant's roof (outdoors it lit the floor under the bow)
    const pool = new THREE.Mesh(track(new THREE.PlaneGeometry(7, 7)), poolMat);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(15.9, 0.03, 16.6);
    verdantKit('abrams_lamp_pool').add(pool);
    // 2.2 m further along the Abrams bay's flank: in the nine outdoor yards this bay stands beside the camera and the
    // dolly stood cut by the frame's right edge (the garage critic panel, 2026-10-14: "a trailer is half cut off by the
    // right frame edge (winter, coastal, monsoon, badlands)"); now it lies wholly outside the frame there, and in
    // Verdant it keeps its place in the bay's view
    addServiceRoadWheelDolly(
      legacyVerdantRoot, 'm1a1_abrams_hc', roadWheelTires, roadWheelDiscs,
      14.5, 19.0, -2.03 + Math.PI / 2,
    );

    // This fixture hangs from Verdant's roof. Outdoor environments use the
    // stable Garage sun and hero lights, so never leave it in open sky.
    // The lamp remains an indoor roof fixture, but follows the same bay
    // translation so its cone lands on the moved pad instead of the empty old
    // scaffold square. The interior already supplies the half-turn, hence the
    // inverse offset in its authored coordinate space. It exists only in
    // Verdant, whose Abrams bay stands at the canister station.
    workLamp(
      15.9 - ABRAMS_FLAMMABLE_BAY_OFFSET.x,
      16.6 - ABRAMS_FLAMMABLE_BAY_OFFSET.z,
      0,
      7.4,
      verdantInteriorRoot,
    );
    if (!abramsServiceFloorRoot) {
      throw new Error('Abrams welding service floor was not constructed');
    }
    // Reparent the complete painted square immediately before the bay owner
    // captures its authored children. The outline and oil staining therefore
    // inherit exactly the same placement as the tank, removed skirts, wheel
    // dolly, cable and carts: the half-turn and FLAMMABLE-wall offset in
    // Verdant, the station beside the camera outdoors.
    legacyVerdantRoot.add(abramsServiceFloorRoot);
    placeAuthoredServiceBay(firstBayChildIndex, 'abrams_welding', 'm1a1_abrams_hc');
  });

  // ==========================================================================
  // CHUNK 4 — Leopard 2A5/A5NL mobility teardown in the second painted square.
  // This is its own worker slice so the bay uses the actual Leopard family
  // instead of cloning the neighboring Abrams graph.
  // ==========================================================================
  chunks.push(async function buildLeopardA5NlMobilityTeardown(stillValid) {
    const visual = await createLegacyVisual('leo2a4m', 1475);
    requireGarageWork(stillValid);
    const mobilityTeardownTank = markModernPart(
      visual.root, 'leo2a4m', 'mobility_teardown_vehicle',
    );

    const leopardServiceBayRoot = markModernPart(
      new THREE.Group(), 'leo2a4m', 'mobility_teardown_service_bay_owner',
    );
    leopardServiceBayRoot.name = 'garage_leopard_a5nl_independent_service_bay';
    leopardServiceBayRoot.rotation.y = Math.PI;
    leopardServiceBayRoot.position.set(
      LEOPARD_MOBILITY_BAY_OFFSET.x,
      0,
      LEOPARD_MOBILITY_BAY_OFFSET.z,
    );
    leopardServiceBayRoot.userData.independentFromAbramsBay = true;
    leopardServiceBayRoot.userData.layoutRotationRad = Math.PI;
    legacyVerdantRoot.add(leopardServiceBayRoot);

    // Preserve the established square and its complete maintenance story, but
    // source the hull, A5 wedge turret and removed road wheels from A5NL itself.
    const mobilityBay = markModernPart(
      new THREE.Group(), 'leo2a4m', 'mobility_teardown_service_bay',
    );
    mobilityBay.name = 'garage_leopard_a5nl_mobility_teardown';
    mobilityBay.position.set(LEOPARD_MOBILITY_BAY_LOCAL.x, 0, LEOPARD_MOBILITY_BAY_LOCAL.z);
    mobilityBay.rotation.y = LEOPARD_MOBILITY_BAY_LOCAL.yaw;
    leopardServiceBayRoot.add(mobilityBay);

    mobilityTeardownTank.name = 'dressing_tank_leo2a5_a5nl_mobility_teardown';
    mobilityTeardownTank.position.set(0, 0, 0);
    mobilityTeardownTank.rotation.set(0, 0, 0);
    const teardownTurret = mobilityTeardownTank.getObjectByName('rig_turret');
    if (teardownTurret) teardownTurret.rotation.y += 0.16;
    const roadWheelTires = mobilityTeardownTank.getObjectByName(
      'gearRoadWheelTires',
    ) as THREE.Mesh | undefined;
    const roadWheelDiscs = (mobilityTeardownTank.getObjectByName('gearRoadWheelDiscs')
      || mobilityTeardownTank.getObjectByName('gearRoadWheelDiscsRecessed')) as
      THREE.Mesh | undefined;
    const removedRunningGear: THREE.Object3D[] = [];
    mobilityTeardownTank.traverse((object) => {
      if (object.userData.runningGear || /^gear/.test(object.name || '')) {
        removedRunningGear.push(object);
      }
      if (object.userData.authoredShadowProxy) object.visible = false;
    });
    for (const object of removedRunningGear) object.visible = false;
    mobilityTeardownTank.userData.removedRunningGearCount = removedRunningGear.length;
    mobilityBay.add(mobilityTeardownTank);
    leopardServiceBayRoot.updateMatrixWorld(true);
    seatVisibleRoot(mobilityTeardownTank, 1.04);

    const lift = markModernPart(
      new THREE.Group(), 'leo2a4m', 'connected_hull_lift',
    );
    lift.name = 'leopard_a5nl_mobility_connected_hull_lift';
    lift.userData.supportMode = 'four-post-connected-mobility-lift';
    lift.userData.contactPadCount = 4;
    mobilityBay.add(lift);
    const liftRailGeometry = track(new THREE.BoxGeometry(0.28, 0.20, 5.70));
    const liftCrossmemberGeometry = track(new THREE.BoxGeometry(3.25, 0.18, 0.28));
    const liftPostGeometry = track(new THREE.BoxGeometry(0.24, 0.86, 0.24));
    const liftPadGeometry = track(new THREE.BoxGeometry(0.78, 0.12, 0.48));
    const liftFootGeometry = track(new THREE.BoxGeometry(0.74, 0.08, 0.74));
    for (const x of [-1.38, 1.38]) {
      const rail = put(liftRailGeometry, mat.steelDark, x, 0.14, 0,
        0, 0, 0, 1, lift);
      rail.name = 'leopard_a5nl_mobility_lift_base_rail';
      for (const z of [-2.34, 2.34]) {
        const foot = put(liftFootGeometry, mat.steelDark, x, 0.04, z,
          0, 0, 0, 1, lift);
        foot.name = 'leopard_a5nl_mobility_lift_ground_foot';
        const post = put(liftPostGeometry, mat.safety, x, 0.50, z,
          0, 0, 0, 1, lift);
        post.name = 'leopard_a5nl_mobility_lift_post';
        const pad = put(liftPadGeometry, mat.rubber, x, 0.98, z,
          0, 0, 0, 1, lift);
        pad.name = 'leopard_a5nl_mobility_lift_contact_pad';
      }
    }
    for (const z of [-2.34, 2.34]) {
      const crossmember = put(liftCrossmemberGeometry, mat.steelMid, 0, 0.20, z,
        0, 0, 0, 1, lift);
      crossmember.name = 'leopard_a5nl_mobility_lift_crossmember';
    }

    const wheelRack = markModernPart(
      new THREE.Group(), 'leo2a4m', 'removed_road_wheel_rack',
    );
    wheelRack.name = 'leopard_a5nl_removed_road_wheel_rack';
    wheelRack.position.set(-2.92, 0, 0);
    wheelRack.userData.supportedWheelCount = 8;
    mobilityBay.add(wheelRack);
    const wheelRackBaseGeometry = track(new THREE.BoxGeometry(0.72, 0.12, 4.65));
    const wheelRackUprightGeometry = track(new THREE.BoxGeometry(0.10, 1.82, 0.10));
    const wheelRackRailGeometry = track(new THREE.BoxGeometry(0.10, 0.10, 4.20));
    put(wheelRackBaseGeometry, mat.steelDark, 0, 0.08, 0,
      0, 0, 0, 1, wheelRack).name = 'leopard_a5nl_wheel_rack_ground_base';
    for (const z of [-2.08, 2.08]) {
      put(wheelRackUprightGeometry, mat.safety, 0, 0.91, z,
        0, 0, 0, 1, wheelRack).name = 'leopard_a5nl_wheel_rack_connected_upright';
    }
    for (const y of [0.55, 1.40]) {
      put(wheelRackRailGeometry, mat.steelMid, 0, y, 0,
        0, 0, 0, 1, wheelRack).name = 'leopard_a5nl_wheel_rack_connected_rail';
    }
    if (roadWheelTires?.geometry && roadWheelDiscs?.geometry) {
      const removedWheelPositions = [
        [0, 0.55, -1.55], [0, 0.55, -0.52], [0, 0.55, 0.52], [0, 0.55, 1.55],
        [0, 1.40, -1.55], [0, 1.40, -0.52], [0, 1.40, 0.52], [0, 1.40, 1.55],
      ] as const;
      const removedTires = markModernPart(
        new THREE.InstancedMesh(
          roadWheelTires.geometry, roadWheelTires.material, removedWheelPositions.length,
        ),
        'leo2a4m',
        'removed_road_wheel_tires',
      );
      const removedDiscs = markModernPart(
        new THREE.InstancedMesh(
          roadWheelDiscs.geometry, roadWheelDiscs.material, removedWheelPositions.length,
        ),
        'leo2a4m',
        'removed_road_wheel_discs',
      );
      const wheelRotation = new THREE.Euler(0, 0, Math.PI / 2);
      const wheelMatrix = new THREE.Matrix4();
      removedWheelPositions.forEach(([x, y, z], index) => {
        wheelMatrix.makeRotationFromEuler(wheelRotation).setPosition(x, y, z);
        removedTires.setMatrixAt(index, wheelMatrix);
        removedDiscs.setMatrixAt(index, wheelMatrix);
      });
      removedTires.instanceMatrix.needsUpdate = true;
      removedDiscs.instanceMatrix.needsUpdate = true;
      removedTires.castShadow = removedTires.receiveShadow = true;
      removedDiscs.castShadow = removedDiscs.receiveShadow = true;
      wheelRack.add(removedTires, removedDiscs);
      track(removedTires);
      track(removedDiscs);
      // The fleet Leopard's road-wheel "disc" is only its hub cap (the hull hides the rest on a running tank), so a
      // removed wheel read as a hollow hoop (wave 338). Fill each with its dished disc in the hub's paint.
      const fill = markModernPart(new THREE.InstancedMesh(leopardDiscFill(), roadWheelDiscs.material, removedWheelPositions.length),
        'leo2a4m', 'removed_road_wheel_disc_fill');
      removedWheelPositions.forEach(([x, y, z], index) => {
        wheelMatrix.makeRotationFromEuler(wheelRotation).setPosition(x, y, z);
        fill.setMatrixAt(index, wheelMatrix);
      });
      fill.instanceMatrix.needsUpdate = true;
      fill.castShadow = fill.receiveShadow = true;
      wheelRack.add(fill);
      track(fill);
    }
    addImpactWrenchKit(mobilityBay, -2.25, -3.15, 0.35);
    mobilityBay.userData.wheelServiceMode = 'running-gear-removed-to-connected-rack';
    mobilityBay.userData.paintSquareOccupied = true;
    mobilityBay.userData.finalVerdantCenter = [-16.4, 13.6];
    mobilityBay.userData.vehicleIdentity = 'Leopard 2A5/A5NL';
  });

  // ==========================================================================
  // CHUNK 5 — shared T-90M turret, exact gun rig, timber cradle and Relikt
  // service rack.
  // ==========================================================================
  chunks.push(async function buildT90AndOriginalVerdantComponents(stillValid) {
    const visual = await createLegacyVisual('t90am', 1540);
    requireGarageWork(stillValid);
    const tank = markModernPart(visual.root, 't90am', 'turret_cradle');
    const hull = tank.getObjectByName('rig_hull');
    const turret = tank.getObjectByName('rig_turret');
    const gun = tank.getObjectByName('rig_gun');
    if (hull) hull.visible = false;
    tank.traverse((object) => {
      if (object.userData.authoredShadowProxy) object.visible = false;
    });
    tank.position.set(-6.6, 0, 20.5);
    tank.rotation.y = 2.4;
    legacyVerdantRoot.add(tank);
    seatVisibleRoot(tank, 0.50);

    const cradle = markModernPart(new THREE.Group(), 't90am', 'turret_support');
    cradle.position.set(-6.6, 0, 20.5);
    cradle.rotation.y = 2.4;
    legacyVerdantRoot.add(cradle);
    // Timber cribbing under the turret ring (2026-10-10, wave 357: the old solid blocks read as "plain cardboard
    // boxes"): four crib stacks of three crossed courses, two 150 mm timbers a course with a gap between them, the
    // way a turret is set down off its hull; the bearers above carry the ring.
    const cribTimber = track(new THREE.BoxGeometry(0.15, 0.15, 0.72));
    for (const [cribX, cribZ] of [[-1.05, -0.84], [1.05, -0.84], [-1.05, 0.84], [1.05, 0.84]]) {
      for (let course = 0; course < 3; course++) {
        const across = course % 2 === 1;
        for (const offset of [-0.21, 0.21]) {
          put(cribTimber, course === 1 ? mat.timberDark : mat.timber,
            cribX + (across ? 0 : offset), 0.077 + course * 0.153, cribZ + (across ? offset : 0),
            across ? Math.PI / 2 : 0, 0, 0, 1, cradle);
        }
      }
    }
    cradle.userData.supportMode = 'timber-crib-stacks';
    const bearerGeometry = track(new THREE.BoxGeometry(2.85, 0.16, 0.28));
    put(bearerGeometry, mat.timberDark, 0, 0.49, -0.70,
      0, 0, 0, 1, cradle);
    put(bearerGeometry, mat.timberDark, 0, 0.49, 0.70,
      0, 0, 0, 1, cradle);
    placeGunRig(gun, 't90am', 2.75, 1.08, 21.39, 0.92);
    addBarrelStand(gun, 0.62, 'garage_t90m_barrel_stand');

    const turretMesh = turret?.getObjectByName('turretCloth') as THREE.Mesh | undefined;
    const reliktMaterial = turretMesh?.material || mat.olive;
    const reliktDimensions = [
      [0.32, 0.27, 0.39], [0.38, 0.31, 0.43], [0.43, 0.34, 0.46],
      [0.47, 0.35, 0.45], [0.48, 0.34, 0.43], [0.40, 0.31, 0.40],
      [0.28, 0.27, 0.34],
    ] as const;
    const rack = markModernPart(new THREE.Group(), 't90am', 'relikt_service_rack');
    rack.position.set(-11.2, 0, 21.15);
    legacyVerdantRoot.add(rack);
    put(track(new THREE.BoxGeometry(2.7, 0.12, 0.90)), mat.timberDark,
      0, 0.06, 0, 0, 0, 0, 1, rack);
    const uprightGeometry = track(new THREE.BoxGeometry(0.06, 1.52, 0.06));
    const railGeometry = track(new THREE.BoxGeometry(2.35, 0.06, 0.06));
    for (const x of [-1.15, 1.15]) {
      put(uprightGeometry, mat.steelMid, x, 0.82, -0.30,
        0, 0, 0, 1, rack);
    }
    for (const y of [0.25, 0.76, 1.28, 1.56]) {
      put(railGeometry, mat.steelMid, 0, y, -0.30,
        0, 0, 0, 1, rack);
    }
    const cassetteGeometry = track(new THREE.BoxGeometry(1, 1, 1));
    const cassettes = markModernPart(
      new THREE.InstancedMesh(cassetteGeometry, reliktMaterial, 21),
      't90am',
      'relikt_cassettes',
    );
    cassettes.userData.sourceGeometry = 'profiles/t90.ts:Proryv Relikt fan';
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    let cassetteIndex = 0;
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 7; column++) {
        const [width, height, depth] = reliktDimensions[column];
        position.set(-1.02 + column * 0.34, 0.39 + row * 0.43, -0.34);
        scale.set(width, height, depth);
        matrix.compose(position, rotation, scale);
        cassettes.setMatrixAt(cassetteIndex++, matrix);
      }
    }
    cassettes.instanceMatrix.needsUpdate = true;
    cassettes.castShadow = true;
    cassettes.receiveShadow = true;
    rack.add(cassettes);
    track(cassettes);
    const cassetteMaterial = Array.isArray(reliktMaterial) ? mat.olive : reliktMaterial;
    {
      // the next cassettes waiting on a pallet between the rack and the turret
      const pallet = new THREE.Group();
      pallet.name = 'garage_relikt_pallet';
      pallet.position.set(-10.15, 0, 19.15);
      pallet.rotation.y = 0.25;
      legacyVerdantRoot.add(pallet);
      put(track(new THREE.BoxGeometry(1.2, 0.13, 1.0)), mat.timberDark, 0, 0.065, 0, 0, 0, 0, 1, pallet);
      const box = track(new THREE.BoxGeometry(0.44, 0.32, 0.4));
      for (const [bx, by, bz, ry] of [[-0.27, 0.29, -0.22, 0.05], [0.25, 0.29, -0.21, -0.04], [-0.26, 0.29, 0.23, 0.02],
        [0.24, 0.29, 0.22, 0.06], [-0.02, 0.61, -0.02, 0.18]] as const) {
        put(box, cassetteMaterial, bx, by, bz, ry, 0, 0, 1, pallet);
      }
    }
    // the bay labels are Verdant's own (round 6; waves 408, 419 and 424: "neon teardown signs repeat in every garage")
    wallSign('T-90M / RELIKT', -8.7, 3.25, 22.86,
      Math.PI, 2.8, 0.9, '', verdantKit('t90m_service_sign'), true);
  });

  // ==========================================================================
  // CHUNK 6 — ORIGINAL VERDANT K2 teardown: rolled source hull, its exact
  // road wheels and shoes, connected steel cradle, and M2/DShK service table.
  // ==========================================================================
  chunks.push(async function buildOriginalVerdantK2Teardown(stillValid) {
    const firstBayChildIndex = legacyVerdantRoot.children.length;
    const visual = await createLegacyVisual('xk2_black_panther', 172);
    requireGarageWork(stillValid);
    const tank = markModernPart(visual.root, 'xk2_black_panther', 'side_hull');
    const hull = tank.getObjectByName('rig_hull');
    const turret = tank.getObjectByName('rig_turret');
    const tires = tank.getObjectByName('gearRoadWheelTires') as THREE.Mesh | undefined;
    const discs = (tank.getObjectByName('gearRoadWheelDiscs')
      || tank.getObjectByName('gearRoadWheelDiscsRecessed')) as THREE.Mesh | undefined;
    const pads = tank.getObjectByName('gearTrackPads') as THREE.Mesh | undefined;
    prepareK2TeardownHull(tank, hull, turret);
    tank.position.set(-16.25, 0, -16.85);
    tank.rotation.set(0, 0.35, THREE.MathUtils.degToRad(68));
    legacyVerdantRoot.add(tank);
    addK2RoadWheelStacks(tires, discs);
    addK2TrackShoePallet(pads);

    // One fixture holds the hull (2026-10-11, wave 398: "the K2 sits in rotisserie rings and on a scissor lift at once;
    // the rings never clamp"): a two-ring rollover rotisserie. Each ring is sized to the stripped hull's section, its
    // four clamp arms reach in to the hull's corners and bolt on with pads, and it rides on a floor stand of two
    // rollers; nothing else touches the hull. The rings and arms are built in the hull's own frame so they roll with it.
    {
      tank.updateMatrixWorld(true);
      const inverse = tank.matrixWorld.clone().invert();
      const section = new THREE.Box3();
      const piece = new THREE.Box3();
      (hull ?? tank).traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        for (let p: THREE.Object3D | null = mesh; p && p !== tank; p = p.parent) if (!p.visible) return;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        piece.copy(mesh.geometry.boundingBox!).applyMatrix4(inverse.clone().multiply(mesh.matrixWorld));
        section.union(piece);
      });
      const cx = (section.min.x + section.max.x) / 2;
      const cy = (section.min.y + section.max.y) / 2;
      const halfW = (section.max.x - section.min.x) / 2;
      const halfH = (section.max.y - section.min.y) / 2;
      const length = section.max.z - section.min.z;
      const tube = 0.13;
      const ringRadius = Math.hypot(halfW, halfH) + 0.22;
      // lift the hull so its section centre is the rings' axle, the rings' feet on their rollers
      const axleY = ringRadius + tube + 0.42;
      const centreNow = tank.localToWorld(new THREE.Vector3(cx, cy, 0));
      tank.position.y += legacyVerdantRoot.worldToLocal(new THREE.Vector3(0, axleY, 0)).y
        - legacyVerdantRoot.worldToLocal(centreNow.clone()).y;
      tank.updateMatrixWorld(true);
      // after placing, so the exposed parts sit on the hull where it ends up
      addK2StrippedAnatomy(tank, hull);

      const rotisserie = markModernPart(new THREE.Group(), 'xk2_black_panther', 'hull_rotisserie');
      rotisserie.name = 'k2_hull_rotisserie';
      rotisserie.userData.supportMode = 'two-ring-hull-rotisserie';
      rotisserie.position.copy(tank.position);
      rotisserie.rotation.copy(tank.rotation);
      legacyVerdantRoot.add(rotisserie);
      // Each ring is a box-section steel hoop, not a tube (wave 402: "a hoop threaded through the K2 hull"), and four heavy
      // clamp arms brace it to the hull's corners: an arm square to the hull face with a bolted pad, a screw jack at the
      // ring, and a diagonal gusset back to the ring, so the fixture visibly carries the hull.
      const SEGMENTS = 40;
      const ringSegment = track(new THREE.BoxGeometry(2 * Math.PI * ringRadius / SEGMENTS + 0.02, 0.24, 0.34));
      const stations = [section.min.z + length * 0.24, section.max.z - length * 0.24];
      for (const station of stations) {
        const hoop = new THREE.Group();
        hoop.name = 'k2_rotisserie_ring';
        hoop.position.set(cx, cy, station);
        rotisserie.add(hoop);
        for (let k = 0; k < SEGMENTS; k += 1) {
          const angle = (k / SEGMENTS) * Math.PI * 2;
          const segment = put(ringSegment, mat.safety, Math.cos(angle) * ringRadius, Math.sin(angle) * ringRadius, 0,
            0, 0, angle + Math.PI / 2, 1, hoop);
          segment.name = 'k2_rotisserie_ring_segment';
        }
        // the ring's flanges: thin steel lips either side of the box section
        for (const lip of [-0.18, 0.18]) {
          put(track(new THREE.TorusGeometry(ringRadius, 0.035, 6, 64)), mat.steelDark, 0, 0, lip, 0, 0, 0, 1, hoop, false);
        }
        for (let arm = 0; arm < 4; arm += 1) {
          const angle = Math.PI / 4 + arm * (Math.PI / 2);
          const dx = Math.cos(angle), dy = Math.sin(angle);
          const reach = Math.min(halfW / Math.abs(dx), halfH / Math.abs(dy));
          const inner = reach + 0.05, outer = ringRadius - 0.12;
          const armLength = outer - inner;
          const mid = (inner + outer) / 2;
          const clamp = put(track(new THREE.BoxGeometry(0.26, armLength, 0.3)), mat.safety,
            dx * mid, dy * mid, 0, 0, 0, angle - Math.PI / 2, 1, hoop);
          clamp.name = 'k2_rotisserie_clamp_arm';
          // the pad bolted to the hull face: a steel shoe with a rubber face
          const touchesSide = halfW / Math.abs(dx) <= halfH / Math.abs(dy);
          const padAngle = touchesSide ? (dx > 0 ? 0 : Math.PI) : (dy > 0 ? Math.PI / 2 : -Math.PI / 2);
          const pad = put(track(new THREE.BoxGeometry(0.1, 0.62, 0.5)), mat.steelDark,
            dx * (reach + 0.05), dy * (reach + 0.05), 0, 0, 0, padAngle, 1, hoop);
          pad.name = 'k2_rotisserie_clamp_pad';
          put(track(new THREE.BoxGeometry(0.04, 0.56, 0.44)), mat.rubber,
            dx * (reach + 0.005), dy * (reach + 0.005), 0, 0, 0, padAngle, 1, hoop, false);
          // the screw jack at the ring end and a gusset from the arm's mid-length back to the ring
          put(track(new THREE.CylinderGeometry(0.09, 0.09, 0.42, 10)), mat.steelBright,
            dx * (outer - 0.24), dy * (outer - 0.24), 0, 0, 0, angle - Math.PI / 2, 1, hoop, false);
          const gussetFrom = new THREE.Vector3(dx * mid, dy * mid, 0);
          const sideAngle = angle + (arm % 2 ? 0.32 : -0.32);
          const gussetTo = new THREE.Vector3(Math.cos(sideAngle) * (ringRadius - 0.1), Math.sin(sideAngle) * (ringRadius - 0.1), 0);
          const gusset = put(track(new THREE.BoxGeometry(0.12, gussetFrom.distanceTo(gussetTo), 0.16)), mat.safety,
            (gussetFrom.x + gussetTo.x) / 2, (gussetFrom.y + gussetTo.y) / 2, 0, 0, 0, 0, 1, hoop, false);
          gusset.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), gussetTo.clone().sub(gussetFrom).normalize());
        }
      }
      // each ring's floor stand, in the authored frame: a base frame, two pedestals and the rollers under the ring
      legacyVerdantRoot.updateMatrixWorld(true);
      rotisserie.updateMatrixWorld(true);
      const toAuthored = (local: THREE.Vector3): THREE.Vector3 => legacyVerdantRoot.worldToLocal(rotisserie.localToWorld(local));
      const axis = toAuthored(new THREE.Vector3(cx, cy, 1)).sub(toAuthored(new THREE.Vector3(cx, cy, 0))).setY(0).normalize();
      const across = new THREE.Vector3(-axis.z, 0, axis.x);
      const standYaw = Math.atan2(across.x, across.z);
      const rollerGeometry = track(new THREE.CylinderGeometry(0.16, 0.16, 0.22, 16));
      for (const station of stations) {
        const centre = toAuthored(new THREE.Vector3(cx, cy, station));
        const stand = markModernPart(new THREE.Group(), 'xk2_black_panther', 'rotisserie_roller_stand');
        stand.name = 'k2_rotisserie_roller_stand';
        stand.position.set(centre.x, 0, centre.z);
        stand.rotation.y = standYaw;
        legacyVerdantRoot.add(stand);
        put(track(new THREE.BoxGeometry(0.42, 0.16, 2.1)), mat.steelDark, 0, 0.08, 0, 0, 0, 0, 1, stand);
        for (const side of [-0.62, 0.62]) {
          const ringY = centre.y - Math.sqrt(ringRadius * ringRadius - side * side) - tube;
          const rollerY = ringY - 0.16;
          put(track(new THREE.BoxGeometry(0.34, Math.max(0.05, rollerY - 0.16), 0.3)), mat.safety,
            0, 0.16 + (rollerY - 0.16) / 2, side, 0, 0, 0, 1, stand);
          const roller = put(rollerGeometry, mat.steelMid, 0, rollerY, side, 0, 0, 0, 1, stand);
          roller.rotation.set(0, 0, Math.PI / 2);
        }
      }
    }

    // The rolled K2's hot-work corner, parked (2026-10-11: no people, so no arc): a rolling stand at the belly with the
    // torch laid on its deck, the welding set and its lead across the floor, the orange screen behind.
    const k2Kit = bayKitRoot('xk2_black_panther', { x: -16.25, z: -16.85, yaw: 0.35 }, legacyVerdantRoot);
    addStandWithTray(k2Kit, 0.62, 0.25, 0.9);
    addWeldCurtain(k2Kit, 0.95, -1.2, 0);
    addParkedWeldingSet(k2Kit, new THREE.Vector3(2.35, 0, 0.95), Math.PI / 2,
      [new THREE.Vector3(1.7, 0.05, 0.75), new THREE.Vector3(1.05, 0.06, 0.55), new THREE.Vector3(0.88, 0.94, 0.5)],
      new THREE.Vector3(0.72, 0.935, 0.42), new THREE.Vector3(-0.75, 0, -0.66));

    const weaponRack = new THREE.Group();
    weaponRack.name = 'dressing_modern_machine_gun_service_rack';
    weaponRack.userData.sourceVehicleIds = ['m1a1_abrams_hc', 't90am'];
    weaponRack.userData.sourceEra = 'modern';
    weaponRack.userData.component = 'machine_gun_service_rack';
    weaponRack.position.set(-6.4, 0, -21.35);
    legacyVerdantRoot.add(weaponRack);
    put(track(new THREE.BoxGeometry(3.9, 0.12, 0.95)), mat.steelMid,
      0, 0.84, 0, 0, 0, 0, 1, weaponRack);
    const legGeometry = track(new THREE.BoxGeometry(0.08, 0.84, 0.08));
    for (const [x, z] of [[-1.72, -0.36], [1.72, -0.36], [-1.72, 0.36], [1.72, 0.36]]) {
      put(legGeometry, mat.steelDark, x, 0.42, z,
        0, 0, 0, 1, weaponRack);
    }
    serviceMachineGun(weaponRack, 'm2', false, -1.20, 1901);
    serviceMachineGun(weaponRack, 'dshk', false, 0, 1902);
    serviceMachineGun(weaponRack, 'm2', true, 1.20, 1903);
    wallSign('K2 TEARDOWN', -16.35, 3.20, -22.86,
      0, 2.5, 0.9, '', verdantKit('k2_service_sign'), true);
    wallSign('WEAPON SERVICE', -6.4, 2.75, -22.86,
      0, 2.7, 0.8, '', verdantKit('weapon_service_sign'), true);
    placeAuthoredServiceBay(firstBayChildIndex, 'rolled_k2', 'xk2_black_panther');
  });

  // One canonical four-bay service set is shared across all ten environments.
  // Reusing one optimized static graph preserves the real models and complete
  // 360-degree composition without retaining ten copies of their geometry.
  chunks.push(function finalizeSharedMaintenanceBays() {
    // the pulled power pack on its stand beside the hero, in Verdant only: each outdoor yard sets its own regional kit on
    // the same floor (garageFacilityDetails.ts addRegionalYardPiece; the garage critic panel, 2026-10-14: "the same black
    // tool cart sits in the same spot in all nine yards")
    addPowerPackOnStand(bayKitRoot('yard', { x: 0, z: 0, yaw: 0 }, verdantKit('yard_power_pack')), 3.4, -11.4, 0.55);
    group.userData.verdantOriginalTriangleCount = countWorkshopTriangles(legacyVerdantRoot);
    group.userData.verdantOriginalExhibitCount = 5;
    group.userData.verdantOriginalExhibitIds = [
      't90a_burlak_proto', 'm1a1_abrams_hc', 'leo2a4m', 't90am', 'xk2_black_panther',
    ];
    group.userData.verdantOriginalSetPieces = [
      'dual_field_record_displays', 'multilevel_factory_mezzanine',
      'roof_travelling_crane', 'inspection_overhangs', 'two_level_scaffold',
      'plate_preparation_rack', 'tank_turning_rolls', 'secure_fittings_cage',
      'turret_gantry', 'jack_stands', 'removed_side_skirts', 'welding_cable',
      'burlak_road_wheel_service_dolly', 'abrams_road_wheel_service_dolly',
      'leopard_a5nl_mobility_teardown', 'removed_leopard_a5nl_road_wheels',
      'turret_cradle', 'relikt_service_rack', 'rolled_k2_hull',
      'road_wheel_stacks', 'track_shoe_pallet', 'weapon_service_rack',
    ];
    group.userData.workshopForwardCorrectionRad = Math.PI;
    group.userData.workshopFamilies = ['burlak', 'abrams', 'leopard', 't90_1992', 'xk2_black_panther'];
    group.userData.workshopSourceVehicleIds = [
      't90a_burlak_proto', 'm1a1_abrams_hc', 'leo2a4m', 't90am', 'xk2_black_panther',
    ];
    group.userData.sharedMaintenanceBayCount = 4;
    group.userData.sharedMaintenanceBayIds = [...SHARED_MAINTENANCE_BAY_IDS];
    group.userData.leopardServiceOwnerIndependent = true;
    group.userData.workshopOrbitCoverageDegrees = 360;
    setVariant(currentVariant.id);
  });

  // Finalization remains outside first paint and runs only after the complete
  // shared authored set exists.
  // (2026-10-27, the room-stalls lane) a step at a time (optimizeGarageDressingSteps), a task turn back between
  // OPTIMIZE_SLICE_MS slices: in one task the pass held a covered Garage return 206-330 ms (the rooms census). A pause
  // mid-pass keeps the steps, and the chunk's next run resumes them where they stopped.
  let optimizeSteps: Generator<void, unknown, void> | null = null;
  chunks.push(async function optimizeWorkshopDisplays(stillValid) {
    const sourceTriangles = group.userData.verdantOriginalTriangleCount || 0;
    optimizeSteps ??= optimizeGarageDressingSteps(group, {
      // The Abrams bay owner nests inside the shared root but merges alone, so
      // each destination can still carry it to its own placement.
      staticDisplayOwners: [legacyVerdantRoot, verdantInteriorRoot, ...(abramsBayRoot ? [abramsBayRoot] : []),
        battleScreenOwner, ...verdantKitOwners],
      additionalResourceRoots: [legacyVerdantRoot, verdantInteriorRoot],
      bakedMaterialLifecycle: engineCtx?.setupShadowMaterial && engineCtx.releaseShadowMaterial ? {
        // Variant accents stay on the shared mutable palette.
        canClone: (material) => material !== mat.safety,
        setup: material => engineCtx.setupShadowMaterial!(material),
        release: material => { engineCtx.releaseShadowMaterial!(material); },
      } : undefined,
    });
    let sliceAt = performance.now();
    for (let step = optimizeSteps.next(); !step.done; step = optimizeSteps.next()) {
      if (performance.now() - sliceAt < OPTIMIZE_SLICE_MS) continue;
      await yieldTurn();
      requireGarageWork(stillValid);
      sliceAt = performance.now();
    }
    optimizeSteps = null;
    const optimizedTriangles = countWorkshopTriangles(legacyVerdantRoot);
    group.userData.optimizedWorkshopTriangleCount = optimizedTriangles;
    group.userData.optimizedWorkshopTriangleParity = optimizedTriangles === sourceTriangles;
    // Do not call WebGLRenderer.compile() here. On constrained ANGLE drivers a
    // synchronous compile for one decorative vehicle blocked the Garage for
    // 190-300 ms. The regular presentation render submits the already-visible
    // shared material programs incrementally, while the optimization pass
    // above preserves the exact static composition for subsequent variants.
  });

  let next = 0;
  let pendingPump: Promise<boolean> | null = null;

  async function pumpNext(stillValid: () => boolean): Promise<boolean> {
    if (disposed) return false;
    if (!stillValid()) return pendingTankReveal !== null || next < chunks.length;
    if (pendingTankReveal) {
      const reveal = pendingTankReveal;
      pendingTankReveal = null;
      reveal.visible = true;
      reveal.updateMatrixWorld(true);
      (group.userData.buildTimings ||= []).push({
        chunk: 'reveal-tank',
        ms: 0,
        at: Math.round(performance.now()),
      });
      return next < chunks.length;
    }
    if (next >= chunks.length) return false;
    const requiredVehicleId = WORKSHOP_CHUNK_VEHICLE_IDS[next];
    if (requiredVehicleId && !preparedVehicleIds.has(requiredVehicleId)) {
      // Module parse/evaluation and geometry construction get independent
      // quiet leases. Combining them made a single background display cost
      // both jobs inside one visible frame on constrained browsers.
      if (!workshopFleet) throw new Error('garage workshop fleet was not prepared');
      const prepareStartedAt = performance.now();
      await workshopFleet.ensureVisualBuilder(requiredVehicleId);
      if (disposed) return false;
      preparedVehicleIds.add(requiredVehicleId);
      (group.userData.buildTimings ||= []).push({
        chunk: `prepare:${requiredVehicleId}`,
        ms: Math.round(performance.now() - prepareStartedAt),
        at: Math.round(performance.now()),
      });
      return true;
    }
    const fn = chunks[next];
    const label = WORKSHOP_CHUNK_LABELS[next] || fn.name || `chunk-${next}`;
    const startedAt = performance.now();
    try {
      await fn(stillValid);
      if (disposed) return false;
      // Building and first drawing a new static tank in the same frame
      // combines CPU geometry work with shader/program submission. Finish
      // all seating/teardown edits first, then hide the completed object
      // until the following quiet lease so those costs cannot stack.
      if (preparedVisual) {
        pendingTankReveal = preparedVisual.visual.root;
        preparedVisual = null;
      }
      hidePendingTankReveal();
      next++;
      group.userData.lastBuildError = null;
      (group.userData.buildTimings ||= []).push({
        chunk: label,
        ms: Math.round(performance.now() - startedAt),
        at: Math.round(performance.now()),
      });
    } catch (error) {
      if (error === pausedWork) return !disposed;
      const message = error instanceof Error ? error.message : String(error);
      group.userData.lastBuildError = { chunk: label, message };
      console.warn(`[garageDressing] chunk '${label}' failed —`, message);
      throw error;
    }
    return pendingTankReveal !== null || next < chunks.length;
  }

  /** One owned step, shared by idle scheduling and deterministic capture drains. */
  function pump(stillValid = () => true): Promise<boolean> {
    if (pendingPump) return pendingPump;
    // Publish ownership before invoking a builder or validity port. Even a
    // synchronous reentrant capture must join this step, not start it twice.
    const pending = Promise.resolve().then(() => pumpNext(stillValid));
    pendingPump = pending;
    const release = (): void => {
      if (pendingPump === pending) pendingPump = null;
    };
    void pending.then(release, release);
    return pending;
  }

  return {
    group,
    pump,
    /** Force-finish every chunk (deterministic __SHOTS garage capture). */
    async ensureBuilt() {
      while (await pump()) { /* join the current owner, then drain */ }
    },
    isBuilt() { return next >= chunks.length && pendingTankReveal === null; },
    setVariant,
    dispose() {
      if (disposed) return;
      disposed = true;
      if (group.parent) group.parent.remove(group);
      battleScreenGeneration++;
      if (battleScreenTimer !== null) window.clearTimeout(battleScreenTimer);
      if (battleScreenFrame !== null) window.cancelAnimationFrame(battleScreenFrame);
      battleScreenTimer = null;
      battleScreenFrame = null;
      battleScreenLoading = false;
      for (const texture of new Set([battleScreenCurrentTexture, battleScreenNextTexture])) {
        if (!texture || texture === battleScreenFallbackTexture) continue;
        const image = texture.image as { close?: () => void } | null;
        texture.dispose();
        if (image && typeof image.close === 'function') image.close();
      }
      battleScreenCurrentTexture = null;
      battleScreenNextTexture = null;
      battleScreenFallbackTexture = null;
      group.userData.battleScreenResidentImageCount = 0;
      if (battleScreenMesh) battleScreenMesh.onBeforeRender = () => {};
      battleScreenMesh = null;
      battleScreenMaterial = null;
      for (const visual of workshopVisuals) visual.dispose();
      workshopVisuals.length = 0;
      preparedVisual = null;
      pendingTankReveal = null;
      workshopFleet?.dispose?.();
      for (const o of group.userData.optimizationDisposables || []) o.dispose?.();
      group.userData.optimizationDisposables = [];
      for (const o of disposables) if (o && o.dispose) o.dispose();
      disposables.length = 0;
    },
  };
}
