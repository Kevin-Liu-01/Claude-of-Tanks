import { markSmokeTube } from '../vehicleAuxiliaryGeometry.ts';
// Shared profile-building machinery for the per-family procedural modules in
// this directory. Family modules own their PROFILE DATA and any family-only
// kit/build functions; everything generic (hull styles, turret styles, the
// donor mechanism, the family templates) lives here so two family agents
// never have to edit the same file.
//
// These are original primitive reconstructions informed by normalized local
// reference renders and real vehicle dimensions. They intentionally do not
// contain, decode, or reproduce source mesh topology.
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { KIT } from '../tankFactoryCore.ts';
import { emitSpareLink } from '../spareLinkGeometry.ts';
import { ownFittingGeometry } from '../ownedFittingGeometry.ts';
import {
  addPintleAmmo, addPintleBarrel, addPintleMount, addPintleReceiver, addPintleRidingCradle, addPintleRing, addPintleShield, addPintleShieldPort,
  createPintleLayout, isMgClass, machinedRing, MG_AMMO_CAN_SLOT, MG_CARTRIDGE_SLOT, MG_CLASSES, RIDING_CRADLE_RECOIL_M,
  type PintleLayout,
} from '../machineGunGeometry.ts';
import {
  barkLog, block, fabricBody, fabricStrap, latheY, moldedBox, place, rolledEndSpiral, sweptTube, type FabricSpec,
} from '../accessoryPrimitives.ts';
import { jerrycanParts, whipAntennaParts } from '../accessoryKits.ts';
import { basketFrame, type BasketFrameStyle } from '../stowageFrame.ts';
import { bevelled, boltHead, cutPlate, turned, turnedX, turnedY, type XY } from './stationHardware.ts';
import { markVehicleNightLens, prepareVehicleNightLensParts, registerVehicleNightLensMesh, type VehicleLampKind } from '../vehicleNightLighting.ts';
import type { RuntimeValue } from '../../runtimeTypes.ts';
import { paintAmmoVertexColours, prepareWeaponFinishGeometry, weaponFinishFor } from '../weaponFinish.ts';
import { RIDING_CRADLE_PARTS, RIDING_STATION_PARTS } from '../ridingPartsCache.ts';

type Vec3Tuple = readonly [number, number, number];
type GeometryScale = number | readonly number[];

interface ProfileBuilderPort {
  readonly hullG: THREE.Group;
  readonly turretG: THREE.Group;
  readonly gunG: THREE.Group;
  readonly mats: Record<string, THREE.Material> & {
    dark: THREE.Material;
    shadow: THREE.Material;
  };
  readonly disposables: THREE.BufferGeometry[];
  readonly spec: {
    readonly dims: { readonly widthM: number; readonly hullLengthM: number };
    readonly armor: {
      readonly turretPivot: readonly [number, number, number];
      readonly gunBarrel: { readonly radiusM: number; readonly lengthM: number };
    };
    readonly visual: { readonly number?: string; readonly trackWidthM?: number };
  };
  muzzleZ: number;
  topY?: number;
  add(slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addGunExtra(geometry: THREE.BufferGeometry, ...transform: number[]): void;
  decal(
    owner: 'hull' | 'turret',
    kind: string,
    value: string,
    scale: number,
    position: readonly [number, number, number],
    ...rotation: number[]
  ): void;
}

interface MudguardBuilderPort {
  readonly hullG: THREE.Group;
  add(slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  addMudguard(label: string, slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
  hangMudguard?(label: string, slot: string, geometry: THREE.BufferGeometry, ...transform: number[]): void;
}

interface ShapedMudguardOptions {
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Panel thickness across local X. */
  readonly thickness?: number;
  /** Longitudinal span across local Z. */
  readonly length?: number;
  readonly height?: number;
  /** Existing closed family geometry routed through the shared material/receipt contract. */
  readonly geometry?: THREE.BufferGeometry;
  readonly material?: 'painted-steel' | 'rubber' | 'wood-stained';
  /** Explicit family bucket for existing authored finishes. */
  readonly bucket?: string;
  /** Top-edge rise at the center, in metres. */
  readonly crown?: number;
  /** Amount trimmed from the lower front (+Z after construction) corner. */
  readonly frontCut?: number;
  /** Amount trimmed from the lower rear (-Z after construction) corner. */
  readonly rearCut?: number;
  /** Drop of the front top edge relative to the rear top edge. */
  readonly rake?: number;
  /** Optional normalized [z,y] outline. Values are scaled by length/height. */
  readonly profile?: readonly (readonly [number, number])[];
  readonly rotation?: Vec3Tuple;
  readonly support?: boolean;
  /** Hang the guard from the hull stock above its top edge once the profile is done (P.hangMudguard). */
  readonly hang?: boolean;
  /** (270, default 'hull') the slot the painted hanger joins: a guard hung ahead of the armour (the Type 87's at its
   *  fenders' tips) takes 'hullEquipment', out of the armoured hull's measured box. */
  readonly supportSlot?: string;
}

interface SharedMudguardReceipt {
  label: string;
  designFamily: 'cot-shaped-mudguard-v1';
  material: 'painted-steel' | 'rubber' | 'wood-stained';
  bucket: string;
  x: number;
  y: number;
  z: number;
  thicknessM: number;
  lengthM: number;
  heightM: number;
  outlinePoints?: number;
  customFamilyGeometry: boolean;
  attachedSupport: boolean;
}

interface ProfileConfig {
  turretWidth: number;
  turretHeight: number;
  turretDepth: number;
  turretFront: number;
  turretRear: number;
  gunLength?: number;
  hull?: string;
  width?: number;
  hullLength?: number;
  roofY?: number;
  trackTop?: number;
  trackW?: number;
  skirts?: boolean;
  skirtPanels?: number;
  skirtLength?: number;
  skirtY?: number;
  skirtHeight?: number;
  era?: boolean;
  eraRows?: number;
  casemateWidth?: number;
  casemateHeight?: number;
  casemateDepth?: number;
  casemateRoof?: boolean;
  frontSprocket?: boolean;
  wheelStyle?: string;
  wheelR?: number;
  wheelSpan?: number;
  wheelBias?: number;
  wheelY?: number;
  wheels?: number;
  coveredTop?: boolean;
  arms?: boolean;
  turret?: string;
  bustle?: number;
  gunMountY?: number;
  gunMountZ?: number;
  turretPivotX?: number;
  turretPivotY?: number;
  turretPivotZ?: number;
  gunX?: number;
  gunY?: number;
  gunZ?: number;
  gunRadius?: number;
  mantletWidth?: number;
  mantletHeight?: number;
  sleeve?: boolean;
  smoke?: boolean;
  smokeCount?: number;
  cupolaR?: number;
  cupolaH?: number;
  cupolaPeriscopes?: number;
  commanderX?: number;
  commanderZ?: number;
  loaderX?: number;
  pano?: boolean;
  panoX?: number;
  sightX?: number;
  mg?: boolean | 'heavy';
  antennas?: number | false;
  antennaHeight?: number;
  evac?: boolean;
  evacR?: number;
  rearDoor?: boolean;
  muzzleBore?: boolean | MuzzleBoreOptions;
}

interface DonorProfileConfig extends Record<string, RuntimeValue> {
  base: string;
  kit?: (builder: ProfileBuilderPort, profile: DonorProfileConfig) => void;
}

interface MuzzleBoreOptions {
  r?: number;
  len?: number;
  z?: number;
  x?: number;
  y?: number;
  brake?: boolean | 'double' | 'discs';
  seg?: number;
  boreR?: number;
  parent?: 'hullG' | 'turretG' | 'gunG';
}

interface MuzzleTipOptions {
  rx?: number;
  ry?: number;
  rz?: number;
  parent?: 'hullG' | 'turretG' | 'gunG';
}

interface FittingOptions {
  remoteControlled?: boolean;
  /**
   * VH.14 (coordinator ruling 2026-10-14, "roof weapons match the real vehicle and every drawn gun works"): a crew-served
   * roof gun the auxiliary roof-gun control drives. It keeps its crew construction (grips, sights, the class's feed side
   * and crew barrel) and gains the working station's rig: the mount and shield turn on the pintle, the gun, its feed and
   * can pitch on the trunnion (`auxiliaryWeaponPitch`), and the station publishes its pivot and muzzle.
   */
  working?: boolean;
  /**
   * Release 227, round 3 (critic D4): a working pintle whose cradle, trunnion pin and shield pitch with the gun on a
   * low yoke with one side arm (machineGunGeometry.ts addPintleRidingCradle). Round 4 (critic CN3-D1): the gun itself
   * (receiver, barrel, can) recoils inside the cradle in its own group (`auxiliaryWeaponRecoil` under the pitch group,
   * travel `userData.auxiliaryRecoilM`), so neither pitch nor recoil carries a moving part through a fixed one. Release
   * 229: every working or remote FITTINGS.pintleMG station rides its cradle (the classic cupola emplacements first,
   * nationalRoofWeapon.ts nationalCupolaPintle; the cradle is fitted round each class's gun, addPintleRidingCradle), held
   * by workingPintleCradle.selftest and fleetPassDefault's audit; a host-built external cradle cannot. Working rigs only.
   */
  ridingCradle?: boolean;
  mats?: RuntimeValue;
  shadows?: boolean;
  rotation?: Vec3Tuple;
  seed?: number;
  cls?: string;
  scale?: number;
  tone?: string;
  // Legacy call-site input retained for source compatibility. Machine-gun
  // barrels must remain collinear with their receivers; elevation belongs on
  // the complete weapon/trunnion assembly, never on barrel vertices alone.
  elev?: number;
  ring?: boolean | { r?: number; stubs?: number };
  /** The American M2's mount ring and its brackets: 'detail' paints them with the vehicle (default 'dark'). */
  ringSlot?: 'dark' | 'detail';
  ammo?: boolean;
  ammoSlot?: string;
  ammoSide?: number;
  sensorSide?: number;
  sensorHead?: boolean;
  sensorMount?: string;
  weapon?: boolean;
  shield?: boolean | string;
  barrelBridge?: boolean;
  /** Use the host's authored cradle instead of stacking a second pintle. */
  mount?: 'pintle' | 'external-cradle';
  /**
   * Machine gun (2026-10-07, tank-accessories round 4; machineGunGeometry.ts PintleOptions): the side the belt enters
   * ('left' = the gunner's left, +X), an extra pintle column height that stands the gun clear of roof furniture, and
   * the NSVT mount's collimator sight.
   */
  feed?: 'left' | 'right';
  riser?: number;
  reflexSight?: boolean;
  /**
   * A fixed copy of a remote station's weapon (2026-10-07, round 4): the crewless form (solenoid, the station's feed,
   * no crew sights) without the auxiliary-weapon rig, so a decorative copy matches its donor station's stock exactly
   * and is never counted as a roof gun.
   */
  remoteWeapon?: boolean;
  /**
   * Round 5 (machineGunGeometry.ts PintleOptions): true draws the class's station-datum barrel, false the true crew
   * length; default: the datum on remote stations and crewless copies.
   */
  datumBarrel?: boolean;
  /** Round 5: a source-measured station keeps its authored gun scale (machineGunGeometry.ts PintleOptions). */
  sourceScale?: boolean;
  barrelLength?: number;
  machineGunFinish?: string;
  installationVariant?: string;
  variant?: string;
  sizeStandard?: string;
  towerRise?: number;
  bodySlot?: string;
  weaponName?: string;
  caliberMm?: number;
  w?: number;
  d?: number;
  h?: number;
  rails?: number;
  posts?: number;
  mesh?: boolean;
  fill?: number;
  /**
   * 286 (Kevin 2026-12-14, "make the actual shells of the basket better particularly like the ttd"): the stowage rack's
   * frame drawn as a real basket (stowageFrame.ts basketFrame: rails with radiused corners, corner and intermediate posts,
   * panels on the three outer faces, a floor on cross members, mounting arms with gussets and bolt pads into the plate,
   * tie-down loops), in the old frame's slots. A staging flag (Main 2026-12-14): the fleet rollout cuts over, deleting the
   * old frame and this flag, so one frame remains; `frameStyle` picks the national pattern.
   */
  frame?: 'v3';
  frameStyle?: BasketFrameStyle;
  pts?: readonly Vec3Tuple[];
  r?: number;
  eyes?: boolean;
  seg?: number;
  count?: number;
  gap?: number;
  slot?: string;
  strap?: boolean;
  links?: number;
  width?: number;
  pitch?: number;
  pods?: number;
  spacing?: number;
  guard?: boolean;
  lens?: string;
  /** Explicit fixture role; rear lamps/other optics never infer headlights. */
  nightKind?: VehicleLampKind;
  nightTint?: 'red' | 'warm';
  rake?: number;
  len?: number;
  splay?: number;
  arc?: number;
  caps?: boolean;
  base?: boolean;
  straps?: number;
  axis?: string;
  /** roofSight: the column's head and foot radii and height, the head box and the window band (267). */
  colR?: number;
  colR2?: number;
  colH?: number;
  head?: readonly [number, number, number];
  window?: readonly [number, number];
  roundHead?: boolean;
  /** roofSight: a sight housing of the vehicle's own shape, drawn in place of the column and head (270, the BMP-3). */
  housing?: (parts: FittingParts) => void;
}

interface FittingParts {
  readonly bySlot: Record<string, THREE.BufferGeometry[]>;
  add(
    slot: string,
    geometry: THREE.BufferGeometry,
    x?: number,
    y?: number,
    z?: number,
    rotationX?: number,
    rotationY?: number,
    rotationZ?: number,
    scale?: GeometryScale,
  ): void;
}

function isRecord(value: RuntimeValue): value is Record<string, RuntimeValue> {
  return value !== null && typeof value === 'object';
}

function isProfileBuilder(value: RuntimeValue): value is ProfileBuilderPort {
  return isRecord(value) && typeof value.add === 'function' &&
    typeof value.addGunExtra === 'function' && typeof value.decal === 'function' &&
    value.hullG instanceof THREE.Group && value.turretG instanceof THREE.Group &&
    value.gunG instanceof THREE.Group && isRecord(value.mats) &&
    Array.isArray(value.disposables) && isRecord(value.spec);
}

function requireProfileBuilder(value: RuntimeValue): ProfileBuilderPort {
  if (!isProfileBuilder(value)) {
    throw new TypeError('profile builder is missing the procedural builder contract');
  }
  return value;
}

function isProfileConfig(value: RuntimeValue): value is ProfileConfig {
  if (!isRecord(value)) return false;
  for (const key of [
    'turretWidth', 'turretHeight', 'turretDepth', 'turretFront', 'turretRear',
  ]) {
    if (!Number.isFinite(value[key])) return false;
  }
  return true;
}

function isDonorProfileConfig(value: RuntimeValue): value is DonorProfileConfig {
  return isRecord(value) && typeof value.base === 'string' &&
    (value.kit === undefined || typeof value.kit === 'function');
}

function requireDonorProfileConfig(value: RuntimeValue): DonorProfileConfig {
  if (!isDonorProfileConfig(value)) {
    throw new TypeError('donor profile requires a canonical base and optional kit callback');
  }
  return value;
}

function requireProfileConfig(value: RuntimeValue): ProfileConfig {
  if (!isProfileConfig(value)) {
    throw new TypeError('vehicle profile requires finite turret, gun, and envelope dimensions');
  }
  return value;
}

const transformGeometry = KIT.xform as (
  geometry: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  rotationX: number,
  rotationY: number,
  rotationZ: number,
  scale: GeometryScale,
) => THREE.BufferGeometry;

export { KIT };

export const evenStations = (count: number, span: number, bias = 0): number[] => Array.from({ length:count }, (_, i) =>
  count === 1 ? bias : span / 2 - i * (span / (count - 1)) + bias);

function addSegmentedSkirts(P: ProfileBuilderPort, width: number, length: number, y: number, height: number, panels = 6): void {
  const { box } = KIT;
  const panelD = length / panels;
  for (const side of [-1, 1]) {
    for (let i=0; i<panels; i++) {
      const z=length/2-panelD/2-i*panelD;
      P.add('hull',box(0.045,height,panelD*0.96),side*width/2,y,z);
      P.add('hullDark',box(0.052,height*0.90,0.018),side*(width/2+0.004),y,z-panelD/2);
    }
    // shaded-parity r2 (russia root-cause): the rubber lip's thin sunlit top
    // face rendered as a salmon stripe above the fenders on every family
    // using these skirts. Dark bucket, inset behind the panel face, and no
    // exposed top face under the board key.
    P.add('hullDark',box(0.02,0.06,length*0.98),side*(width/2-0.004),y-height/2-0.02,0);
  }
}

function addEra(P: ProfileBuilderPort, width: number, frontZ: number, roofY: number, rows = 2): void {
  const { box } = KIT;
  const cols=7;
  for (let row=0; row<rows; row++) for (let col=0; col<cols; col++) {
    const x=(col-(cols-1)/2)*(width*0.82/cols);
    P.add('hullDetail',box(width*0.70/cols,0.07,0.22),x,roofY+0.04-row*0.08,frontZ-row*0.26,-0.20,0,0);
  }
}

interface HullBuildDimensions {
  readonly width: number;
  readonly length: number;
  readonly halfL: number;
  readonly roofY: number;
  readonly trackTop: number;
  readonly trackW: number;
  readonly innerW: number;
  readonly lowerH: number;
  readonly style: string;
}

interface HullBuildResult {
  readonly width: number;
  readonly length: number;
  readonly halfL: number;
  readonly roofY: number;
  readonly trackTop: number;
}

function resolveHullDimensions(P: ProfileBuilderPort, p: ProfileConfig): HullBuildDimensions {
  const d=P.spec.dims;
  const width=p.width || d.widthM;
  const length=p.hullLength || d.hullLengthM;
  const halfL=length/2;
  const roofY=p.roofY || Math.max(1.18,P.spec.armor.turretPivot[1]-0.04);
  const trackTop=p.trackTop || roofY*0.59;
  const trackW=p.trackW || P.spec.visual.trackWidthM || width*0.16;
  const innerW=Math.max(width-trackW*1.95,width*0.58);
  const lowerH=Math.max(0.46,trackTop*0.76);
  const style=p.hull || 'western';
  return {width,length,halfL,roofY,trackTop,trackW,innerW,lowerH,style};
}

function addMerkavaHullShell(P: ProfileBuilderPort, d: HullBuildDimensions): void {
  const { box,frustum }=KIT;
  const {width,length,halfL,roofY,trackTop}=d;
  P.add('hull',box(width*0.86,roofY-trackTop,length*0.60),0,trackTop+(roofY-trackTop)/2,-halfL*0.19);
  P.add('hull',frustum(width*0.47,halfL*0.96,halfL*0.02,width*0.40,halfL*0.50,-halfL*0.02,
    trackTop,roofY));
  P.add('hull',frustum(width*0.42,halfL*0.74,halfL*0.98,width*0.48,halfL*0.98,halfL*0.98,
    0.35,trackTop));
  P.add('hullDetail',box(width*0.36,0.035,length*0.22),width*0.18,roofY+0.025,halfL*0.14);
}

function addSovietHullShell(P: ProfileBuilderPort, p: ProfileConfig, d: HullBuildDimensions): void {
  const { box,frustum }=KIT;
  const {width,length,halfL,roofY,trackTop}=d;
  P.add('hull',box(width*0.86,roofY-trackTop,length*0.61),0,trackTop+(roofY-trackTop)/2,-halfL*0.18);
  P.add('hull',frustum(width*0.47,halfL*0.96,halfL*0.06,width*0.40,halfL*0.42,0,
    trackTop*0.96,roofY));
  P.add('hull',frustum(width*0.39,halfL*0.77,halfL*0.98,width*0.47,halfL*0.98,halfL*0.98,
    0.31,trackTop*0.96));
  if (p.era) addEra(P,width,halfL*0.48,roofY,p.eraRows || 2);
}

function addWarriorHullShell(P: ProfileBuilderPort, d: HullBuildDimensions): void {
  const { box,frustum }=KIT;
  const {width,length,halfL,roofY,trackTop}=d;
  // FV510 Warrior: tall but strongly chamfered troop hull, a long shallow
  // glacis and a near-vertical rear door.  A single full-height box erased
  // all three of those cues and hid the complete six-wheel suspension.
  P.add('hull',frustum(width*0.46,halfL*0.46,-halfL*0.94,width*0.39,halfL*0.34,-halfL*0.91,
    trackTop*0.93,roofY));
  P.add('hull',frustum(width*0.46,halfL*0.97,halfL*0.31,width*0.38,halfL*0.46,halfL*0.27,
    trackTop*0.72,roofY));
  P.add('hull',frustum(width*0.41,halfL*0.81,halfL*0.98,width*0.46,halfL*0.98,halfL*0.98,
    0.30,trackTop*0.78));
  P.add('hull',box(width*0.92,0.12,length*0.61),0,trackTop+0.17,-halfL*0.12);
  P.add('hullDetail',box(width*0.56,roofY*0.58,0.045),0,roofY*0.61,-halfL*0.985);
  P.add('hullDark',box(width*0.23,roofY*0.44,0.052),0,roofY*0.59,-halfL*0.995);
}

function addIfvHullShell(P: ProfileBuilderPort, d: HullBuildDimensions): void {
  const { box,frustum }=KIT;
  const {width,length,halfL,roofY,trackTop}=d;
  P.add('hull',box(width*0.86,roofY-trackTop,length*0.69),0,trackTop+(roofY-trackTop)/2,-halfL*0.12);
  P.add('hull',frustum(width*0.46,halfL*0.98,halfL*0.16,width*0.40,halfL*0.55,halfL*0.04,
    trackTop*0.82,roofY));
  P.add('hull',box(width*0.80,roofY*0.56,0.10),0,roofY*0.62,-halfL*0.96);
}

function addClassicHullShell(P: ProfileBuilderPort, d: HullBuildDimensions): void {
  const { box,frustum }=KIT;
  const {width,length,halfL,roofY,trackTop}=d;
  P.add('hull',box(width*0.88,roofY-trackTop,length*0.58),0,trackTop+(roofY-trackTop)/2,-halfL*0.18);
  P.add('hull',frustum(width*0.47,halfL*0.96,halfL*0.03,width*0.39,halfL*0.42,-halfL*0.02,
    trackTop,roofY));
  P.add('hull',frustum(width*0.39,halfL*0.78,halfL*0.98,width*0.47,halfL*0.98,halfL*0.98,
    0.30,trackTop));
}

function addCasemateHullShell(P: ProfileBuilderPort, p: ProfileConfig, d: HullBuildDimensions): void {
  const { box,frustum }=KIT;
  const {width,length,halfL,roofY,trackTop}=d;
  P.add('hull',box(width*0.88,roofY-trackTop,length*0.58),0,trackTop+(roofY-trackTop)/2,-halfL*0.16);
  P.add('hull',frustum(width*0.47,halfL*0.98,halfL*0.08,width*0.40,halfL*0.48,0,
    trackTop,Math.min(roofY,trackTop+0.42)));
  const cW=p.casemateWidth || width*0.72;
  const cH=p.casemateHeight || Math.max(0.62,roofY-trackTop+0.28);
  const cD=p.casemateDepth || length*0.48;
  P.add('hull',frustum(cW/2,cD*0.48,-cD*0.52,cW*0.44,cD*0.35,-cD*0.46,
    roofY-cH,roofY));
  if (p.casemateRoof) P.add('hullDetail',box(cW*0.82,0.035,cD*0.72),0,roofY+0.025,-cD*0.08);
}

function addWesternHullShell(P: ProfileBuilderPort, d: HullBuildDimensions): void {
  const { box,frustum }=KIT;
  const {width,length,halfL,roofY,trackTop}=d;
  P.add('hull',box(width*0.87,roofY-trackTop,length*0.64),0,trackTop+(roofY-trackTop)/2,-halfL*0.16);
  P.add('hull',frustum(width*0.47,halfL*0.97,halfL*0.06,width*0.41,halfL*0.42,0,
    trackTop,roofY));
  P.add('hull',frustum(width*0.40,halfL*0.77,halfL*0.98,width*0.47,halfL*0.98,halfL*0.98,
    0.34,trackTop));
}

function addHullShell(P: ProfileBuilderPort, p: ProfileConfig, d: HullBuildDimensions): void {
  if (d.style === 'merkava') addMerkavaHullShell(P,d);
  else if (d.style === 'soviet') addSovietHullShell(P,p,d);
  else if (d.style === 'warrior') addWarriorHullShell(P,d);
  else if (d.style === 'ifv') addIfvHullShell(P,d);
  else if (d.style === 'classic') addClassicHullShell(P,d);
  else if (d.style === 'casemate') addCasemateHullShell(P,p,d);
  else addWesternHullShell(P,d);
}

function addMerkavaDeckFurniture(P: ProfileBuilderPort, d: HullBuildDimensions): void {
  const { box }=KIT;
  const {width,length,halfL,roofY}=d;
  // Front-mounted powerpack: offset louvre bank, intake lip and the rear
  // troop/ammunition hatch that distinguish a Merkava hull in side view.
  P.add('hullDark',box(width*0.31,0.025,length*0.19),width*0.20,roofY+0.035,halfL*0.34);
  for (let i=0;i<7;i++) P.add('hullDetail',box(width*0.28,0.032,0.032),width*0.20,roofY+0.055,halfL*(0.48-i*0.052));
  P.add('hull',box(width*0.32,0.12,0.16),-width*0.18,roofY+0.06,halfL*0.23,-0.18,0,0);
  P.add('hullDark',box(width*0.34,roofY*0.38,0.025),0,roofY*0.64,-halfL*0.985);
  P.add('hullDetail',box(width*0.36,0.035,0.05),0,roofY*0.83,-halfL*0.995);
}

function addSovietDeckFurniture(P: ProfileBuilderPort, d: HullBuildDimensions): void {
  const { box,cylY,cylZ }=KIT;
  const {width,length,halfL,roofY}=d;
  // Circular driver hatch/periscopes, transverse engine grilles and the
  // familiar right-fender external fuel/stowage run.
  P.add('hull',cylY(0.25,0.25,0.045,16),0,roofY+0.03,halfL*0.27);
  for (const x of [-0.18,0,0.18]) P.add('hullDark',box(0.12,0.04,0.035),x,roofY+0.075,halfL*0.38);
  for (let i=0;i<6;i++) P.add('hullDetail',box(width*0.42,0.028,0.045),0,roofY+0.05,-halfL*(0.40+i*0.07));
  P.add('hull',box(0.34,0.18,length*0.30),width*0.40,roofY-0.07,-halfL*0.20);
  P.add('hullDark',cylZ(0.075,length*0.23,10),-width*0.39,roofY+0.09,-halfL*0.28,Math.PI/2,0,0);
}

function addWarriorDeckFurniture(P: ProfileBuilderPort, d: HullBuildDimensions): void {
  const { box,cylY }=KIT;
  const {width,length,halfL,roofY}=d;
  for (const side of [-1,1]) {
    P.add('hullDark',box(width*0.29,0.024,length*0.23),side*width*0.19,roofY+0.035,-halfL*0.51);
    for(let i=0;i<6;i++) P.add('hullDetail',box(width*0.26,0.025,0.030),side*width*0.19,roofY+0.052,-halfL*(0.37+i*0.065));
    P.add('hullDetail',box(0.18,0.30,0.10),side*width*0.36,roofY*0.70,halfL*0.74);
  }
  P.add('hull',cylY(0.26,0.26,0.045,8),-width*0.19,roofY+0.025,halfL*0.18);
  for(const x of [-0.72,-0.52,-0.32]) P.add('hullDark',box(0.12,0.035,0.035),x,roofY+0.075,halfL*0.34);
}

function addWesternDeckFurniture(P: ProfileBuilderPort, d: HullBuildDimensions): void {
  const { box,cylY }=KIT;
  const {width,length,halfL,roofY}=d;
  // Twin cooling banks, driver's hatch and rear exhaust louvres.
  for (const side of [-1,1]) {
    P.add('hullDark',box(width*0.27,0.025,length*0.16),side*width*0.20,roofY+0.035,-halfL*0.52);
    for (let i=0;i<4;i++) P.add('hullDetail',box(width*0.24,0.03,0.035),side*width*0.20,roofY+0.055,-halfL*(0.42+i*0.07));
  }
  P.add('hull',cylY(0.27,0.27,0.045,16),width*0.18,roofY+0.03,halfL*0.20);
  P.add('hullDark',box(width*0.54,Math.max(0.18,roofY*0.20),0.025),0,roofY*0.66,-halfL*0.995);
}

function addClassicDeckFurniture(P: ProfileBuilderPort, d: HullBuildDimensions): void {
  const { cylY }=KIT;
  P.add('hull',cylY(0.25,0.25,0.04,14),d.width*0.16,d.roofY+0.03,d.halfL*0.16);
}

function addHullDeckFurniture(P: ProfileBuilderPort, d: HullBuildDimensions): void {
  if (d.style === 'merkava') addMerkavaDeckFurniture(P,d);
  else if (d.style === 'soviet') addSovietDeckFurniture(P,d);
  else if (d.style === 'warrior') addWarriorDeckFurniture(P,d);
  else if (d.style === 'western' || d.style === 'ifv') addWesternDeckFurniture(P,d);
  else addClassicDeckFurniture(P,d);
}

function addHullServiceDetails(P: ProfileBuilderPort, p: ProfileConfig, d: HullBuildDimensions): void {
  const { cylZ,headlight,torus,towCable }=KIT;
  const {width,length,halfL,roofY,trackTop,style}=d;
  // Side-skirt panel fasteners and towing eyes give scale in every family.
  if (p.skirts !== false) for (const side of [-1,1]) for (let i=0;i<(p.skirtPanels || (style === 'ifv'?6:7));i++) {
    const z=length*0.37-i*(length*0.74/Math.max(1,(p.skirtPanels || (style === 'ifv'?6:7))-1));
    P.add('hullDark',cylZ(0.022,0.018,8),side*(width/2+0.035),p.skirtY ?? trackTop*0.78,z,0,side*Math.PI/2,0);
  }
  for (const side of [-1,1]) P.add('hullDetail',torus(0.09,0.018,10),side*width*0.27,0.48,halfL*0.94,Math.PI/2,0,0);
  headlight(P,-width*0.35,trackTop+0.10,halfL*0.88,-0.34,0.05);
  headlight(P,width*0.35,trackTop+0.10,halfL*0.88,-0.34,0.05);
  towCable(P,[[-width*0.34,roofY-0.15,halfL*0.72],[0,roofY-0.01,halfL*0.48],[width*0.34,roofY-0.15,halfL*0.72]]);
}

function addHullRunningGear(P: ProfileBuilderPort, p: ProfileConfig, d: HullBuildDimensions): void {
  const { buildRunningGear }=KIT;
  const {width,length,halfL,trackTop,trackW,style}=d;
  const wheelCount=p.wheels || (style === 'ifv' ? 6 : 7);
  const wheelR=p.wheelR || Math.min(0.40,length/(wheelCount*3.2));
  const wheelSpan=p.wheelSpan || length*0.74;
  const wheelZs=evenStations(wheelCount,wheelSpan,p.wheelBias || 0);
  const xc=width/2-trackW/2;
  buildRunningGear(P,{
    style:p.wheelStyle || 'rubber',wheelR,wheelW:Math.min(0.22,trackW*0.36),wheelY:p.wheelY || wheelR+0.09,xc,
    wheelZs,
    sprocket:{z:p.frontSprocket ? halfL*0.88 : -halfL*0.88,y:wheelR+0.10,r:wheelR*0.88},
    idler:{z:p.frontSprocket ? -halfL*0.88 : halfL*0.88,y:wheelR+0.08,r:wheelR*0.84},
    rollers:evenStations(Math.max(3,Math.floor(wheelCount/2)),wheelSpan*0.68).map((z)=>({z,y:trackTop*0.84,r:wheelR*0.23})),
    trackW,topY:trackTop*0.86,paintedEnds:true,coveredTop:p.coveredTop ?? (p.skirts !== false),arms:p.arms !== false,
  });
  if (p.skirts !== false) addSegmentedSkirts(P,width,p.skirtLength ?? length*0.86,
    p.skirtY ?? trackTop*0.72,p.skirtHeight ?? trackTop*0.60,p.skirtPanels || wheelCount);
}

function buildHull(P: ProfileBuilderPort, p: ProfileConfig): HullBuildResult {
  const { box,fenders }=KIT;
  const d=resolveHullDimensions(P,p);
  const {width,length,halfL,roofY,trackTop,innerW,lowerH}=d;

  P.add('hull',box(innerW,lowerH,length*0.91),0,0.22+lowerH/2,0);
  fenders(P,innerW/2,width/2+0.02,Math.min(roofY-0.16,trackTop+0.25),-halfL*0.96,halfL*0.94,0.025);
  addHullShell(P,p,d);

  P.add('hull',box(width*0.82,Math.max(0.30,roofY-trackTop),0.10),0,trackTop+(roofY-trackTop)/2,-halfL*0.96);
  P.add('hullDark',box(width*0.49,0.025,length*0.18),0,roofY+0.025,-halfL*0.66);
  for (let i=0;i<4;i++) P.add('hullDetail',box(width*0.46,0.025,0.045),0,roofY+0.04,-halfL*(0.78-i*0.075));
  addHullDeckFurniture(P,d);
  addHullServiceDetails(P,p,d);
  addHullRunningGear(P,p,d);
  return {width,length,halfL,roofY,trackTop};
}

function westernWedge(P: ProfileBuilderPort, p: ProfileConfig): void {
  const { box,frustum,slab }=KIT;
  const tw=p.turretWidth/2, h=p.turretHeight, front=p.turretFront, rear=p.turretRear;
  P.add('turret',frustum(tw*0.96,front*0.50,rear,tw*0.83,front*0.30,rear*0.94,0.02,h));
  const inner=Math.max(0.13,tw*0.14);
  P.add('turret',slab(
    [inner,0.02,front],[tw,0.02,front*0.42],[tw,0.02,front*0.10],[inner,0.02,front*0.70],
    [inner,h,front*0.58],[tw*0.86,h,front*0.05],[tw*0.86,h,-front*0.15],[inner,h,front*0.34]));
  P.add('turret',slab(
    [-tw,0.02,front*0.42],[-inner,0.02,front],[-inner,0.02,front*0.70],[-tw,0.02,front*0.10],
    [-tw*0.86,h,front*0.05],[-inner,h,front*0.58],[-inner,h,front*0.34],[-tw*0.86,h,-front*0.15]));
  P.add('turret',box(tw*1.75,h*0.72,Math.abs(rear)*0.58),0,h*0.39,rear*0.82);
}

// Abrams-family welded turret: broad, low, almost rectangular bustle with
// distinct swept cheeks. The generic Leopard arrow wedge made every M1 read
// like a narrowed Leopard 2 and was especially obvious from above.
function abramsTurret(P: ProfileBuilderPort, p: ProfileConfig): void {
  const { box,frustum,slab }=KIT;
  const tw=p.turretWidth/2,h=p.turretHeight,f=p.turretFront,r=p.turretRear;
  P.add('turret',frustum(tw*0.98,f*0.52,r,tw*0.91,f*0.36,r*0.96,0,h));
  const slot=Math.max(0.22,tw*0.18);
  for (const side of [-1,1]) {
    const a=side*slot,b=side*tw;
    P.add('turret',slab(
      [a,0.03,f],[b,0.03,f*0.35],[b,0.03,-0.38],[a,0.03,f*0.62],
      [a,h*0.88,f*0.54],[b*0.91,h*0.78,f*0.05],[b*0.94,h*0.92,-0.58],[a,h,f*0.30]));
    P.add('turret',box(tw*0.18,h*0.68,Math.abs(r)*0.68),side*tw*0.89,h*0.43,r*0.67);
  }
  P.add('turret',box(tw*1.82,h*0.77,Math.abs(r)*0.72),0,h*0.43,r*0.72);
  P.add('turretDark',box(tw*1.58,0.045,Math.abs(r)*0.48),0,h*0.82,r*0.77);
  // Three blow-off panel bays and the external bustle basket/side rails.
  for (let i=0;i<3;i++) {
    const x=(i-1)*tw*0.48;
    P.add('turret',box(tw*0.40,0.045,Math.abs(r)*0.34),x,h+0.025,r*0.63);
    P.add('turretDark',box(0.025,0.055,Math.abs(r)*0.32),x+tw*0.20,h+0.055,r*0.63);
  }
  const rackZ=r-0.30;
  P.add('turretDetail',box(tw*1.94,0.035,0.035),0,h*0.64,rackZ);
  P.add('turretDetail',box(tw*1.94,0.035,0.035),0,0.14,rackZ);
  for(let i=0;i<10;i++) P.add('turretDetail',box(0.025,h*0.48,0.025),-tw*0.86+i*(tw*1.72/9),h*0.39,rackZ);
}

function sovietTurret(P: ProfileBuilderPort, p: ProfileConfig): void {
  const { lathe,box }=KIT;
  const r=p.turretWidth/2, h=p.turretHeight;
  P.add('turret',lathe([[r*0.86,0],[r,0.12],[r*0.94,h*0.48],[r*0.70,h*0.86],[r*0.40,h],[0.02,h]],28,p.turretDepth/(p.turretWidth||1)));
  if (p.bustle) P.add('turret',box(r*1.52,h*0.62,p.bustle),0,h*0.40,-p.turretDepth*0.47-p.bustle*0.32);
  if (p.era) for (const side of [-1,1]) for (let i=0;i<4;i++) {
    P.add('turretDetail',box(0.23,0.12,0.16),side*(0.25+i*0.22),h*0.54,p.turretFront*0.70-i*0.09,0,side*0.12,side*0.05);
  }
}

function merkavaTurret(P: ProfileBuilderPort, p: ProfileConfig): void {
  const { box,cylY,slab }=KIT;
  const tw=p.turretWidth/2,h=p.turretHeight,f=p.turretFront,r=p.turretRear;
  const inner=Math.max(0.11,tw*0.13);
  P.add('turret',slab(
    [inner,0.02,f],[tw,0.02,f*0.18],[tw*0.90,0.02,r],[inner,0.02,r*1.08],
    [inner,h,f*0.55],[tw*0.72,h,-0.02],[tw*0.66,h,r*0.90],[inner,h,r*0.94]));
  P.add('turret',slab(
    [-tw,0.02,f*0.18],[-inner,0.02,f],[-inner,0.02,r*1.08],[-tw*0.90,0.02,r],
    [-tw*0.72,h,-0.02],[-inner,h,f*0.55],[-inner,h,r*0.94],[-tw*0.66,h,r*0.90]));
  P.add('turret',box(tw*1.46,h*0.56,Math.abs(r)*0.45),0,h*0.32,r*0.92);
  const rackZ=r-0.36;
  P.add('turretDetail',box(tw*1.60,0.035,0.035),0,h*0.52,rackZ);
  P.add('turretDetail',box(tw*1.60,0.035,0.035),0,0.12,rackZ);
  for(let i=0;i<8;i++) P.add('turretDetail',box(0.025,h*0.40,0.025),-tw*0.72+i*(tw*1.44/7),h*0.32,rackZ);
  // Ball-and-chain curtain beneath the bustle: a signature Merkava rear
  // silhouette. Short alternating drops keep the curtain irregular.
  for(let i=0;i<11;i++) {
    const x=-tw*0.70+i*(tw*1.40/10);
    const drop=0.20+(i%3)*0.035;
    P.add('turretDark',box(0.018,drop,0.018),x,-drop*0.50,r-0.28);
    P.add('turretDark',cylY(0.035,0.035,0.04,8),x,-drop-0.01,r-0.28);
  }
}

function castTurret(P: ProfileBuilderPort, p: ProfileConfig): void {
  const { lathe,frustum,box }=KIT;
  const tw=p.turretWidth/2,h=p.turretHeight;
  const f=p.turretFront ?? p.turretDepth*0.42;
  const r=p.turretRear ?? -p.turretDepth*0.58;
  // Patton/Centurion castings are low, rounded gun shields flowing into a
  // separate rear bustle—not tall polygonal prisms. A forward cast dome
  // supplies the curved cheeks; the tapered bustle supplies the asymmetric
  // side/top profile without stretching the dome into a giant pyramid.
  const domeR=tw*0.88;
  const domeDepth=Math.min(f*1.02,Math.abs(r)*0.58);
  P.add('turret',lathe([
    [domeR*0.70,0],[domeR*0.94,h*0.12],[domeR,h*0.30],
    [domeR*0.88,h*0.60],[domeR*0.62,h*0.84],[domeR*0.28,h*0.98],[0.02,h],
  ],32,domeDepth/Math.max(domeR,0.01)),0,0,f-domeDepth);
  P.add('turret',frustum(tw*0.82,-0.20,r,tw*0.62,-0.30,r*0.94,h*0.10,h*0.76));
  P.add('turret',box(tw*1.16,0.050,Math.abs(r)*0.54),0,h*0.78,r*0.54);
  const rackZ=r-0.22;
  P.add('turretDetail',box(tw*1.45,0.032,0.032),0,h*0.54,rackZ);
  P.add('turretDetail',box(tw*1.45,0.032,0.032),0,0.16,rackZ);
  for(let i=0;i<7;i++) P.add('turretDetail',box(0.022,h*0.34,0.022),-tw*0.62+i*(tw*1.24/6),h*0.34,rackZ);
}

function ifvTurret(P: ProfileBuilderPort, p: ProfileConfig): void {
  const { box,polyTurret }=KIT;
  const tw=p.turretWidth/2,h=p.turretHeight,f=p.turretFront,r=p.turretRear;
  P.add('turret',polyTurret([
    [-tw*0.30,f],[tw*0.30,f],[tw*0.92,f*0.54],[tw,f*0.02],
    [tw*0.76,r],[-tw*0.76,r],[-tw,f*0.02],[-tw*0.92,f*0.54],
  ],h,1.02,0.86));
  P.add('turret',box(tw*0.70,h*0.56,0.18),0,h*0.46,f*0.88);
  P.add('turretDark',box(tw*0.42,h*0.30,0.04),tw*0.36,h*0.60,f+0.025);
  P.add('turret',KIT.cylY(tw*0.22,tw*0.22,0.045,12),-tw*0.30,h+0.02,-0.12);
  P.add('turret',KIT.cylY(tw*0.20,tw*0.20,0.045,12),tw*0.31,h+0.02,-0.18);
  P.add('turretDetail',box(tw*1.34,0.035,0.035),0,h*0.42,r-0.16);
  for(let i=0;i<5;i++) P.add('turretDetail',box(0.025,h*0.30,0.025),-tw*0.55+i*(tw*1.10/4),h*0.30,r-0.16);
}

function addTurretShell(P: ProfileBuilderPort, p: ProfileConfig): void {
  if (p.turret === 'casemate') {
    // The armor/simulation rig still supplies a gun pitch group, but there is
    // no yawing turret shell. The hull superstructure is built above.
  } else if (p.turret === 'abrams') abramsTurret(P,p);
  else if (p.turret === 'soviet') sovietTurret(P,p);
  else if (p.turret === 'merkava') merkavaTurret(P,p);
  else if (p.turret === 'cast') castTurret(P,p);
  else if (p.turret === 'ifv') ifvTurret(P,p);
  else westernWedge(P,p);
}

function addTurretCrewStations(P: ProfileBuilderPort, p: ProfileConfig): void {
  const { cylY,cupola,periscope }=KIT;
  const h=p.turretHeight;
  if (p.turret !== 'ifv' && p.turret !== 'casemate') {
    cupola(P,'turret',p.commanderX ?? p.turretWidth*0.20,h,p.commanderZ ?? -p.turretDepth*0.22,
      p.cupolaR ?? Math.min(0.24,p.turretWidth*0.09),p.cupolaH ?? 0.10,p.cupolaPeriscopes ?? 6);
    P.add('turret',cylY(0.19,0.19,0.035,14),p.loaderX ?? -p.turretWidth*0.20,h+0.02,-p.turretDepth*0.18);
  }
  if (p.turret !== 'casemate') periscope(P,'turretDetail',p.sightX ?? p.turretWidth*0.20,h+0.06,p.turretFront*0.28);
}

function addPanoramicSight(P: ProfileBuilderPort, p: ProfileConfig): void {
  if (!p.pano) return;
  const { box,cylY }=KIT;
  const h=p.turretHeight;
  P.add('turretDetail',box(0.16,0.19,0.16),p.panoX ?? 0.32,h+0.10,-p.turretDepth*0.20);
  P.add('turretDark',cylY(0.12,0.12,0.17,12),p.panoX ?? 0.32,h+0.27,-p.turretDepth*0.20);
}

function addWesternTurretFurniture(P: ProfileBuilderPort, p: ProfileConfig): void {
  if (p.turret !== 'western') return;
  const { box }=KIT;
  const h=p.turretHeight;
  // Recessed primary sight on the right cheek and a rear mesh basket make
  // Leopard/Type-90 style turrets read as authored armor, not a plain box.
  P.add('turretDark',box(0.34,0.18,0.035),p.turretWidth*0.23,h*0.56,p.turretFront*0.54);
  P.add('turretGlass',box(0.24,0.10,0.018),p.turretWidth*0.23,h*0.56,p.turretFront*0.57);
  P.add('turretDetail',box(p.turretWidth*0.74,0.035,0.035),0,h*0.58,p.turretRear-0.22);
  P.add('turretDetail',box(p.turretWidth*0.74,0.035,0.035),0,0.12,p.turretRear-0.22);
  for(let i=0;i<8;i++) P.add('turretDetail',box(0.025,h*0.44,0.025),-p.turretWidth*0.32+i*(p.turretWidth*0.64/7),h*0.35,p.turretRear-0.22);
}

function addTurretAccessories(P: ProfileBuilderPort, p: ProfileConfig): void {
  const { box,pintleMG,smokeCluster }=KIT;
  const h=p.turretHeight;
  if (p.smoke !== false && p.turret !== 'casemate') {
    smokeCluster(P,p.turretWidth*0.43,h*0.52,0,Math.min(6,p.smokeCount || 4),1.12,0.55);
    smokeCluster(P,-p.turretWidth*0.43,h*0.52,0,Math.min(6,p.smokeCount || 4),-1.12,0.55);
  }
  if (p.mg) pintleMG(P,p.commanderX ?? p.turretWidth*0.20,h+0.08,-p.turretDepth*0.32,p.mg === 'heavy');
  if (p.antennas !== false && p.turret !== 'casemate') for (const side of [-1,1]) {
    P.add('turretDetail',box(0.022,p.antennaHeight || 0.48,0.022),side*p.turretWidth*0.36,h+0.24,p.turretRear*0.78,0,0,side*0.08);
  }
}

function addMainGun(P: ProfileBuilderPort, p: ProfileConfig): void {
  const { box,buildGun,cylZ }=KIT;
  const gunLength=p.gunLength || P.spec.armor.gunBarrel.lengthM;
  const gunRadius=p.gunRadius || Math.max(0.05,P.spec.armor.gunBarrel.radiusM*0.82);
  P.addGunExtra(box(p.mantletWidth || 0.48,p.mantletHeight || 0.44,0.24),0,0.01,p.turretFront*0.62);
  P.addGunExtra(cylZ(Math.max(0.10,P.spec.armor.gunBarrel.radiusM*1.55),0.28,14),0,0,p.turretFront*0.82);
  buildGun(P,{
    len:gunLength,
    r:gunRadius,
    // evacRatio: buildGun's 1.62 default disappears INSIDE a thermal sleeve
    // (r*1.22) — sleeved tubes need the bulge proud of the sleeve to read.
    sleeve:p.sleeve !== false,evac:Object.hasOwn(p,'evac') ? p.evac : 0.55,
    evacR:p.evacR ?? (p.sleeve !== false ? 1.9 : 1.62),
    collar:true,baseR:Math.max(0.12,P.spec.armor.gunBarrel.radiusM*1.7),
  });
  // §B3.1 MUZZLE BORE — OPT-IN per profile (p.muzzleBore true|config);
  // absent = byte-identical build (shared-helper law).
  if (p.muzzleBore) muzzleBore(P,{
    len:gunLength,
    r:gunRadius,
    ...(typeof p.muzzleBore === 'object' ? p.muzzleBore : null),
  });
}

function buildTurretAndGun(P: ProfileBuilderPort, p: ProfileConfig): void {
  addTurretShell(P,p);
  addTurretCrewStations(P,p);
  addPanoramicSight(P,p);
  addWesternTurretFurniture(P,p);
  addTurretAccessories(P,p);
  addMainGun(P,p);
  P.topY=p.turretHeight+(p.pano?0.46:0.25);
}

// §B3.1 addendum MUZZLE BORE (owner 2026-08-06, banked 32a6946; MANDATORY
// MECHANISM per the leclerc_s2 landing, banked 3fca39b): no gun ends in a solid
// capped tip — every muzzle face carries an annular rim + a near-black bore
// disc recessed inside the rim mouth. MECHANISM = SHADOW-NAMED RENDER
// FURNITURE (§C), the misc.ts muzzleBore() reference pattern: bucket-based
// rims grow the gun AABB ~3cm and RE-FRAME the turret-row cameras (-6.2
// measured on leclerc_s2; also re-binned gate z-columns here — m46/m47 hull
// -0.5/-0.3 measured before the rework). /shadow/i-named meshes render in
// every game/critic view but are excluded from every measurement mask AND
// the visible-box framing recipes — mask/frame-neutral BY CONSTRUCTION, and
// the rim sits honestly proud of the old solid cap (which would otherwise
// occlude a recessed disc — the kv2 r9/r10 "blank bore face" lesson).
// Dark torus rim at tube radius + mats.shadow disc at 0.62x recessed ~2cm
// inside the rim mouth; parented to P.gunG (elevation-correct).
// ADDITIVE + OPT-IN ONLY: nothing reaches this without a caller asking.
//
// Modes:
//   muzzleBore(P,{len,r,brake})  buildGun-cfg mirror — tip plane derived
//     from buildGun's face table (plain tube len-0.02; brake exits: single
//     +0.02, double +0.00, discs +0.005).
//   muzzleBore(P,{z,r,...})      explicit face plane for hand-authored
//     tubes (x/y for offset bores). MG muzzles do NOT take the ring — the
//     law gives them pinhole-class dark tips (see muzzleTipDot).
export function muzzleBore(builder: RuntimeValue, o: MuzzleBoreOptions = {}): void {
  const P = requireProfileBuilder(builder);
  const { cylZ, torus, xform } = KIT;
  const r = o.r ?? Math.max(0.05, P.spec.armor.gunBarrel.radiusM * 0.82);
  const len = o.len ?? P.muzzleZ;
  const zTip = o.z ?? (o.brake === 'double' ? len
    : o.brake === 'discs' ? len + 0.005
    : o.brake ? len + 0.02
    : len - 0.02);
  const x = o.x ?? 0, y = o.y ?? 0;
  // KIT.torus lies flat — rotate rx PI/2 for a vertical ring about the bore
  const ring = new THREE.Mesh(
    xform(torus(r * 0.82, r * 0.18, o.seg ?? 16), 0, 0, 0, Math.PI / 2, 0, 0),
    P.mats.dark);
  ring.name = 'muzzleBoreShadowRim';
  ring.position.set(x, y, zTip + 0.016);
  const disc = new THREE.Mesh(cylZ(o.boreR ?? r * 0.62, 0.012, o.seg ?? 14), P.mats.shadow);
  disc.name = 'muzzleBoreShadowDisc';
  disc.position.set(x, y, zTip + 0.006);
  // parent choice for hull-frame guns (casemate class: tubes authored in
  // hull buckets at world coords) — default stays the elevating gun group.
  const parent = o.parent === 'hullG' ? P.hullG : o.parent === 'turretG' ? P.turretG : P.gunG;
  for (const m of [ring, disc]) {
    m.castShadow = false;
    m.receiveShadow = true;
    parent.add(m);
    P.disposables.push(m.geometry);
  }
}

// §C.1 winding guard (orientedSlab class — the misc.ts device, hoisted here
// for the fleet sweep so every family file can bind it): KIT.slab builds its
// six faces for ONE ring handedness — corners in plan order (-x,+z),(+x,+z),
// (+x,-z),(-x,-z), bottom then top. A mirrored call (x *= -1 without
// re-ordering) hands it the OPPOSITE orientation: all six faces come out
// INWARD and the solid is backface-culled in every FrontSide render (game,
// critic, standard-check truth renders) while staying fully visible to the
// gate's DoubleSide masks — the §C MISSING-SIDE class. This wrapper measures
// face outwardness about the corner centroid and re-orients reversed rings
// (b0,b3,b2,b1 / t0,t3,t2,t1) before building: identical solid, outward
// faces, mask-neutral by construction (only the position-buffer ORDER
// changes on repaired slabs — flipped graduates take the graduate-change
// candidate flow). Mixed rings (3-5 outward) pass through untouched —
// per-face adjudication stays with the owning file (§C.1).
export function orientedSlab(
  ...points: readonly (readonly number[])[]
): THREE.BufferGeometry {
  if (points.length !== 8 || points.some((point) => point.length < 3)) {
    throw new TypeError('orientedSlab requires eight 3D corner points');
  }
  const [b0, b1, b2, b3, t0, t1, t2, t3] = points;
  const c8 = [b0, b1, b2, b3, t0, t1, t2, t3];
  const cen = [0, 1, 2].map((k) => c8.reduce((sum, point) => sum + point[k], 0) / 8);
  const sub = (a: readonly number[], b: readonly number[]): Vec3Tuple =>
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a: Vec3Tuple, b: Vec3Tuple): Vec3Tuple =>
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: Vec3Tuple, b: Vec3Tuple): number =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  let outward = 0;
  for (const f of [[b0, b1, t1, t0], [b1, b2, t2, t1], [b2, b3, t3, t2],
    [b3, b0, t0, t3], [t0, t1, t2, t3], [b3, b2, b1, b0]]) {
    const n = cross(sub(f[1], f[0]), sub(f[2], f[0]));
    const fc = [0, 1, 2].map((k) => (f[0][k] + f[1][k] + f[2][k] + f[3][k]) / 4);
    if (dot(n, sub(fc, cen)) > 0) outward++;
  }
  return outward >= 3
    ? KIT.slab(b0, b1, b2, b3, t0, t1, t2, t3)
    : KIT.slab(b0, b3, b2, b1, t0, t3, t2, t1);
}

// sealed check 2026-09-13: a hexahedron whose two rings twist against each
// other (the CV90 and Type 89 bow shoulders) is not a convex slab — some of
// its six quads face inward whichever ring order is chosen, so orientedSlab's
// mixed-ring rule leaves them and the camera looks into the shoulder. The
// convex hull of the same eight corners is closed and outward by construction
// (it fills the twist with a real edge instead of a warped quad).
export function convexSlab(
  ...points: readonly (readonly number[])[]
): THREE.BufferGeometry {
  if (points.length !== 8 || points.some((point) => point.length < 3)) {
    throw new TypeError('convexSlab requires eight 3D corner points');
  }
  const geometry = new ConvexGeometry(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
  const position = geometry.getAttribute('position');
  const uv: number[] = [];
  for (let i = 0; i < position.count; i++) uv.push(position.getX(i), position.getZ(i));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}

// MG-scale companion (§B3.1: "M2/NSVT get pinhole-class dark tips, not
// drilled geometry"): ONE tiny mats.shadow disc on the muzzle of a small-
// arms tube. Shadow-named for the same mask/framing neutrality. parent =
// the P group the MG lives in ('turretG'|'hullG'|'gunG', default turretG);
// pos is that group's frame; rx/ry aim the disc with the tube.
export function muzzleTipDot(
  builder: RuntimeValue,
  x: number,
  y: number,
  z: number,
  r = 0.012,
  o: MuzzleTipOptions = {},
): void {
  const P = requireProfileBuilder(builder);
  const { cylZ, xform } = KIT;
  const dot = new THREE.Mesh(
    xform(cylZ(r, 0.006, 8), 0, 0, 0, o.rx ?? 0, o.ry ?? 0, o.rz ?? 0), P.mats.shadow);
  dot.name = 'muzzleTipShadowDot';
  dot.position.set(x, y, z);
  dot.castShadow = false;
  dot.receiveShadow = true;
  (o.parent === 'hullG' ? P.hullG : o.parent === 'gunG' ? P.gunG : P.turretG).add(dot);
  P.disposables.push(dot.geometry);
}

export function buildProfile(builder: RuntimeValue, profile: RuntimeValue): void {
  const P = requireProfileBuilder(builder);
  const p = requireProfileConfig(profile);
  const hull=buildHull(P,p);
  // Recovered roster rows inherit balance data from a nearby vehicle, which
  // includes that donor's articulation anchors. A Pershing inheriting a
  // Sherman ring or an ISU inheriting a Sturmtiger trunnion is exactly how
  // detached turrets and floating cannons were produced. Seat every profiled
  // visual from its own generated roof/superstructure instead.
  if (p.turret === 'casemate') {
    const casemateH=p.casemateHeight || Math.max(0.62,hull.roofY-hull.trackTop+0.28);
    P.turretG.position.set(
      p.turretPivotX || 0,
      p.gunMountY ?? hull.roofY-casemateH*0.38,
      p.gunMountZ ?? (p.casemateDepth || hull.length*0.48)*0.22,
    );
    P.gunG.position.set(0,0,0);
  } else {
    P.turretG.position.set(
      p.turretPivotX || 0,
      p.turretPivotY ?? hull.roofY,
      p.turretPivotZ ?? -hull.length*0.04,
    );
    P.gunG.position.set(
      p.gunX || 0,
      p.gunY ?? p.turretHeight*0.43,
      p.gunZ || 0,
    );
  }
  buildTurretAndGun(P,p);
  P.decal('turret','number',P.spec.visual.number || '',0.25,[p.turretWidth/2*0.97,p.turretHeight*0.40,-p.turretDepth*0.16],Math.PI/2);
  if (p.rearDoor) {
    const { box }=KIT;
    P.add('hullDetail',box(hull.width*0.38,hull.roofY*0.48,0.035),0,hull.roofY*0.62,-hull.halfL*0.975);
  }
}

/**
 * Donor mechanism: start from the canonical family builder and let the
 * owning family module apply its own kit deltas via `profile.kit(P, p)`.
 * (The old central variantKit switch is dissolved into the family modules.)
 */
export function buildDonorVariant(builder: RuntimeValue, profile: RuntimeValue): void {
  const P = requireProfileBuilder(builder);
  const p = requireDonorProfileConfig(profile);
  KIT.buildCanonical(P, p.base);
  if (p.kit) p.kit(P, p);
}

function isMudguardBuilder(value: RuntimeValue): value is MudguardBuilderPort {
  return isRecord(value) && value.hullG instanceof THREE.Group
    && typeof value.add === 'function' && typeof value.addMudguard === 'function';
}

function requireMudguardBuilder(value: RuntimeValue): MudguardBuilderPort {
  if (!isMudguardBuilder(value)) {
    throw new TypeError('shared mudguard builder is missing add/addMudguard/hullG');
  }
  return value;
}

/**
 * Closed, profile-driven mudguard panel. The visible outline lives in the
 * local Y/Z plane and is extruded across local X, so a single primitive can
 * form a long side guard, a short fender return, or a transverse end flap.
 * The default outline has clipped lower corners and a subtle center crown;
 * callers can provide a normalized [z,y] polygon for family-specific shapes.
 */
function shapedMudguardGeometry(options: ShapedMudguardOptions): THREE.BufferGeometry {
  if (!(options.length && options.height)) {
    throw new Error('shared shaped mudguard geometry requires positive length and height');
  }
  const length = Math.max(0.04, options.length);
  const height = Math.max(0.04, options.height);
  const thickness = Math.max(0.012, options.thickness ?? 0.035);
  const frontCut = Math.max(0, Math.min(height * 0.45, options.frontCut ?? height * 0.10));
  const rearCut = Math.max(0, Math.min(height * 0.45, options.rearCut ?? height * 0.06));
  const crown = Math.max(-height * 0.18, Math.min(height * 0.18, options.crown ?? height * 0.025));
  const rake = Math.max(-height * 0.35, Math.min(height * 0.35, options.rake ?? 0));
  const outline = options.profile?.length && options.profile.length >= 3
    ? options.profile.map(([z, y]) => [z * length, y * height] as const)
    : [
      [-length / 2, height / 2] as const,
      [0, height / 2 + crown] as const,
      [length / 2, height / 2 - rake] as const,
      [length / 2, -height / 2 + frontCut] as const,
      [length * 0.36, -height / 2] as const,
      [-length * 0.38, -height / 2] as const,
      [-length / 2, -height / 2 + rearCut] as const,
    ];
  const shape = new THREE.Shape();
  shape.moveTo(outline[0][0], outline[0][1]);
  for (let i = 1; i < outline.length; i++) shape.lineTo(outline[i][0], outline[i][1]);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    steps: 1,
    curveSegments: 1,
  });
  // ExtrudeGeometry grows along +Z. Rotate that axis onto local X and center
  // the thickness about the origin; the profile's shape-X becomes local -Z.
  geometry.rotateY(Math.PI / 2);
  geometry.translate(-thickness / 2, 0, 0);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.userData = {
    ...(geometry.userData || {}),
    designFamily: 'cot-shaped-mudguard-v1',
    outlinePoints: outline.length,
    closedProfile: true,
  };
  return geometry;
}

function addShapedMudguard(builder: RuntimeValue, options: ShapedMudguardOptions): void {
  const P = requireMudguardBuilder(builder);
  // An unspecified/detail-bucket mudguard is exterior sheet steel, not a
  // neutral gray fitting. Keep rubber and wood explicit; route every painted
  // guard through the camouflaged hull material even when an older caller
  // supplied the generic hullDetail bucket.
  const material = options.material ?? (options.bucket === 'hullRubber' ? 'rubber'
    : options.bucket === 'hullWood' ? 'wood-stained' : 'painted-steel');
  const bucket = material === 'painted-steel' ? 'hull'
    : material === 'wood-stained' ? 'hullWood' : 'hullRubber';
  const rotation = options.rotation ?? [0, 0, 0];
  const geometry = options.geometry ?? shapedMudguardGeometry(options);
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  const size = bounds ? bounds.getSize(new THREE.Vector3()) : new THREE.Vector3();
  const length = options.length ?? Math.max(size.x, size.z);
  const height = options.height ?? size.y;
  const thickness = options.thickness ?? Math.max(0.012, Math.min(
    ...[size.x, size.y, size.z].filter((dimension) => dimension > 0.001),
  ));
  geometry.userData = {
    ...(geometry.userData || {}),
    designFamily: 'cot-shaped-mudguard-v1',
    closedProfile: true,
    customFamilyGeometry: Boolean(options.geometry),
  };
  const register = options.hang && P.hangMudguard ? P.hangMudguard.bind(P) : P.addMudguard.bind(P);
  register(options.label, bucket, geometry,
    options.x, options.y, options.z, rotation[0], rotation[1], rotation[2]);

  // A narrow painted hanger at the upper edge makes the support relationship
  // visible and gives the seating audit a real connected island. It remains
  // hull furniture rather than rubber, even when the hanging panel is rubber.
  const attachedSupport = options.support ?? !options.geometry;
  if (attachedSupport) {
    const supportY = options.y + height / 2 - Math.max(0.012, height * 0.035);
    P.add(options.supportSlot ?? 'hull', KIT.box(thickness * 1.45, Math.max(0.035, height * 0.08), length * 0.94),
      options.x, supportY, options.z, rotation[0], rotation[1], rotation[2]);
  }

  const receipts = Array.isArray(P.hullG.userData.sharedMudguards)
    ? P.hullG.userData.sharedMudguards as SharedMudguardReceipt[] : [];
  receipts.push({
    label: options.label,
    designFamily: 'cot-shaped-mudguard-v1',
    material,
    bucket,
    x: options.x,
    y: options.y,
    z: options.z,
    thicknessM: thickness,
    lengthM: length,
    heightM: height,
    outlinePoints: geometry.userData.outlinePoints,
    customFamilyGeometry: Boolean(options.geometry),
    attachedSupport,
  });
  P.hullG.userData.sharedMudguards = receipts;
}

export const MUDGUARDS = {
  geometry: shapedMudguardGeometry,
  add: addShapedMudguard,
};

// ===========================================================================
// KIT.fittings — STANDARD DECORATION FITTINGS (kit-fittings round, 2026-08-03)
// ===========================================================================
// Owner directive (BUILD-STANDARD §B3): builders CALL these instead of
// hand-authoring roof MGs / stowage per tank. Everything below is ADDITIVE —
// nothing above this banner changed (graduates hash on the factory chain;
// tools/tmp-hashgeo.mjs proves byte-identity).
//
// CONTRACT (every builder in KIT.fittings):
//  * Returns a THREE.Group. EVERY mesh inside carries
//    `userData.fitting = '<type>'`; the group itself carries the same marker
//    plus `userData.fittingRoot = true` (one root per fitting instance —
//    tools/tank-standard-check.mjs v2 censuses these markers).
//  * DETERMINISTIC: no Math.random anywhere — jitter comes from `opts.seed`
//    (default 1) through a local mulberry32. Same opts => byte-identical
//    geometry.
//  * MATERIAL SLOTS: callers pass their family material set as `opts.mats`
//    (normally just `P.mats`). Builders pick slots by the createTankMaterials
//    keys (dark / detail / canvasCloth / wood / spareTrack / glass / hull /
//    barrel / rubber) and fall back to `mats.dark`. A neutral white vertex-
//    color attribute is baked into every merged geometry so the camo slots
//    (hull/barrel, vertexColors:true) never render black.
//  * AABB FRAMING (BUILD-STANDARD §C): fittings must never change the model
//    AABB. The CALLER anchors the group so its whole envelope stays INSIDE
//    the hull/turret AABB; the as-built local envelope is stamped on
//    `group.userData.aabb = {min:[x,y,z], max:[x,y,z]}` for containment
//    checks (standard-check's fixture mode asserts it matches the meshes).
//  * WINDING: geometry is composed exclusively from canonical three.js
//    primitives (box/cyl/sphere/torus/lathe/tube) — never hand-wound slabs —
//    so top-view backface culling can't eat a fitting. standard-check's
//    fixture mode renders each fitting top-down with FrontSide materials and
//    asserts non-zero coverage.
//  * MG PHYSICS (banked law): pintleMG builds a receiver MASS (never a
//    stick), a connected feed and engineered cradle, plus a barrel that can
//    break the roofline. The complete weapon and ammunition path always use
//    neutral gunmetal. `tone` changes only the roof bearing/shield support so
//    host camouflage can never turn the gun into a miniature green/tan prop.
//    Pintle silhouette allowance stays within the ≤0.4 gate-pt law when the
//    caller keeps the envelope inside certified bins.
//  * Shadows: castShadow/receiveShadow default true (fittings replace
//    bucket-authored greebles which cast); pass `shadows:false` to opt out.
//
// Distinct from the legacy P-bucket helpers (KIT.pintleMG / KIT.towCable /
// KIT.stowage — those write into merged material buckets and stay for the
// already-graduated call sites): FITTINGS functions return marker-carrying
// groups, which is what the §B3 census machine-checks.
//
// Profile usage:
//   import { KIT, FITTINGS } from './kit.ts';
//   const mg = FITTINGS.pintleMG({ mats: P.mats, cls: 'm2', tone: 'two-tone' });
//   mg.position.set(0.62, roofY, -0.85);     // anchor INSIDE the turret AABB
//   P.turretG.add(mg);
function fitRng(seed: number): () => number {
  let a = (seed | 0) ^ 0x2c9277b5;
  return function () {
    a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// Per-fitting part collector with P.add ergonomics, keyed by MATERIAL SLOT.
function fitParts(): FittingParts {
  const bySlot: Record<string, THREE.BufferGeometry[]> = {};
  return {
    bySlot,
    add(slot: string, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0,
      rx = 0, ry = 0, rz = 0, s: GeometryScale = 1): void {
      (bySlot[slot] || (bySlot[slot] = [])).push(
        transformGeometry(geo, x, y, z, rx, ry, rz, s),
      );
    },
  };
}

function isMaterial(value: RuntimeValue): value is THREE.Material {
  return isRecord(value) && value.isMaterial === true;
}

/** The material slots a fitting part may name: the vehicle material keys plus the machine gun's ammunition slots. */
const FITTING_MATERIAL_SLOTS: ReadonlySet<string> = new Set([
  'hull', 'barrel', 'detail', 'dark', 'shadow', 'glass', 'rubber', 'rubberCavity', 'wheels', 'wheelsRecessed',
  'trackLink', 'spareTrack', 'spareLink', 'canvasCloth', 'canvasPale', 'wood', 'bark', 'burnt',
  'gunmetalAmmo', MG_AMMO_CAN_SLOT, MG_CARTRIDGE_SLOT,
]);

/** Fittings that are weapons (fleet-weapons lane, 2026-10-09): their bare steel is weapon steel, their cans drab. */
const WEAPON_FITTING_TYPES: ReadonlySet<string> = new Set(['pintleMG', 'auxiliaryWeapon', 'openYokeRws']);

function fitMat(mats: Record<string, RuntimeValue>, slot: string, type = ''): THREE.Material {
  // 2026-10-09 (fleet-weapons lane, weaponFinish.ts): a weapon fitting's steel is parkerized weapon steel and its
  // ammunition the national drab (rendered builds; the non-rendering set keeps dark/detail below).
  if (WEAPON_FITTING_TYPES.has(type)) {
    if (slot === 'dark' && isMaterial(mats.weaponSteel)) return mats.weaponSteel;
    // the station's small painted hardware (brackets, brows, cheeks, rings) is painted with the vehicle, not one flat tone
    if (slot === 'detail' && isMaterial(mats.weaponSteel) && isMaterial(mats.hull)) return mats.hull;
    if ((slot === MG_AMMO_CAN_SLOT || slot === MG_CARTRIDGE_SLOT) && isMaterial(mats.ammoDrab)) return mats.ammoDrab;
  }
  // 2026-10-10 (fleet-weapons lane, round 3: "ammo cans and jerrycans in olive drab or green-grey, not mint"): a fuel
  // can rack's cans take the army's issue drab on rendered builds, never the scheme's canvas or fitting tint
  if (type === 'jerryCans' && (slot === 'canvasCloth' || slot === 'canvasPale' || slot === 'detail')
      && isMaterial(mats.ammoDrab)) return mats.ammoDrab;
  if (slot === 'gunmetalAmmo' && isMaterial(mats.dark)) return mats.dark;
  // VEH-13: a material set without the spare links' weathered steel (older providers) keeps the track steel
  if (slot === 'spareLink' && !isMaterial(mats.spareLink)) return fitMat(mats, 'spareTrack', type);
  // 2026-10-06 (round 2): the shared machine gun's ammunition can and its belt's rounds must read against the gunmetal
  // (the vehicle canvas renders near-black on several hulls), and neither ever takes the host camouflage.
  // 2026-10-07 (round 3): they take the solid fitting paint, the FSP-06 role for small painted steel accessories. The
  // pale issue canvas is the desert/IDF soft-kit role, and appearanceAudit keeps it off every non-desert kit.
  if (slot === MG_AMMO_CAN_SLOT || slot === MG_CARTRIDGE_SLOT) {
    return isMaterial(mats.detail) ? mats.detail : fitMat(mats, 'gunmetalAmmo');
  }
  // 2026-10-09 (fleet-weapons census): an unknown slot used to fall back to the gunmetal silently, so six RWS calls
  // naming the bucket 'turret' as their body slot drew their armoured bodies flat dark instead of in the hull's paint.
  if (!FITTING_MATERIAL_SLOTS.has(slot)) {
    throw new Error(`KIT.fittings: unknown material slot '${slot}' (a material key such as hull/detail/dark/glass)`);
  }
  const m = mats[slot] || mats.dark;
  if (isMaterial(m)) return m;
  for (const value of Object.values(mats)) if (isMaterial(value)) return value;
  throw new Error(`KIT.fittings: no material is available for slot ${slot}`);
}

function requireMaterialMap(value: RuntimeValue, type: string): Record<string, RuntimeValue> {
  if (!isRecord(value)) {
    throw new Error(`KIT.fittings.${type}: opts.mats (family material set, e.g. P.mats) is required`);
  }
  return value;
}

// Merge one mesh per material slot, stamp markers + local AABB, return group.
const SEATED_FITTINGS = new Set(['lightCluster', 'stowageRack', 'towCable', 'unditchingLog', 'jerryCans']);

function fitAssemble(type: string, parts: FittingParts, opts: FittingOptions): THREE.Group {
  const mats = requireMaterialMap(opts.mats, type);
  const g = new THREE.Group();
  g.name = `fitting_${type}`;
  const shadows = opts.shadows !== false;
  for (const [slot, geos] of Object.entries(parts.bySlot)) {
    if (!geos.length) continue;
    prepareVehicleNightLensParts(geos);
    const merged = KIT.mergeAll(geos);
    ownFittingGeometry(merged);
    const material = fitMat(mats, slot, type);
    const camoUvScale = Number(material.userData?.camoUvScale);
    if (Number.isFinite(camoUvScale) && camoUvScale > 0) {
      // Project after all authored transforms have been merged. This keeps a
      // single metres-based pattern across complete RWS/tower armor instead
      // of restarting the full 0..1 camouflage atlas on every tiny primitive.
      KIT.boxUV(merged, camoUvScale);
    }
    // Camo slots (hull/barrel) sample vertexColors; a missing attribute reads
    // (0,0,0) in WebGL and renders BLACK — bake neutral white (ERA precedent).
    // Round 4 (2026-10-07): the log wood ('bark') carries its own baked wood colours; keep them.
    if (slot !== 'bark' || !merged.getAttribute('color')) {
      merged.setAttribute('color', new THREE.BufferAttribute(
        new Float32Array(merged.attributes.position.count * 3).fill(1), 3));
    }
    // weapon steel and ammunition drab: the grain's own box projection, the crease-edge wear, and the can's drab or the
    // rounds' brass in the vertex colours (weaponFinish.ts)
    if (material.userData?.weaponUvScale) {
      prepareWeaponFinishGeometry(merged, KIT.boxUV);
      // a riding cradle's can mesh carries its belt's rounds (marked `ammoCartridge`), each run in the rounds' brass
      const rounds: [number, number][] = [];
      if (slot === MG_AMMO_CAN_SLOT) geos.reduce((first, geo) => {
        const n = geo.index ? geo.index.count : geo.getAttribute('position').count;
        if (geo.userData.ammoCartridge) rounds.push([first, n]);
        return first + n;
      }, 0);
      if (material.userData.weaponFinish === 'ammoDrab') paintAmmoVertexColours(merged, material, slot === MG_CARTRIDGE_SLOT, rounds);
    }
    const mesh = new THREE.Mesh(merged, material);
    registerVehicleNightLensMesh(mesh, geos);
    mesh.name = `fitting_${type}_${slot}`;
    mesh.castShadow = mesh.receiveShadow = shadows;
    mesh.userData.fitting = type;
    mesh.userData.fittingSlot = slot;
    mesh.userData.combatHitboxRole = 'equipment';
    mesh.userData.surfaceMarkupSelectable = true;
    if (Number.isFinite(camoUvScale) && camoUvScale > 0) {
      mesh.userData.camoProjection = 'continuous-fitting-box-uv';
      mesh.userData.camoUvScale = camoUvScale;
    }
    g.add(mesh);
  }
  g.userData.fitting = type;
  g.userData.fittingRoot = true;
  // Bolt-on dressing seats itself on the plate it is mounted to: the factory moves it along its shortest gap when it
  // hovers up to 6 cm off its rig's stock (fittingSnap.ts; owner 2026-10-19 sweep: lamp clusters, racks, cables and
  // logs floated off their plates on a dozen tanks). Weapons and smoke banks keep their authored seats.
  if (SEATED_FITTINGS.has(type)) g.userData.seatOnRig = { mode: 'nearest', reachM: 0.06 };
  g.userData.combatHitboxRole = 'equipment';
  g.userData.surfaceMarkupSelectable = true;
  if (opts.rotation) g.rotation.set(opts.rotation[0] || 0, opts.rotation[1] || 0, opts.rotation[2] || 0);
  const bb = new THREE.Box3().setFromObject(g);
  g.userData.aabb = { min: [bb.min.x, bb.min.y, bb.min.z], max: [bb.max.x, bb.max.y, bb.max.z] };
  return g;
}

// Browning-derived MG family table and construction: src/vehicles/machineGunGeometry.ts (shared with the decor
// layer's roof gun). `pintleMG` is the fleet default; exact hero props may add detail, but must not fall back to
// anonymous rods or floating boxes.
function fittingRing(options: FittingOptions): { r?: number; stubs?: number } | null {
  if (!options.ring) return null;
  return typeof options.ring === 'object' ? options.ring : {};
}

// Machine-gun barrel components are authored on the fitting's local +Z axis.
// Previous builders rotated only these vertices while leaving the receiver,
// trunnion and mount untouched. Besides producing visibly crooked barrels,
// rotating after the forward translation pulled the breech away from its
// support. Keep every barrel straight and connected; callers that need a
// different firing attitude rotate a complete fitting or weapon station.
function placeMachineGunBarrelGeometry(
  geometry: THREE.BufferGeometry,
  dz: number,
  dy = 0,
): THREE.BufferGeometry {
  return KIT.xform(geometry, 0, dy, dz);
}

/**
 * Roof pintle machine gun (MANDATORY §B3 decoration — MG PHYSICS compliant).
 * Origin: pintle FOOT on the roof plate (caller seats it on the deck/cupola).
 * @param {object} opts
 *   mats     family material set (required — normally P.mats)
 *   cls      'm2' | 'heavy' | 'dshk' | 'nsvt' | 'kord' |
 *            'mag' | 'mag58'                                  (default 'm2')
 *   scale    extra uniform scale on the class                (default 1)
 *   mount    'external-cradle': receiver underside is y=0; the host
 *            must supply a physically connected mount (default 'pintle')
 *   tone     'two-tone' | 'pale' | 'dark'                    (default 'two-tone')
 *   elev     legacy no-op; rotate the complete station for elevation
 *   ring     AA ring around the foot: true | {r, stubs}      (default false)
 *   ammo     ammo can on the receiver's left                 (default true)
 *   shield   false | true | 'low' | 'armored'                (default false)
 *   seed, shadows, rotation
 * Envelope (m2/scale 1, no ring): x ±0.17, y 0..0.36, z -0.30..+0.93 —
 * authoritative per-build box in group.userData.aabb.
 */

type PintleMgBuildContext = Omit<PintleLayout, 'parts'> & { readonly parts: FittingParts; readonly opts: FittingOptions };

function createPintleMgBuildContext(opts: FittingOptions): PintleMgBuildContext {
  const parts = fitParts();
  // FittingOptions.barrelLength is the American M2's legacy length in units of its scale, never the shared layout's metres
  return { ...createPintleLayout({ ...opts, barrelLength: undefined, remote: Boolean(opts.remoteControlled || opts.remoteWeapon) }, parts),
    parts, opts };
}

function addPintleMgMount(context: PintleMgBuildContext): void { addPintleMount(context); }
function addPintleMgReceiver(context: PintleMgBuildContext): void { addPintleReceiver(context); }
function addPintleMgBarrel(context: PintleMgBuildContext): void { addPintleBarrel(context); }
function addPintleMgAmmo(context: PintleMgBuildContext): void { addPintleAmmo(context); }
function addPintleMgShield(context: PintleMgBuildContext): void { addPintleShield(context); }
function addPintleMgRing(context: PintleMgBuildContext): void { addPintleRing(context); }

function assemblePintleMg(context: PintleMgBuildContext): THREE.Group {
  const { classKey, cls, opts, parts, shieldVariant } = context;
  const fitting = fitAssemble('pintleMG', parts, opts);
  fitting.name = `fitting_browningDerived_${classKey}`;
  fitting.userData.barrelBridge = Boolean(opts.barrelBridge);
  if (opts.mount === 'external-cradle') fitting.userData.mount = opts.mount;
  fitting.userData.browningDerivedStandard = 'cot-browning-family-v2';
  fitting.userData.weaponClass = classKey;
  fitting.userData.weaponName = cls.name;
  fitting.userData.caliberMm = cls.caliber;
  fitting.userData.weaponScale = context.s;
  fitting.userData.shieldVariant = shieldVariant || 'open';
  fitting.userData.foldedShieldEdges = shieldVariant ? 2 : 0;
  fitting.userData.shieldVisionPorts = shieldVariant ? 2 : 0;
  fitting.userData.hasConnectedFeed = opts.ammo !== false;
  fitting.userData.hasEngineeredCradle = true;
  fitting.userData.machineGunFinish = opts.machineGunFinish || 'gunmetal';
  fitting.userData.firingAxis = '+Z';
  fitting.userData.barrelAxisLocal = [0, 0, 1];
  fitting.userData.barrelElevationRad = 0;
  const weaponMesh = fitting.children.find((child) => child.userData.fittingSlot === 'dark');
  if (weaponMesh) {
    weaponMesh.name = 'browningDerivedMachineGunBody';
    weaponMesh.userData.appearanceRole = 'machineGun';
  }
  return fitting;
}

/**
 * Release 227, round 4 (critic CN3-D2: the classic cupola emplacement's construction, about a tenth of its tank's build,
 * ran on every build of the Qilin and the Kunlun): a riding-cradle emplacement's parts (yaw stage, cradle, gun) are built
 * once per option set and each build takes copies (positions, indices and every attribute copied; geometry userData
 * copied one level deep), so the emplacement is the same to the bit and nothing a build does reaches another's.
 */
/* (the stores live in ridingPartsCache.ts, which the Garage's prebuild seeds from a worker: UI-LOCKDOWN E) */
/** Release 230: the riding remote stations (FITTINGS.americanRws, the armed FITTINGS.openYokeRws), built once per option
 * set as the riding pintles are: their yaw stage, cradle and gun parts, before they are assembled (RIDING_STATION_PARTS). */
function ridingCradleKey(opts: FittingOptions): string {
  const { mats: _mats, ...geometric } = opts;
  return JSON.stringify(geometric);
}
function copyFittingGeometry(g: THREE.BufferGeometry): THREE.BufferGeometry {
  // a plain BufferGeometry (clone() would first run a primitive's own constructor, generating a default shape)
  const c = new THREE.BufferGeometry().copy(g);
  c.userData = Object.fromEntries(Object.entries(g.userData).map(([k, v]) => [k, Array.isArray(v) ? [...v] : v && typeof v === 'object' ? { ...v } : v]));
  return c;
}
function storeFittingParts(sets: readonly FittingParts[]): readonly (readonly [string, readonly THREE.BufferGeometry[]])[][] {
  return sets.map((set) => Object.entries(set.bySlot).map(([slot, geos]) => [slot, geos.map(copyFittingGeometry)] as const));
}
function restoreFittingParts(stored: readonly (readonly [string, readonly THREE.BufferGeometry[]])[][], sets: readonly FittingParts[]): void {
  stored.forEach((slots, i) => { for (const [slot, geos] of slots) sets[i]!.bySlot[slot] = geos.map(copyFittingGeometry); });
}

/** A fitting's parts as one triangle soup in the fitting's frame (9 numbers a triangle). */
function fittingTriangles(set: FittingParts): Float64Array {
  const out: number[] = [];
  for (const geos of Object.values(set.bySlot)) for (const geometry of geos) {
    const p = geometry.getAttribute('position'), index = geometry.index, n = index ? index.count : p.count;
    for (let i = 0; i < n; i++) { const k = index ? index.getX(i) : i; out.push(p.getX(k), p.getY(k), p.getZ(k)); }
  }
  return Float64Array.from(out);
}

function fittingPintleMG(opts: FittingOptions = {}): THREE.Group {
  // Crew-operated pintles retain their authored assembly. Only remote stations
  // get the powered yaw/pitch rig used by the auxiliary auto-gun control.
  const context = createPintleMgBuildContext(opts);
  if (opts.ridingCradle && !(opts.remoteControlled || opts.working)) throw new Error('KIT.fittings.pintleMG: ridingCradle needs a working rig');
  if (!opts.ridingCradle) addPintleMgMount(context);
  if (opts.remoteControlled || opts.working) {
    const weapon=fitParts(), weaponContext={...context,parts:weapon};
    // a riding cradle's gun (receiver, barrel, can) recoils inside the cradle: its own parts, its own group
    // (its can tray, strap and arm in the can's paint: critic CN-4)
    const gun=opts.ridingCradle?fitParts():weapon, gunContext=opts.ridingCradle?{...context,parts:gun,canTrayPainted:true}:weaponContext;
    // a stored riding cradle's cradle and gun parts are kept already moved into the pitch frame (attachAuxiliaryWeapon)
    const key=opts.ridingCradle?ridingCradleKey(opts):'', stored=opts.ridingCradle?RIDING_CRADLE_PARTS.get(key):undefined;
    // release 229 (the fleet's working pintles ride their cradles): the cradle and yaw stage take the mount's tone, painted
    // with the vehicle, or the gun's steel on a dark-toned mount (the fleet mount's dark support and shield)
    const cradleSlot=context.tone==='dark'?'dark':'detail';
    let fit=stored?.fit;
    if (stored) restoreFittingParts(stored.parts,[context.parts,weapon,gun]);
    else {
    addPintleMgReceiver(gunContext);addPintleMgBarrel(gunContext);addPintleMgAmmo(gunContext);
    // release 229: the riding cradle is fitted round the gun it carries (machineGunGeometry.ts addPintleRidingCradle)
    if (opts.ridingCradle) fit=addPintleRidingCradle(context,weapon,cradleSlot,fittingTriangles(gun));
    // a riding cradle carries its shield on the pitch group (its vision recesses in the gun's steel, no extra material)
    // and any race ring in the mount's paint (the yaw stage is one mesh, painted with the vehicle: land stage, critic
    // CN-D1). It rides 12 mm lower than the fleet's yaw-stage
    // shield: its top line comes level with the leaf sight's (the emplacement's height is the sight's), its top beam
    // still 50 mm over the barrel's support collar.
    if (opts.ridingCradle) {
      // round 6 (visual critic CN-D3): the shield's window closed round a gun port (machineGunGeometry.ts addPintleShieldPort)
      const shieldContext={...weaponContext,recY:weaponContext.recY-(fit?.shieldDrop??.012*context.s),trunZ:weaponContext.trunZ+(fit?.shieldDZ??0)};
      addPintleShield(shieldContext,{braces:false,recessSlot:'dark'});addPintleShieldPort(shieldContext,fit);addPintleRing(context,cradleSlot,fit?.ringDrop,fit?.ringGap);
      // release 229: the belt's rounds draw in the can's mesh (one ammunition material, their brass a vertex colour), so the
      // recoiling gun is a draw fewer and the riding rig no more draws than the fleet's
      const rounds=gun.bySlot[MG_CARTRIDGE_SLOT], can=gun.bySlot[MG_AMMO_CAN_SLOT];
      if (rounds?.length&&can?.length) {for (const g of rounds) g.userData.ammoCartridge=true;can.push(...rounds);delete gun.bySlot[MG_CARTRIDGE_SLOT];}
      pitchFrameParts([weapon,gun],context.recY,0,context.recZ);
      RIDING_CRADLE_PARTS.set(key,{parts:storeFittingParts([context.parts,weapon,gun]),fit:fit!});
    }
    else {addPintleMgShield(context);addPintleMgRing(context);}
    }
    const fitting=assemblePintleMg(context);
    fitting.userData.remoteControlled=true;
    fitting.userData.barrelAxisLocalY=context.trunY;
    // the muzzle device's front plus its 11 mm marker (machineGunGeometry.ts addPintleBarrel / muzzleMarker) on the drawn
    // barrel: a remote station's datum barrel (its published expression, unchanged to the last bit), a crew-served gun's
    // crew barrel, or a remote station drawing the crew barrel (datumBarrel false)
    const datumBarrel=opts.remoteControlled&&opts.datumBarrel!==false;
    fitting.userData.muzzleLocalZ=datumBarrel
      ? context.trunZ+(.10+context.cls.barrelL+context.cls.flashL)*context.s+.011
      : context.trunZ+.10*context.s+context.barrelLength+context.cls.flashL*context.s+.011;
    attachAuxiliaryWeapon(fitting,weapon,opts,context.recY,0,context.recZ,opts.ridingCradle?gun:undefined,Boolean(opts.ridingCradle));
    if (opts.ridingCradle) fitting.userData.auxiliaryRecoilM=fit?.stroke??RIDING_CRADLE_RECOIL_M;
    if (!opts.remoteControlled) {
      fitting.userData.crewServed=true;
      nameWorkingStation(fitting,'browningDerivedMachineGunBody','browningDerivedMachineGunMount');
    }
    return fitting;
  }
  addPintleMgReceiver(context);
  addPintleMgBarrel(context);
  addPintleMgAmmo(context);
  addPintleMgShield(context);
  addPintleMgRing(context);
  return assemblePintleMg(context);
}

/**
 * Detailed US M2HB installation shared by the Sheridan, Patton, M60 and Abrams families.
 *
 * 2026-10-08 (tank-accessories round 5; wave 255 on the M60A1: "a plain dark block with a bare tube barrel and a bulb
 * tip, with no visible cooling-jacket perforations, feed tray, ammunition box, spade grips or sight"; wave 253 on the
 * SEPv3 loader's gun: "two dark-grey boxes and a rod barrel with no feed tray, belt, ammo can, charging handle or
 * sights, so its type cannot be identified and it reads as a toy"): the American hero mount was its own older
 * construction (a 0.155 m box receiver, a ringed tube jacket, a gunmetal chest that merged with the receiver) drawn at
 * 0.58-0.72 of an M2HB. It is now the fleet's one Browning construction (machineGunGeometry.ts) at true scale: the
 * pintle, cradle and fork, the M2HB's true receiver section with its feed cover, trunnion lugs, retracting slide
 * handle, back plate, spade grips and butterfly trigger, the leaf and post sights, the perforated barrel support and
 * the true-length heavy barrel with its flash hider, and the can on its tray with the belt rising into the feed tray
 * (the can in the solid fitting paint, so it reads against the gun). The American installation keeps its shields and
 * ring, carried on the shared datum.
 *
 * Origin: mounting foot on the roof. +Z is the firing direction.
 */
interface AmericanM2BuildContext {
  readonly opts: FittingOptions;
  readonly s: number;
  readonly ammoSide: number;
  readonly parts: FittingParts;
  readonly recY: number;
  readonly recZ: number;
  readonly trunZ: number;
  readonly shieldVariant: FittingOptions['shield'];
  readonly aim: (geometry: THREE.BufferGeometry, dz: number, dy?: number) => THREE.BufferGeometry;
  /**
   * Release 230 (a working station's shield rides its cradle, americanM2RidingStation): the gun the cradle carries, its
   * triangles in the fitting's frame. With it every shield plate is cut round the gun's port (americanShieldPlate), a
   * strut or bolt the gun meets is left off, and the plates the cradle's carrier bears on are listed in `loadPlates`.
   */
  readonly gun?: ArrayLike<number>;
  readonly loadPlates?: PlatePlacement[];
}

/** A shield plate's box (w, h, d) and its placement (KIT.xform's translation and XYZ turn). */
type PlatePlacement = readonly [w: number, h: number, d: number, x: number, y: number, z: number, rx: number, ry: number, rz: number];

/** Release 230: the air a riding cradle's shield keeps from the gun it carries (m). */
const SHIELD_PORT_AIR_M = 0.003;

function plateMatrix([, , , x, y, z, rx, ry, rz]: PlatePlacement): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1));
}

/**
 * Release 230: where a gun recoiling `stroke` back along -Z passes through a placed plate. At each millimetre of the
 * stroke the gun's triangles are clipped to the plate's slab with SHIELD_PORT_AIR_M either side; the rectangle round every
 * section that meets the plate's face (x0, y0, x1, y1 in the plate's own frame), widened by the same air and clipped to
 * the face, or null where the gun misses the plate.
 */
function gunPortRect(gun: ArrayLike<number>, stroke: number, plate: PlatePlacement): [number, number, number, number] | null {
  const [w, h, d] = plate, air = SHIELD_PORT_AIR_M;
  const inv = plateMatrix(plate).invert(), back = new THREE.Vector3(0, 0, -1).transformDirection(inv), v = new THREE.Vector3();
  const local = new Float64Array(gun.length);
  for (let i = 0; i < gun.length; i += 3) {
    v.set(gun[i]!, gun[i + 1]!, gun[i + 2]!).applyMatrix4(inv);
    local[i] = v.x; local[i + 1] = v.y; local[i + 2] = v.z;
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const steps = Math.max(1, Math.ceil(stroke / 0.001));
  for (let k = 0; k <= steps; k++) {
    const r = stroke * k / steps;
    for (let t = 0; t < local.length; t += 9) {
      // (lockdown-251) wholly before or behind the plate's slab at this stroke: its clips keep nothing (sweepMissesSlab)
      const za = local[t + 2]! + back.z * r, zb = local[t + 5]! + back.z * r, zc = local[t + 8]! + back.z * r;
      if ((za - (-d / 2 - air) < 0 && zb - (-d / 2 - air) < 0 && zc - (-d / 2 - air) < 0)
        || (za - (d / 2 + air) > 0 && zb - (d / 2 + air) > 0 && zc - (d / 2 + air) > 0)) continue;
      let poly = [0, 3, 6].map((o) => [local[t + o]! + back.x * r, local[t + o + 1]! + back.y * r, local[t + o + 2]! + back.z * r]);
      for (const [bound, dir] of [[-d / 2 - air, 1], [d / 2 + air, -1]] as const) {
        const next: number[][] = [];
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i]!, c = poly[(i + 1) % poly.length]!, da = dir * (a[2]! - bound), dc = dir * (c[2]! - bound);
          if (da >= 0) next.push(a);
          if (da * dc < 0) { const u = da / (da - dc); next.push([a[0]! + (c[0]! - a[0]!) * u, a[1]! + (c[1]! - a[1]!) * u, a[2]! + (c[2]! - a[2]!) * u]); }
        }
        poly = next;
        if (!poly.length) break;
      }
      if (!poly.length) continue;
      let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity;
      for (const p of poly) { px0 = Math.min(px0, p[0]!); px1 = Math.max(px1, p[0]!); py0 = Math.min(py0, p[1]!); py1 = Math.max(py1, p[1]!); }
      if (px1 < -w / 2 - air || px0 > w / 2 + air || py1 < -h / 2 - air || py0 > h / 2 + air) continue;
      x0 = Math.min(x0, px0); x1 = Math.max(x1, px1); y0 = Math.min(y0, py0); y1 = Math.max(y1, py1);
    }
  }
  if (x0 > x1) return null;
  return [Math.max(-w / 2, x0 - air), Math.max(-h / 2, y0 - air), Math.min(w / 2, x1 + air), Math.min(h / 2, y1 + air)];
}

/**
 * A shield plate (KIT.box w x h x d, placed). Release 230: on a riding cradle (context.gun) the plate is cut round the
 * gun's port (gunPortRect): drawn as the plates round it, the port's two full-height sides and the strips under and over
 * it, so a port at the plate's edge is a notch and a plate the gun misses is the plate as authored. `load`: a plate the
 * cradle's carrier bears on.
 */
function americanShieldPlate(context: AmericanM2BuildContext, slot: string, w: number, h: number, d: number,
  x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, load = false): void {
  const { gun, parts } = context;
  const plate: PlatePlacement = [w, h, d, x, y, z, rx, ry, rz];
  if (load) context.loadPlates?.push(plate);
  const port = gun ? gunPortRect(gun, RIDING_CRADLE_RECOIL_M, plate) : null;
  if (!port) { parts.add(slot, KIT.box(w, h, d), x, y, z, rx, ry, rz); return; }
  const [px0, py0, px1, py1] = port;
  for (const [a, b, c, e] of [[-w / 2, -h / 2, px0, h / 2], [px1, -h / 2, w / 2, h / 2], [px0, -h / 2, px1, py0], [px0, py1, px1, h / 2]] as const) {
    if (c - a < 0.002 || e - b < 0.002) continue;
    parts.add(slot, KIT.xform(KIT.box(c - a, e - b, d), (a + c) / 2, (b + e) / 2, 0), x, y, z, rx, ry, rz);
  }
}

/** A shield's strut or bolt (its box w x h x d round its origin). Release 230: left off a riding cradle where the gun's
 * recoil stroke meets it. */
function americanShieldFitting(context: AmericanM2BuildContext, slot: string, geometry: () => THREE.BufferGeometry,
  w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
  if (context.gun && gunPortRect(context.gun, RIDING_CRADLE_RECOIL_M, [w, h, d, x, y, z, rx, ry, rz])) return;
  context.parts.add(slot, geometry(), x, y, z, rx, ry, rz);
}

/**
 * Release 230: the z a riding cradle's shield carrier runs to (addPintleRidingCradle's hostShield): the furthest forward
 * of the load plates' back faces where the carrier's cross-bar ends meet them (0.09 s either side of the bore, at the
 * cradle floor's mid-height), so the cross-bar buries 2 mm into the shield at both ends.
 */
function shieldCarrierTo(loadPlates: readonly PlatePlacement[], layout: PintleLayout): number {
  const y = layout.bodyBottom - 0.0055 * layout.s;
  let to = -Infinity;
  for (const x of [-0.09 * layout.s, 0.09 * layout.s]) for (const plate of loadPlates) {
    const m = plateMatrix(plate), n = new THREE.Vector3(0, 0, 1).transformDirection(m), c = new THREE.Vector3(0, 0, -plate[2] / 2).applyMatrix4(m);
    const z = c.z - (n.x * (x - c.x) + n.y * (y - c.y)) / n.z;
    const local = new THREE.Vector3(x, y, z).applyMatrix4(m.clone().invert());
    if (Math.abs(local.x) <= plate[0] / 2 && Math.abs(local.y) <= plate[1] / 2) to = Math.max(to, z);
  }
  if (!Number.isFinite(to)) throw new Error('KIT.fittings.americanM2: the shield carrier meets no shield plate');
  return to;
}

/** The race ring round the pintle's foot. Release 230: a riding cradle's ring may sit `drop` lower under its gun's tail and
 * open `gap` radians either side of the gun's rear (addPintleRidingCradle's ringDrop and ringGap), its brackets clear of
 * the opening. */
function addAmericanM2Ring(context: AmericanM2BuildContext, drop = 0, gap = 0): void {
  const { box } = KIT;
  const { opts, parts, s } = context;
  const ring = fittingRing(opts);
  if (ring) {
    const rr = (ring.r || 0.235) * s;
    // 2026-10-11 (fleet-weapons lane, round 3b; wave 348's critics on the M1A1: "a flat dark grey ring that does not
    // match the tan hull", "the roof gun's toothed ring and cradle ... share none of the hull's paint"): a host can paint
    // the race and its brackets with the vehicle, as a mount is painted; the gun stays weapon steel.
    const ringSlot = opts.ringSlot === 'detail' ? 'detail' : 'dark';
    // 2026-10-07 (round 4): a flat machined race on its brackets, not a round dark tube (the critics' "rubber hose")
    parts.add(ringSlot, machinedRing(rr - 0.015 * s, rr + 0.015 * s, 0.018 * s, 0.005 * s, 28, gap), 0, 0.023 * s - drop, 0);
    for (let index = 0; index < (ring.stubs || 4); index++) {
      const a = 0.55 + index * Math.PI * 2 / (ring.stubs || 4);
      if (gap > 0 && Math.abs(Math.atan2(Math.cos(a), -Math.sin(a))) < gap + 0.015 * s / rr) continue;
      parts.add(ringSlot, box(0.030 * s, 0.045 * s - drop, 0.030 * s),
        Math.cos(a) * rr, 0.020 * s - drop / 2, Math.sin(a) * rr);
      }
  }
}

function addAmericanM2LowShield(context: AmericanM2BuildContext): void {
  const { recY, s, trunZ } = context;
  for (const side of [-1, 1]) {
    americanShieldPlate(context, 'hull', 0.215 * s, 0.21 * s, 0.030 * s,
      side * 0.125 * s, recY - 0.015 * s, trunZ + 0.085 * s,
      0, -side * 0.045, side * 0.025, true);
    americanShieldPlate(context, 'dark', 0.022 * s, 0.175 * s, 0.034 * s,
      side * 0.235 * s, recY - 0.018 * s, trunZ + 0.072 * s);
  }
  americanShieldPlate(context, 'dark', 0.15 * s, 0.075 * s, 0.035 * s,
    0, recY - 0.015 * s, trunZ + 0.108 * s);
}

function addAmericanM2SplitShield(context: AmericanM2BuildContext): void {
  const { recY, s, trunZ } = context;
  for (const side of [-1, 1]) {
    americanShieldPlate(context, 'hull', 0.205 * s, 0.30 * s, 0.032 * s,
      side * 0.145 * s, recY + 0.015 * s, trunZ + 0.090 * s,
      0, -side * 0.055, 0, true);
    americanShieldPlate(context, 'dark', 0.022 * s, 0.275 * s, 0.040 * s,
      side * 0.252 * s, recY + 0.010 * s, trunZ + 0.080 * s);
  }
  americanShieldPlate(context, 'hull', 0.36 * s, 0.040 * s, 0.045 * s,
    0, recY + 0.175 * s, trunZ + 0.085 * s);
}

function addAmericanM2ArmoredShield(context: AmericanM2BuildContext): void {
  const { recY, s, trunZ } = context;
  americanShieldPlate(context, 'hull', 0.58 * s, 0.34 * s, 0.040 * s,
    0, recY + 0.020 * s, trunZ + 0.090 * s, 0, 0, 0, true);
  for (const side of [-1, 1]) {
    americanShieldPlate(context, 'hull', 0.035 * s, 0.30 * s, 0.23 * s,
      side * 0.272 * s, recY + 0.005 * s, trunZ - 0.010 * s,
      0, -side * 0.10, 0);
  }
  americanShieldPlate(context, 'hull', 0.57 * s, 0.035 * s, 0.25 * s,
    0, recY + 0.205 * s, trunZ - 0.005 * s);
  americanShieldPlate(context, 'dark', 0.18 * s, 0.115 * s, 0.045 * s,
    0, recY, trunZ + 0.120 * s);
}

function addAmericanM2StandardShield(context: AmericanM2BuildContext): void {
  const { box } = KIT;
  const { recY, s, trunZ } = context;
  for (const side of [-1, 1]) {
    americanShieldPlate(context, 'hull', 0.245 * s, 0.30 * s, 0.035 * s,
      side * 0.145 * s, recY + 0.015 * s, trunZ + 0.090 * s,
      0, -side * 0.055, side * 0.035, true);
    americanShieldPlate(context, 'dark', 0.023 * s, 0.268 * s, 0.040 * s,
      side * 0.274 * s, recY + 0.005 * s, trunZ + 0.076 * s);
    americanShieldFitting(context, 'dark', () => box(0.024 * s, 0.024 * s, 0.18 * s), 0.024 * s, 0.024 * s, 0.18 * s,
      side * 0.175 * s, recY - 0.115 * s, trunZ + 0.005 * s,
      -0.28, 0, side * 0.08);
  }
  americanShieldPlate(context, 'hull', 0.36 * s, 0.038 * s, 0.040 * s,
    0, recY + 0.178 * s, trunZ + 0.085 * s);
  americanShieldPlate(context, 'dark', 0.17 * s, 0.11 * s, 0.040 * s,
    0, recY, trunZ + 0.115 * s);
}

function addAmericanM2ShieldDetails(context: AmericanM2BuildContext): void {
  const { cylZ } = KIT;
  const { recY, s, shieldVariant, trunZ } = context;
  const shieldH = shieldVariant === 'low' ? 0.21 : shieldVariant === 'armored' ? 0.34 : 0.30;
  const lipW = shieldVariant === 'armored' ? 0.58 : 0.49;
  americanShieldPlate(context, 'hull', lipW * s, 0.026 * s, 0.055 * s,
    0, recY + shieldH * 0.56 * s, trunZ + 0.065 * s, 0.10, 0, 0);
  for (const side of [-1, 1]) {
    americanShieldPlate(context, 'shadow', 0.095 * s, 0.036 * s, 0.014 * s,
      side * 0.145 * s, recY + 0.070 * s, trunZ + 0.112 * s,
      0, -side * 0.055, 0);
    for (const sy of [-0.075, 0.125]) {
      americanShieldFitting(context, 'dark', () => cylZ(0.010 * s, 0.014 * s, 8), 0.020 * s, 0.020 * s, 0.014 * s,
        side * 0.235 * s, recY + sy * s, trunZ + 0.116 * s);
    }
  }
}

function addAmericanM2Shield(context: AmericanM2BuildContext): void {
  const { shieldVariant } = context;
  if (!shieldVariant) return;
  if (shieldVariant === 'low') addAmericanM2LowShield(context);
  else if (shieldVariant === 'split') addAmericanM2SplitShield(context);
  else if (shieldVariant === 'armored') addAmericanM2ArmoredShield(context);
  else addAmericanM2StandardShield(context);
  addAmericanM2ShieldDetails(context);
}

function assembleAmericanM2(context: AmericanM2BuildContext, layout: PintleLayout): THREE.Group {
  const { ammoSide, opts, parts, shieldVariant } = context;
  const fitting = fitAssemble('pintleMG', parts, opts);
  fitting.name = 'fitting_americanM2HB';
  // The named stock stays the rigid fitting stock it is (battleGeometrySharing reads `fitting_` names): the can folds
  // with its belt's rounds into one draw as every shared gun's does.
  const ammoMesh = fitting.children.find((child) => child.userData.fittingSlot === MG_AMMO_CAN_SLOT);
  const m2 = layout.classKey === 'm2';
  if (ammoMesh) {
    ammoMesh.name = m2 ? 'sheridanCommanderM2AmmoBox' : 'americanM240AmmoBox';
    ammoMesh.userData.appearanceRole = 'ammoBox';
    ammoMesh.userData.staticMergeShareable = true;
  }
  const bodyMesh = fitting.children.find((child) => child.userData.fittingSlot === 'dark');
  if (bodyMesh) {
    bodyMesh.name = m2 ? 'americanM2HBBody' : 'americanM240Body';
    bodyMesh.userData.appearanceRole = 'machineGun';
    bodyMesh.userData.staticMergeShareable = true;
  }
  fitting.userData.americanWeaponStandard = m2 ? 'sheridan-m2hb-v2' : 'american-m240-v1';
  fitting.userData.browningDerivedStandard = 'cot-browning-family-v2';
  fitting.userData.weaponClass = layout.classKey;
  fitting.userData.weaponName = m2 ? 'Browning M2HB' : 'M240 GPMG';
  fitting.userData.caliberMm = layout.cls.caliber;
  fitting.userData.weaponScale = layout.s;
  fitting.userData.ammoSide = ammoSide;
  fitting.userData.shieldVariant = shieldVariant || 'open';
  fitting.userData.foldedShieldEdges = shieldVariant ? 3 : 0;
  fitting.userData.shieldVisionPorts = shieldVariant ? 2 : 0;
  fitting.userData.installationVariant = opts.installationVariant || 'open-cradle';
  fitting.userData.machineGunFinish = 'gunmetal';
  fitting.userData.hasConnectedFeed = opts.ammo !== false;
  fitting.userData.hasEngineeredCradle = true;
  fitting.userData.firingAxis = '+Z';
  fitting.userData.barrelAxisLocal = [0, 0, 1];
  fitting.userData.barrelElevationRad = 0;
  // the shared datum, so hosts publish receipts measured on the built gun: the pintle's top, the receiver's
  // underside, the receiver datum centre and the bore height above the mounting foot.
  // fleet fix 2026-10-09: the pintle's top is its yoke head (addPintleMount's bridge block over the spindle,
  // colTop + 0.045 s), not the bare spindle top (colTop) under it, and the cradle floor the receiver rests on is
  // published with it: spindle -> yoke head -> cradle floor -> receiver is one load path (the yoke head reaches 7 mm
  // into the cradle floor; the floor's top is the receiver's underside), measured on the built M1A2 loader gun.
  const cradleTopY = Math.max(layout.colTop + 0.04 * layout.s, layout.bodyBottom - 0.005 * layout.s) + 0.005 * layout.s;
  fitting.userData.mountDatum = Object.freeze({
    // the yoke head's top: drawn up into the cradle floor where the receiver rides high (fittingAmericanM2, the M240)
    pintleTopY: layout.classKey !== 'm2' ? Math.max(layout.colTop + 0.045 * layout.s, cradleTopY - 0.003 * layout.s)
      : layout.colTop + 0.045 * layout.s,
    cradleBottomY: cradleTopY - 0.010 * layout.s,
    cradleTopY,
    receiverBottomY: layout.bodyBottom, receiverY: layout.recY, boreY: layout.trunY,
  });
  return fitting;
}

function fittingAmericanM2(opts: FittingOptions = {}): THREE.Group {
  const ammoSide = Math.sign(opts.ammoSide || -1);
  const parts = fitParts();
  // the callers' 0.58-0.72 scales draw at the crew guns' true-scale floor (machineGunGeometry.ts MG_CREW_TRUE_SHARE)
  // VH.14 (calibre-true roof weapons): the installation also carries the 7.62 mm M240 ('mag') where the real crew
  // station does (the Abrams loader's skate, LGS and LAGS mounts); its shield and ring keep the M2 installation's size
  const cls = opts.cls === 'mag' ? 'mag' : 'm2';
  const layout = createPintleLayout({
    cls, scale: opts.scale || 1, tone: opts.tone || 'dark', ammo: opts.ammo !== false,
    // the can and belt on the ammo side (+1: the gunner's left, +X)
    feed: ammoSide > 0 ? 'left' : 'right',
  }, parts);
  const installationS = cls === 'm2' ? layout.s : createPintleLayout({ cls: 'm2', scale: opts.scale || 1 }, { add() {} }).s;
  const context: AmericanM2BuildContext = {
    opts, s: installationS, ammoSide, parts, recY: layout.recY, recZ: layout.recZ, trunZ: layout.trunZ,
    shieldVariant: opts.shield === true ? 'standard' : opts.shield, aim: placeMachineGunBarrelGeometry,
  };
  // VH.14: a working station (release 230: riding its cradle)
  if (opts.working) return americanM2RidingStation(context, layout);
  addPintleMount(layout);
  addPintleReceiver(layout);
  addPintleBarrel(layout);
  addPintleAmmo(layout);
  addAmericanM2Ring(context);
  addAmericanM2Shield(context);
  // 2026-10-16 (226 gate, abramsRoofSeating): the 7.62 mm M240 (VH.14's calibre-true Abrams loader gun) carries its
  // receiver higher over the pintle than the M2 does, so the cradle floor rode 6 mm clear of the yoke head and the
  // receiver hung on the cheeks alone. The yoke head is drawn up 7/10 into the 10-unit cradle floor (as the M2's
  // reaches into it): spindle -> yoke head -> cradle floor -> receiver is one load path again.
  const yokeTop = layout.colTop + 0.045 * layout.s;
  const cradleBottom = Math.max(layout.colTop + 0.04 * layout.s, layout.bodyBottom - 0.005 * layout.s) - 0.005 * layout.s;
  const riseTop = cradleBottom + 0.007 * layout.s;
  if (layout.classKey !== 'm2' && riseTop > yokeTop) {
    // from 4 units inside the yoke head, so the two read as one forged block
    parts.add(layout.weaponSlot, KIT.box(0.115 * layout.s, riseTop - yokeTop + 0.004 * layout.s, 0.15 * layout.s),
      0, (riseTop + yokeTop - 0.004 * layout.s) / 2, 0.01);
  }
  return assembleAmericanM2(context, layout);
}

/**
 * Release 230 (the owner's field-equipment standard: nothing that moves passes through what does not; the fleet's working
 * pintles rode their cradles in release 229, machineGunGeometry.ts addPintleRidingCradle): the American working stations
 * (the Abrams loaders' 7.62 mm M240 on its skate, LGS and LAGS mounts; the Sheridan's, Patton's and M60's commander M2HB)
 * ride their cradles too. Their VH.14 rig kept the yoke, the cradle, the shield and the race ring on the yaw stage while
 * the gun pitched about the receiver's centre, so the receiver swept through the yoke head and the cradle floor and the
 * barrel through the shield's centre plate (0 mm, 2,900-6,300 crossing triangle pairs a station). Now the gun (receiver,
 * barrel, can and belt) recoils in its own group inside a cradle fitted round it (cheeks, floor, trunnion pin, and the
 * carrier bar and cross-bar under the barrel), the American shield rides that cradle on the carrier, every plate cut round
 * the gun's port and a brace or bolt the gun meets left off (americanShieldPlate), and the yaw stage (flange, column, yoke
 * base, side arm and its bearing round the pin) and the race ring keep 1.6 mm of air from everything that moves through the
 * fleet's pitch range. The pivot, the bore and the muzzle are the VH.14 rig's; the station is built once per option set.
 */
function americanM2RidingStation(context: AmericanM2BuildContext, layout: PintleLayout): THREE.Group {
  const { opts, parts, shieldVariant } = context;
  const cradle = fitParts(), gun = fitParts();
  // the cradle and the yaw stage in the mount's tone: the gun's steel on the American dark mount
  const cradleSlot = layout.tone === 'dark' ? 'dark' : 'detail';
  const key = `americanM2:${ridingCradleKey(opts)}`, stored = RIDING_CRADLE_PARTS.get(key);
  let fit = stored?.fit;
  if (stored) restoreFittingParts(stored.parts, [parts, cradle, gun]);
  else {
    const gunLayout = { ...layout, parts: gun, canTrayPainted: true };
    addPintleReceiver(gunLayout);
    addPintleBarrel(gunLayout);
    addPintleAmmo(gunLayout);
    const gunTriangles = fittingTriangles(gun);
    // the shield on the cradle, cut round the gun it carries
    const shield = fitParts(), loadPlates: PlatePlacement[] = [];
    addAmericanM2Shield({ ...context, parts: shield, gun: gunTriangles, loadPlates });
    // the fit sets the race ring down or opens it under the gun's tail: its band and height cover the American ring's
    const ring = fittingRing(opts);
    const fitLayout = ring ? { ...layout, ring: { r: (ring.r || 0.235) * context.s / layout.s, stubs: ring.stubs } } : layout;
    fit = addPintleRidingCradle(fitLayout, cradle, cradleSlot, gunTriangles,
      shieldVariant ? { carrierTo: shieldCarrierTo(loadPlates, layout), moving: fittingTriangles(shield) } : undefined);
    for (const [slot, geos] of Object.entries(shield.bySlot)) (cradle.bySlot[slot] ??= []).push(...geos);
    addAmericanM2Ring(context, fit.ringDrop, fit.ringGap);
    // the belt's rounds draw in the can's mesh (one ammunition material, their brass a vertex colour), as on the fleet's
    // riding pintles
    const rounds = gun.bySlot[MG_CARTRIDGE_SLOT], can = gun.bySlot[MG_AMMO_CAN_SLOT];
    if (rounds?.length && can?.length) {
      for (const g of rounds) g.userData.ammoCartridge = true;
      can.push(...rounds);
      delete gun.bySlot[MG_CARTRIDGE_SLOT];
    }
    pitchFrameParts([cradle, gun], layout.recY, 0, layout.recZ);
    RIDING_CRADLE_PARTS.set(key, { parts: storeFittingParts([parts, cradle, gun]), fit });
  }
  const fitting = assembleAmericanM2(context, layout);
  fitting.userData.remoteControlled = true;
  fitting.userData.crewServed = true;
  fitting.userData.barrelAxisLocalY = layout.trunY;
  fitting.userData.muzzleLocalZ = layout.trunZ + .10 * layout.s + layout.barrelLength + layout.cls.flashL * layout.s + .011;
  attachAuxiliaryWeapon(fitting, cradle, opts, layout.recY, 0, layout.recZ, gun, true);
  fitting.userData.auxiliaryRecoilM = fit!.stroke;
  const m2 = layout.classKey === 'm2';
  nameWorkingStation(fitting, m2 ? 'americanM2HBBody' : 'americanM240Body', m2 ? 'americanM2HBMount' : 'americanM240Mount',
    m2 ? 'sheridanCommanderM2AmmoBox' : 'americanM240AmmoBox');
  return fitting;
}

/**
 * VH.14: a working crew station's names follow its parts. The gun body is the pitching weapon's steel (its receiver and
 * barrel), the mount's steel keeps a mount name, and the can (when the construction names it) rides the gun; the
 * fixed construction's receipts read these names (americanModernization, awSecondWaveGeometry).
 */
function nameWorkingStation(fitting: THREE.Group, body: string, mount: string, ammo?: string): void {
  const pitch = fitting.getObjectByName('auxiliaryWeaponPitch');
  // a riding cradle (round 4): the gun's steel is its recoil group's, the cradle's steel (pin and head) the pitch group's;
  // its yaw stage is one mesh in the mount's tone (land stage, critic CN-D1; release 229), the fleet mount's the steel one
  const recoil = pitch?.getObjectByName('auxiliaryWeaponRecoil');
  const mountSlot = recoil ? fitting.children.find((child) => child instanceof THREE.Mesh)?.userData.fittingSlot : 'dark';
  for (const child of fitting.children) if (child.userData.fittingSlot === mountSlot) child.name = mount;
  if (recoil) for (const child of pitch?.children ?? []) if (child.userData.fittingSlot === 'dark') {
    child.name = 'browningDerivedMachineGunCradle'; child.userData.appearanceRole = 'machineGun';
  }
  for (const child of (recoil ?? pitch)?.children ?? []) {
    if (child.userData.fittingSlot === 'dark') { child.name = body; child.userData.appearanceRole = 'machineGun'; }
    else if (ammo && child.userData.fittingSlot === MG_AMMO_CAN_SLOT) {
      child.name = ammo; child.userData.appearanceRole = 'ammoBox'; child.userData.staticMergeShareable = true;
    }
  }
}

/** roof-guns-292: a remote station's issue ammunition box in the army's drab (`size` w, h, d at scale 1, its centre `at`;
 * its lid stands 2.4 cm over it): pressed ribs, a lid held by two toggle latches, a carrying handle and a retaining strap.
 * `out` is the side facing away from the gun. */
function issueCan(gun: FittingParts, s: number, [x, y, z]: readonly [number, number, number], [w, h, d]: readonly [number, number, number], out: number): void {
  const { box } = KIT, can = MG_AMMO_CAN_SLOT, top = y + h / 2 * s, front = d / 2;
  gun.add(can, bevelled(w * s, h * s, d * s, 0.014 * s, 0.010 * s), x, y, z);
  gun.add(can, bevelled(w * s, 0.026 * s, d * s, 0.007 * s, 0.006 * s), x, top + 0.010 * s, z);
  gun.add(can, bevelled(0.022 * s, h * 0.59 * s, d * 0.76 * s, 0.007 * s, 0.005 * s), x + out * (w / 2 + 0.0105) * s, y - 0.012 * s, z);
  for (const dy of [-h * 0.29, h * 0.14]) for (const face of [-1, 1]) {
    gun.add(can, box((w - 0.06) * s, 0.020 * s, 0.010 * s), x, y + dy * s, z + face * (front + 0.001) * s);
  }
  for (const dx of [-0.065, 0.065]) {
    gun.add('dark', box(0.026 * s, 0.046 * s, 0.007 * s), x + dx * s, top - 0.026 * s, z + (front + 0.003) * s);
    gun.add('dark', box(0.016 * s, 0.034 * s, 0.010 * s), x + dx * s, top - 0.016 * s, z + (front + 0.008) * s, 0.12);
  }
  // the box's own drab strap behind its handle, down to the tray it stands on (in the steel it would widen the barrel's box)
  // (its run over the lid reaches the upright and its foot turns back under the box: the upright stood 2 cm off both)
  gun.add(can, box((w + 0.027) * s, 0.004 * s, 0.028 * s), x + out * 0.0115 * s, top + 0.0245 * s, z - d * 0.34 * s);
  gun.add(can, box(0.004 * s, (h + 0.0265) * s, 0.028 * s), x + out * (w / 2 + 0.023) * s, y + 0.01325 * s, z - d * 0.34 * s);
  gun.add(can, box(0.039 * s, 0.004 * s, 0.028 * s), x + out * (w / 2 + 0.0055) * s, y - (h / 2 - 0.002) * s, z - d * 0.34 * s);
  gun.add('dark', sweptTube([[x + out * 0.045 * s, top + 0.020 * s, z - 0.055 * s], [x + out * 0.045 * s, top + 0.046 * s, z - 0.045 * s],
    [x + out * 0.045 * s, top + 0.046 * s, z + 0.045 * s], [x + out * 0.045 * s, top + 0.020 * s, z + 0.055 * s]], 0.006 * s, 5, 8));
}
/** A station's linked round (12.7 mm), lying along the bore; its brass is a run of the ammunition box's mesh. */
function stationRound(s: number): THREE.BufferGeometry {
  const round = turned([[0, -0.055 * s], [0.0085 * s, -0.055 * s], [0.0085 * s, 0.020 * s], [0, 0.050 * s]], 6);
  round.userData.ammoCartridge = true;
  return round;
}

/**
 * M551A1-TTS-derived remote station family.  Variants share a buried slew
 * drum, armored cradle, M2HB receiver/feed system and forward EO face while
 * changing the protection and sensor silhouette for each host vehicle.
 *
 * Release 230 (the owner's field-equipment standard: nothing that moves passes through what does not): the station rides
 * its cradle. Its fleet rig pitched the receiver, its saddle, the receiver guards, the coffin and the service tower as one
 * group about the bore line over the head: the saddle and the guards stood in the head and its brow, and the coffin in
 * the head's side and the ammunition-side cheek (0 mm, thousands of crossing triangle pairs). Now the gun (receiver,
 * barrel, belt and feed box, the coffin, and the guard cage with its service tower) recoils inside a cradle (a saddle
 * under the receiver and two side plates whose trunnion pins turn in bearings on brackets standing on the head); the
 * coffin hangs clear of the head's side; the head stands as much lower as its gun's sweep asks, the bore, pivot and muzzle
 * staying where they were; the plates the coffin stood round on the ammunition side are not drawn; and every other
 * yaw-stage plate is cut round the moving parts' sweep (ridingYawPlate).
 */
interface AmericanRwsBuildContext {
  readonly opts: FittingOptions;
  readonly variant: string;
  readonly s: number;
  readonly standard: boolean;
  readonly armored: boolean;
  readonly hunter: boolean;
  readonly low: boolean;
  readonly parts: FittingParts;
  readonly body: string;
  readonly baseR: number;
  readonly pedestalH: number;
  readonly headY: number;
  readonly headW: number;
  readonly headH: number;
  readonly headD: number;
  readonly recY: number;
  /** Release 230: how much lower the head's top stands than the fleet rig's (its bottom stays), under the gun's sweep. */
  readonly headDrop: number;
  /** Release 230: the moving parts, once drawn (the yaw stage is cut round their sweep). */
  readonly moving?: RidingStationMoving;
}

function createAmericanRwsBuildContext(opts: FittingOptions, headDrop = 0, moving?: RidingStationMoving): AmericanRwsBuildContext {
  const variant = opts.variant || 'compact';
  const s = opts.scale || 1;
  const standard = variant === 'standard';
  const armored = variant === 'armored';
  const hunter = variant === 'hunter';
  const low = variant === 'lowProfile';
  const parts = fitParts();
  // Keep the station in one continuous fitting-paint finish.  Sampling the
  // host hull camouflage independently on every small armor box made the
  // tower read as a stack of unrelated miniature camo tiles.
  // (2026-10-09, fleet-weapons lane: the default 'detail' body draws in the hull's camouflage on rendered builds, fitMat)
  const body = opts.bodySlot || 'detail';
  const baseR = (low ? 0.25 : 0.28) * s;
  const pedestalH = (low ? 0.19 : armored ? 0.30 : 0.26) * s;
  const fleetHeadY = pedestalH + (low ? 0.19 : 0.24) * s;
  const headW = (low ? 0.52 : armored ? 0.48 : 0.42) * s;
  const fleetHeadH = (low ? 0.22 : armored ? 0.36 : 0.30) * s;
  const headD = (low ? 0.48 : 0.44) * s;
  const recY = fleetHeadY + fleetHeadH / 2 + 0.090 * s;
  // release 230: the head keeps its foot and stands `headDrop` lower
  const headH = fleetHeadH - headDrop, headY = fleetHeadY - headDrop / 2;

  return {
    opts,
    variant,
    s,
    standard,
    armored,
    hunter,
    low,
    parts,
    body,
    baseR,
    pedestalH,
    headY,
    headW,
    headH,
    headD,
    recY,
    headDrop,
    moving,
  };
}

/** Release 230: the plate and fitting adds the station's yaw stage draws through (ridingYawPlate, ridingYawFitting), and
 * the test for the ammunition side's plates its coffin hangs over (not drawn; the coffin is on the station's left, -X). */
function americanRwsYaw(context: AmericanRwsBuildContext): {
  plate: (slot: string, w: number, h: number, d: number, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number,
    geometry?: () => THREE.BufferGeometry) => void;
  fitting: (slot: string, geometry: () => THREE.BufferGeometry, w: number, h: number, d: number, x: number, y: number, z: number,
    rx?: number, ry?: number, rz?: number) => void;
  underCoffin: (side: number) => boolean;
} {
  const { parts, moving } = context;
  return {
    plate: (slot, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, geometry = () => KIT.box(w, h, d)) =>
      ridingYawPlate(parts, moving, slot, geometry, w, h, d, x, y, z, rx, ry, rz),
    fitting: (slot, geometry, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) =>
      ridingYawFitting(parts, moving, slot, geometry, w, h, d, x, y, z, rx, ry, rz),
    underCoffin: (side) => side < 0,
  };
}

function addAmericanRwsPedestal(context: AmericanRwsBuildContext): void {
  const { baseR, body, pedestalH, s } = context;
  const { plate, fitting } = americanRwsYaw(context);
  // roof-guns-292 (Kevin, 2026-12-29: the older stations "a lot more realistic like our other realistic detailed machine gun
  // emplacements"): a bolted flange under a two-race slew ring, a bevelled column with a bolted service cover front and
  // back, and four cut gussets up to a bolted bearing plate, where a cone, a torus, a post and four leaning bars stood.
  const R = baseR, lift = 0.095 * s, foot = lift + 0.010 * s, top = lift + pedestalH - 0.0275 * s;
  fitting(body, () => KIT.xform(turnedY([[0, 0], [R, 0], [R, 0.022 * s], [R - 0.010 * s, 0.032 * s], [R * 0.90, 0.034 * s], [R * 0.88, 0.066 * s], [0, 0.066 * s]], 20), 0, -0.033 * s, 0),
    2 * R, 0.066 * s, 2 * R, 0, 0.033 * s, 0);
  fitting('dark', () => KIT.xform(turnedY([[0, 0.060 * s], [R * 0.86, 0.060 * s], [R * 0.86, 0.074 * s], [R * 0.82, 0.077 * s], [R * 0.82, 0.083 * s],
    [R * 0.88, 0.087 * s], [R * 0.88, 0.102 * s], [R * 0.84, 0.107 * s], [0, 0.107 * s]], 20), 0, -0.0535 * s, 0), 2 * R, 0.107 * s, 2 * R, 0, 0.0535 * s, 0);
  for (let i = 0; i < 10; i++) {
    const a = (i + 0.5) / 10 * Math.PI * 2;
    fitting('dark', () => boltHead('y+', 0.0085 * s, 0.008 * s), 0.02 * s, 0.02 * s, 0.02 * s, R * 0.94 * Math.cos(a), 0.031 * s, R * 0.94 * Math.sin(a));
  }
  plate(body, 0.24 * s, pedestalH, 0.22 * s, 0, lift + pedestalH / 2, 0, 0, 0, 0,
    () => bevelled(0.24 * s, pedestalH, 0.22 * s, 0.022 * s, 0.004 * s));
  plate('dark', 0.34 * s, 0.055 * s, 0.31 * s, 0, lift + pedestalH, 0, 0, 0, 0,
    () => bevelled(0.34 * s, 0.055 * s, 0.31 * s, 0.014 * s, 0.012 * s));
  for (const face of [-1, 1]) {
    const h = pedestalH * 0.50, y = lift + pedestalH * 0.50, z = face * 0.1125 * s;
    plate(body, 0.140 * s, h, 0.012 * s, 0, y, z, 0, 0, 0, () => bevelled(0.140 * s, h, 0.012 * s, 0.006 * s, 0.003 * s));
    for (const dx of [-0.055, 0.055]) for (const dy of [-0.36, 0.36]) fitting('dark', () => boltHead(face > 0 ? 'z+' : 'z-', 0.0065 * s, 0.006 * s),
      0.013 * s, 0.013 * s, 0.013 * s, dx * s, y + dy * h, z + face * 0.006 * s);
  }
  for (const side of [-1, 1]) for (const face of [-1, 1]) {
    const reach = Math.min(R * 0.80, 0.215 * s), h = top - foot;
    plate(body, 0.018 * s, h, 0.085 * s, side * 0.129 * s, (foot + top) / 2, face * 0.062 * s, 0, 0, 0, () => {
      // a gusset standing out from the column's side: wide at the ring, narrow under the bearing plate
      const web = cutPlate([[0, -h / 2], [reach - 0.110 * s, -h / 2], [reach - 0.110 * s, -h / 2 + 0.016 * s], [0.026 * s, h / 2 - 0.040 * s], [0.040 * s, h / 2], [0, h / 2]], 0.016 * s, 0.003 * s);
      return KIT.xform(web, -side * 0.012 * s, 0, 0, 0, side * Math.PI / 2);
    });
  }
}

function addAmericanRwsSensorHead(context: AmericanRwsBuildContext): void {
  const { cylZ } = KIT;
  const { body, headD, headH, headW, headY, s } = context;
  const { plate, fitting } = americanRwsYaw(context);
  // roof-guns-292: the armoured head is a bevelled case with a joint under its bolted roof plate, finned and bolted side
  // covers and a connector behind; its face looks out through a round thermal objective and a round day camera, as the
  // CROWS family's does, under a hood with two cheeks.
  const zc = 0.04 * s, front = zc + headD / 2, top = headY + headH / 2;
  plate(body, headW, headH, headD, 0, headY, zc, 0, 0, 0, () => bevelled(headW, headH, headD, 0.022 * s, 0.012 * s));
  plate(body, headW - 0.025 * s, 0.026 * s, headD - 0.035 * s, 0, top + 0.013 * s, zc);
  plate('dark', headW + 0.004 * s, 0.006 * s, headD + 0.004 * s, 0, top - 0.034 * s, zc);
  for (const side of [-1, 1]) {
    const x = side * headW / 2, facing = side > 0 ? 'x+' as const : 'x-' as const, h = headH * 0.52, y = headY - headH * 0.10;
    plate(body, 0.012 * s, h, 0.26 * s, x + side * 0.003 * s, y, zc - 0.02 * s, 0, 0, 0, () => bevelled(0.012 * s, h, 0.26 * s, 0.004 * s, 0.004 * s));
    for (const dz of [-0.110, 0.110]) for (const dy of [-0.34, 0.34]) fitting('dark', () => boltHead(facing, 0.0065 * s, 0.006 * s),
      0.013 * s, 0.013 * s, 0.013 * s, x + side * 0.009 * s, y + dy * h, zc + (dz - 0.02) * s);
    for (const dy of [-0.18, 0, 0.18]) plate('dark', 0.010 * s, 0.008 * s, 0.150 * s, x + side * 0.011 * s, y + dy * h, zc - 0.02 * s);
  }
  // the windows' dark bezel plate and the objectives in it
  const faceH = headH - 0.060 * s, faceY = headY - 0.020 * s;
  plate('dark', 0.320 * s, faceH, 0.014 * s, 0.02 * s, faceY, front + 0.004 * s, 0, 0, 0, () => bevelled(0.320 * s, faceH, 0.014 * s, 0.010 * s, 0.004 * s));
  for (const [x, y, r, sides] of [[-0.080, 0.014, 0.052, 20], [0.050, 0.030, 0.032, 14], [0.020, -0.052, 0.020, 12]] as const) {
    const ey = headY + y * s * Math.min(1, headH / (0.30 * s));
    fitting('dark', () => turned([[(r + 0.011) * s, -0.004 * s], [(r + 0.011) * s, 0.014 * s], [(r + 0.007) * s, 0.022 * s], [r * s, 0.022 * s], [r * s, 0]], sides),
      (r + 0.011) * 2 * s, (r + 0.011) * 2 * s, 0.026 * s, x * s, ey, front + 0.010 * s);
    fitting('glass', () => turned([[(r + 0.001) * s, 0], [r * 0.72 * s, 0.006 * s], [0, 0.008 * s]], sides),
      r * 2 * s, r * 2 * s, 0.010 * s, x * s, ey, front + 0.013 * s);
  }
  // the hood's cheeks (its roof is the station's own brow or cover)
  for (const side of [-1, 1]) plate(body, 0.010 * s, faceH * 0.70, 0.060 * s, side * (headW / 2 - 0.006 * s), top - 0.016 * s - faceH * 0.35, front + 0.022 * s, 0, 0, 0,
    () => cutPlate([[-0.030 * s, -faceH * 0.35], [-0.010 * s, -faceH * 0.35], [0.030 * s, faceH * 0.10], [0.030 * s, faceH * 0.35], [-0.030 * s, faceH * 0.35]], 0.010 * s));
  plate(body, headW - 0.004 * s, 0.012 * s, 0.070 * s, 0, top - 0.014 * s, front + 0.018 * s);
  // Paired protected work/identification lights share the forward EO face.
  for (const x of [0.105, 0.155]) {
    fitting('dark', () => turned([[0, -0.020 * s], [0.026 * s, -0.020 * s], [0.028 * s, 0.018 * s], [0.023 * s, 0.018 * s], [0.021 * s, 0.006 * s], [0, 0.006 * s]], 12),
      0.056 * s, 0.056 * s, 0.040 * s, x * s, headY - 0.062 * s, front + 0.022 * s);
    fitting('glass', () => cylZ(0.0215 * s, 0.006 * s, 12), 0.043 * s, 0.043 * s, 0.006 * s, x * s, headY - 0.062 * s, front + 0.030 * s);
  }
  // the sealed connector and its cable down to the bearing plate
  const cx = headW * 0.22, back = zc - headD / 2;
  fitting('dark', () => turned([[0, -0.024 * s], [0.012 * s, -0.024 * s], [0.012 * s, -0.010 * s], [0.017 * s, -0.008 * s], [0.017 * s, 0.003 * s]], 10),
    0.034 * s, 0.034 * s, 0.050 * s, cx, headY - headH * 0.14, back);
  fitting('dark', () => KIT.xform(sweptTube([[cx, headY - headH * 0.14, back - 0.020 * s], [cx, headY - headH * 0.22, back - 0.036 * s],
    [cx * 0.8, headY - headH * 0.46, back - 0.010 * s], [cx * 0.7, headY - headH * 0.5 + 0.004 * s, back + 0.040 * s]], 0.007 * s, 5, 8), -cx, -headY + headH * 0.3, -back),
    0.05 * s, headH * 0.4, 0.09 * s, cx, headY - headH * 0.3, back);
}

/** Release 230: the gun's M2 (the fleet's Browning construction in its remote form, at the station's datum) and the
 * receiver's half-width at its rear, where the cradle's side plates stand. */
function americanRwsGun(context: AmericanRwsBuildContext): { readonly layout: PintleLayout; readonly dy: number; readonly dz: number } {
  const { recY, s } = context;
  const probe = createPintleLayout({cls:'m2',scale:s,remote:true,ammo:false,mount:'external-cradle',feed:'left'},{add(){}});
  const dz = 0.16 * s - probe.recZ, dy = recY - probe.trunY;
  const barrelLength = 1.223 * s - dz - probe.trunZ - 0.10 * probe.s - MG_CLASSES.m2.flashL * probe.s - 0.011;
  return { layout: createPintleLayout({cls:'m2',scale:s,remote:true,ammo:false,mount:'external-cradle',feed:'left',barrelLength},{add(){}}), dy, dz };
}

/** Release 230: the station's trunnion, outward from the receiver's side (as |x|): the cradle's side plate, 2.5 mm of
 * air, the bearing ring on the bracket's inner face (its flats 1.7 mm off the pin), and the bracket. */
function americanRwsTrunnion(context: AmericanRwsBuildContext, receiverHalfW: number): { readonly plateIn: number; readonly plateOut: number;
  readonly ringIn: number; readonly ringT: number; readonly bracketIn: number; readonly bracketOut: number; readonly pinR: number;
  readonly boreIn: number; readonly boreOut: number; readonly seg: number } {
  const { s } = context, seg = 20, pinR = 0.012 * s;
  const plateIn = receiverHalfW + 0.004 * s, plateOut = plateIn + 0.014 * s, ringIn = plateOut + 0.0025, ringT = 0.010 * s;
  const bracketIn = ringIn + ringT - 0.001;
  return { plateIn, plateOut, ringIn, ringT, bracketIn, bracketOut: bracketIn + 0.016 * s, pinR, seg,
    boreIn: (pinR + 0.0017) / Math.cos(Math.PI / seg), boreOut: pinR + 0.012 * s };
}

/** The cradle (`cradle`: its saddle, side plates and trunnion pins) and the gun (`gun`: release 230, everything that
 * recoils inside it). */
function addAmericanRwsWeaponSystem(context: AmericanRwsBuildContext, cradle: FittingParts, gun: FittingParts): void {
  const { box, cylX } = KIT;
  const { headW, headY, recY, s, standard } = context;
  // 2026-10-11 (fleet-weapons lane, round 3b; wave 348b's critics on the SEPv3's station: "flat untextured grey boxes
  // with a plain rod barrel"): the M2 is the fleet's Browning construction in its remote form (receiver with feed cover
  // and feedway, solenoid at the back plate, perforated barrel support, heavy barrel, flash hider), its receiver centred
  // where the receiver block stood (z 0.16 s) on the station's bore line, its muzzle at the published 1.223 s, carried by
  // a cradle saddle on the head's roof; it was a receiver box, a cover plate and two plain tubes.
  const { layout: probe, dy, dz } = americanRwsGun(context);
  const layout = createPintleLayout({cls:'m2',scale:s,remote:true,ammo:false,mount:'external-cradle',feed:'left',
    barrelLength:probe.barrelLength},{
    add(_slot:string,geometry:THREE.BufferGeometry,x=0,y=0,z=0,rx=0,ry=0,rz=0){
      gun.add('dark',KIT.xform(geometry,x,y,z,rx,ry,rz),0,dy,dz);
    },
  });
  addPintleReceiver(layout);
  addPintleBarrel(layout);
  // release 230: the saddle rides the cradle under the receiver's rear (its top 0.5 mm under the receiver's floor line, a
  // slide fit), the side plates stand from it past the pivot beside the receiver, and their pins turn in the brackets'
  // bearings (2 mm short of the brackets)
  const receiverBottom = dy + layout.bodyBottom;
  cradle.add('dark', box(0.16 * s, 0.030 * s, 0.16 * s), 0, receiverBottom - 0.0005 - 0.015 * s, 0.04 * s);
  const { plateIn, plateOut, bracketIn, pinR } = americanRwsTrunnion(context, layout.bodyW / 2);
  // each plate's front stops 2 mm behind whatever of the gun runs back past the receiver's side over the recoil stroke
  // (the retracting slide's handle), and never nearer the pin than 1.5 mm
  const triangles = fittingTriangles(gun), plateBottom = receiverBottom - 0.0005 - 0.026 * s, plateTop = recY + 0.030 * s;
  for (const side of [-1, 1]) {
    let front = 0.04 * s;
    for (let t = 0; t < triangles.length; t += 9) {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity;
      for (let k = 0; k < 9; k += 3) {
        const x = side * triangles[t + k]!, y = triangles[t + k + 1]!;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, triangles[t + k + 2]!);
      }
      if (x1 < plateIn - 0.002 || x0 > plateOut + 0.002 || y1 < plateBottom || y0 > plateTop) continue;
      front = Math.min(front, z0 - RIDING_CRADLE_RECOIL_M - 0.002);
    }
    front = Math.max(front, pinR + 0.0015);
    cradle.add('dark', box(plateOut - plateIn, plateTop - plateBottom, front + 0.04 * s),
      side * (plateIn + plateOut) / 2, (plateTop + plateBottom) / 2, (front - 0.04 * s) / 2);
    const pinIn = plateOut - 0.004 * s, pinOut = bracketIn - 0.002;
    cradle.add('dark', cylX(pinR, pinOut - pinIn, 12), side * (pinIn + pinOut) / 2, recY, 0);
  }
  // the armoured coffin on the station's left (release 230: its inner face 2 mm clear of the head's side, or of the
  // standard head's brow), riding with the gun
  const coffinIn = Math.max(0.165 * s, (standard ? headW + 0.09 * s : headW) / 2 + 0.002);
  // roof-guns-292: the coffin is an issue ammunition box in the army's drab (with its belt's brass in the same mesh)
  const canY = headY + context.headDrop / 2 + 0.008 * s, canX = -(coffinIn + 0.118 * s);
  issueCan(gun, s, [canX, canY, -0.01 * s], [0.226, 0.250, 0.330], -1);
  // its bracket off the receiver's flank, both arms ahead of the trunnion's fixed bracket (one passed through it)
  for (const dz of [-0.012, 0.045]) gun.add('dark', bevelled((coffinIn - 0.050 * s), 0.024 * s, 0.032 * s, 0.006 * s, 0.004 * s),
    -(coffinIn + 0.060 * s) / 2, recY - 0.004 * s, dz * s + 0.09 * s);
  const lid = canY + 0.145 * s, hang = recY + 0.004 * s - lid; // the hanger from both arms' ends down to the box's lid
  if (hang > 0.006 * s) gun.add('dark', bevelled(0.056 * s, hang, 0.086 * s, 0.004 * s, 0.003 * s), -(coffinIn + 0.014 * s), lid + hang / 2, 0.1065 * s);
  gun.add('dark', box(0.10 * s, 0.10 * s, 0.18 * s),
    -0.17 * s, recY - 0.02 * s, 0.24 * s, 0, -0.22, 0);
  // the belt lies in an open channel from the box to the receiver, a round in every link
  const beltStart = -(coffinIn + 0.040 * s);
  for (let index = 0; index < 8; index++) {
    const t = index / 7;
    const x = beltStart * (1 - t);
    const y = recY + (-0.025 + t * 0.030) * s;
    const z = (0.175 + t * 0.045) * s, roll = -0.08 + t * 0.13;
    gun.add('dark', box(Math.max(0.034 * s, -beltStart / 7 * 1.06), 0.040 * s, 0.030 * s), x, y, z, 0, 0, roll);
    gun.add(MG_AMMO_CAN_SLOT, stationRound(s), x - Math.sin(roll) * 0.0285 * s, y + 0.0275 * s, z);
  }
  // the receiver's guard frame: two cut uprights and a tie bar, ending at the receiver's floor line over the head
  for (const side of [-1, 1]) {
    gun.add('dark', cutPlate([[-0.024 * s, -0.095 * s], [0.024 * s, -0.095 * s], [0.017 * s, 0.070 * s], [0.017 * s, 0.095 * s], [-0.017 * s, 0.095 * s], [-0.017 * s, 0.070 * s]], 0.020 * s, 0.003 * s),
      side * 0.165 * s, recY + 0.0125 * s, 0.105 * s, 0, 0, side * 0.115);
    gun.add('dark', boltHead(side > 0 ? 'x+' : 'x-', 0.007 * s, 0.006 * s), side * 0.1705 * s, recY + 0.070 * s, 0.105 * s);
  }
  gun.add('dark', bevelled(0.355 * s, 0.028 * s, 0.034 * s, 0.006 * s, 0.004 * s), 0, recY + 0.105 * s, 0.105 * s);
  // the sight tower: a bevelled head with its hood, round objective, latched side cover and connector
  const serviceY = recY + 0.105 * s, tx = 0.205 * s, tz = -0.065 * s;
  // (in the ammunition box's drab: the gun group draws steel and drab, no third mesh)
  const tower = MG_AMMO_CAN_SLOT;
  gun.add(tower, bevelled(0.175 * s, 0.205 * s, 0.165 * s, 0.018 * s, 0.010 * s), tx, serviceY, tz);
  gun.add(tower, bevelled(0.190 * s, 0.018 * s, 0.200 * s, 0.006 * s, 0.006 * s), tx, serviceY + 0.108 * s, tz + 0.012 * s);
  gun.add(tower, bevelled(0.012 * s, 0.120 * s, 0.110 * s, 0.004 * s, 0.004 * s), tx + 0.0905 * s, serviceY - 0.010 * s, tz);
  for (const dz of [-0.034, 0.034]) gun.add('dark', box(0.010 * s, 0.030 * s, 0.018 * s), tx + 0.099 * s, serviceY + 0.040 * s, tz + dz * s);
  gun.add('dark', bevelled(0.030 * s, 0.044 * s, 0.084 * s, 0.006 * s, 0.004 * s), 0.168 * s, serviceY - 0.068 * s, 0.053 * s); // its arm off the guard frame (it hung 1 cm clear)
  gun.add('dark', bevelled(0.150 * s, 0.150 * s, 0.012 * s, 0.010 * s, 0.003 * s), tx, serviceY + 0.012 * s, tz + 0.0845 * s);
  gun.add('dark', turned([[0.052 * s, 0], [0.050 * s, 0.018 * s], [0.041 * s, 0.018 * s], [0.041 * s, 0.004 * s], [0, 0.004 * s]], 18), tx, serviceY + 0.022 * s, tz + 0.089 * s);
  gun.add('dark', turned([[0, -0.026 * s], [0.012 * s, -0.026 * s], [0.012 * s, -0.010 * s], [0.017 * s, -0.008 * s], [0.017 * s, 0.003 * s]], 10), tx, serviceY - 0.030 * s, tz - 0.0825 * s);
}

/** Release 230: the trunnion brackets on the head (on its top cover, or the standard head's brow), each with its bearing
 * ring round the cradle's pin. */
function addAmericanRwsTrunnions(context: AmericanRwsBuildContext): void {
  const { headH, headY, parts, recY, s, standard } = context;
  const { layout } = americanRwsGun(context);
  const { ringIn, ringT, bracketIn, bracketOut, boreIn, boreOut, seg } = americanRwsTrunnion(context, layout.bodyW / 2);
  const foot = headY + headH / 2 + (standard ? 0.051 : 0.026) * s - 0.004, top = recY + boreOut;
  for (const side of [-1, 1]) {
    parts.add('dark', KIT.box(bracketOut - bracketIn, top - foot, 0.05 * s), side * (bracketIn + bracketOut) / 2, (top + foot) / 2, 0);
    parts.add('dark', place(machinedRing(boreIn, boreOut, ringT, 0.002 * s, seg), 0, 0, 0, 0, 0, Math.PI / 2),
      side * (ringIn + ringT / 2) + ringT / 2, recY, 0);
  }
}

function addAmericanRwsVariantArmor(context: AmericanRwsBuildContext): void {
  const { cylY } = KIT;
  const {
    armored, body, headD, headH, headW, headY, hunter, low, recY, s, standard,
  } = context;
  const { plate, fitting, underCoffin } = americanRwsYaw(context);
  if (standard) {
    // Baseline M1A2 station: open service cheeks and a narrow sensor brow.
    // It keeps the TTS-derived gun/head anatomy while remaining visibly
    // lighter than the TUSK compact and SEP armored installations.
    // round 5 (contact receipt): the brow rests on the head's top cover (it hovered 3 cm over it) and carries
    // stations where it bears on the cover
    plate(body, headW + 0.09 * s, 0.025 * s, headD + 0.05 * s,
      0, headY + headH / 2 + 0.0385 * s, 0.04 * s, 0, 0, 0,
      () => new THREE.BoxGeometry(headW + 0.09 * s, 0.025 * s, headD + 0.05 * s, 3, 1, 3));
    for (const side of [-1, 1]) {
      if (underCoffin(side)) continue;
      plate('dark', 0.025 * s, headH * 0.68, headD + 0.03 * s,
        side * (headW / 2 + 0.030 * s), headY - 0.02 * s, 0.04 * s,
        0, 0, side * 0.055);
    }
  } else if (armored) {
    plate(body, headW + 0.16 * s, 0.030 * s, headD + 0.10 * s,
      0, recY + 0.105 * s, 0.08 * s);
    for (const side of [-1, 1]) {
      if (underCoffin(side)) continue;
      plate(body, 0.035 * s, headH + 0.27 * s, headD + 0.08 * s,
        side * (headW / 2 + 0.06 * s), headY + 0.08 * s, 0.04 * s,
        0, 0, side * 0.06);
      // (release 268 builder E, the floating-kit class: the side shield stood 4 cm off the head on nothing; two stand-off
      // blocks from the head's side carry it, fore and aft, ending 1 mm short of its back so neither cuts the other)
      const standOff = 0.0425 * s - 0.001;
      for (const dz of [-0.11, 0.11]) {
        plate('dark', standOff, 0.035 * s, 0.05 * s,
          side * (headW / 2 + standOff / 2), headY + 0.08 * s, (0.04 + dz) * s);
      }
    }
  } else if (hunter) {
    // (release 230: the sensor box keeps its place against the head's top, and its mast stands outboard of the service
    // tower's swing)
    const headTop = headY + headH / 2;
    plate(body, 0.25 * s, 0.28 * s, 0.25 * s,
      0.31 * s, headTop - 0.09 * s, 0.00);
    plate('glass', 0.15 * s, 0.13 * s, 0.022 * s,
      0.31 * s, headTop - 0.08 * s, 0.137 * s);
    fitting('detail', () => cylY(0.045 * s, 0.060 * s, 0.10 * s, 14), 0.12 * s, 0.10 * s, 0.12 * s,
      0.36 * s, headTop + 0.10 * s, 0.00);
  } else if (low) {
    for (const side of [-1, 1]) {
      if (underCoffin(side)) continue;
      plate(body, 0.030 * s, headH + 0.08 * s, headD + 0.04 * s,
        side * (headW / 2 + 0.015 * s), headY, 0.04 * s);
      }
  }
}

function assembleAmericanRws(context: AmericanRwsBuildContext): THREE.Group {
  const { opts, parts, variant } = context;
  const fitting = fitAssemble('pintleMG', parts, opts);
  fitting.name = `fitting_americanRws_${variant}`;
  fitting.userData.americanRwsFamily = 'm551a1-tts-derived-v1';
  fitting.userData.browningDerivedStandard = 'cot-browning-family-v2';
  fitting.userData.stationVariant = variant;
  fitting.userData.remoteControlled = true;
  fitting.userData.weaponName = 'Browning M2HB';
  fitting.userData.caliberMm = 12.7;
  fitting.userData.finishStandard = 'continuous-fitting-paint';
  fitting.userData.hasVisibleFeedBelt = true;
  fitting.userData.hasWorkLights = true;
  fitting.userData.hasSteelReceiverGuard = true;
  fitting.userData.machineGunFinish = 'gunmetal';
  fitting.userData.hasConnectedFeed = true;
  fitting.userData.hasEngineeredCradle = true;
  fitting.userData.firingAxis = '+Z';
  fitting.userData.barrelAxisLocal = [0, 0, 1];
  fitting.userData.barrelElevationRad = 0;
  return fitting;
}

// The riding-station sweeps below pose every candidate triangle at every pitch step. They hold each section in two
// scratch buffers (up to 7 xyz corners: a triangle gains at most one corner per clip) instead of a fresh array per corner
// per pose, which was most of a cold US tank's build (click-perf-248); every value is computed exactly as before.
const SWEEP_A = new Float64Array(21), SWEEP_B = new Float64Array(21), sweepCorner = new THREE.Vector3();
/** Triangle t of T (xyz triples) posed by M into `out`; returns its corner count, 3. */
function sweepTriangle(T: ArrayLike<number>, t: number, M: THREE.Matrix4, out: Float64Array): number {
  for (let k = 0; k < 9; k += 3) {
    sweepCorner.set(T[t + k]!, T[t + k + 1]!, T[t + k + 2]!).applyMatrix4(M);
    out[k] = sweepCorner.x; out[k + 1] = sweepCorner.y; out[k + 2] = sweepCorner.z;
  }
  return 3;
}
/** The part of polygon `poly` (its `count` corners) where dir * (corner[axis] - bound) >= 0, into `out`; returns its count. */
function clipSweep(poly: Float64Array, count: number, axis: number, bound: number, dir: number, out: Float64Array): number {
  let n = 0;
  for (let i = 0; i < count; i++) {
    const p = i * 3, q = ((i + 1) % count) * 3, dp = dir * (poly[p + axis]! - bound), dq = dir * (poly[q + axis]! - bound);
    if (dp >= 0) { out[n * 3] = poly[p]!; out[n * 3 + 1] = poly[p + 1]!; out[n * 3 + 2] = poly[p + 2]!; n++; }
    if (dp * dq < 0) {
      const u = dp / (dp - dq);
      for (let k = 0; k < 3; k++) out[n * 3 + k] = poly[p + k]! + (poly[q + k]! - poly[p + k]!) * u;
      n++;
    }
  }
  return n;
}

// (2026-10-25, lockdown-251) Most posed triangles lie wholly on one side of a sweep's first clip, and clip to nothing:
// these tests find them from their corners alone, posed by Vector3.applyMatrix4's own arithmetic (the corners
// sweepTriangle would write, to the bit), before the triangle is posed and clipped. A clip whose corners are all on its
// far side keeps none, and one whose corners are all past the opposite bound keeps them all for the next clip to drop,
// so a skipped triangle is one the clips empty. A clip that can meet corners an earlier clip interpolated (a rounding
// past the originals) keeps SWEEP_MISS_MARGIN_M. The riding-station sweeps were most of a US tank's builder step (a
// 721 ms task on a desktop Garage switch, 2.8 s on a 4x phone).
const SWEEP_MISS_MARGIN_M = 1e-9;
/** Axis `axis` of corner T[i..i+2] posed by the matrix elements `e`, as Vector3.applyMatrix4 computes it. An affine
 * pose (the sweeps' turns and translations) skips the divide: applyMatrix4's w is then exactly 1 for a finite corner,
 * and the sum times 1 is the sum. */
function posedAxis(T: ArrayLike<number>, i: number, e: ArrayLike<number>, axis: number): number {
  const x = T[i]!, y = T[i + 1]!, z = T[i + 2]!;
  const v = e[axis]! * x + e[4 + axis]! * y + e[8 + axis]! * z + e[12 + axis]!;
  if (e[3] === 0 && e[7] === 0 && e[11] === 0 && e[15] === 1) return v;
  return v * (1 / (e[3]! * x + e[7]! * y + e[11]! * z + e[15]!));
}
/** Whether triangle t posed by `e` clips to nothing against lo then hi on `axis` (clipSweep's dir 1, then -1). */
function sweepMissesSlab(T: ArrayLike<number>, t: number, e: ArrayLike<number>, axis: number, lo: number, hi: number): boolean {
  const a = posedAxis(T, t, e, axis), b = posedAxis(T, t + 3, e, axis), c = posedAxis(T, t + 6, e, axis);
  return (a - lo < 0 && b - lo < 0 && c - lo < 0) || (a - hi > 0 && b - hi > 0 && c - hi > 0);
}
/** sweptLow's z clips (after its x clips, so within the margin). Its x clips are not tested: a pitch turn keeps x, and
 * the candidates already meet the footprint's x span. */
function sweepMissesFootprint(T: ArrayLike<number>, t: number, e: ArrayLike<number>, z0: number, z1: number): boolean {
  const a = posedAxis(T, t, e, 2), b = posedAxis(T, t + 3, e, 2), c = posedAxis(T, t + 6, e, 2);
  return Math.max(a, b, c) < z0 - SWEEP_MISS_MARGIN_M || Math.min(a, b, c) > z1 + SWEEP_MISS_MARGIN_M;
}

/** Release 230: the lowest a riding station's moving parts come over the footprint x0..x1, z0..z1 (fitting frame) through
 * the pitch range and the recoil stroke (Infinity where nothing passes over it); `reach` bounds the distance from the
 * pivot's axis of the points that matter, so the poses step finely enough that none moves more than the air between two. */
function sweptLow(moving: RidingStationMoving, x0: number, x1: number, z0: number, z1: number, reach: number): number {
  const { pivotY, pivotZ, stroke, triangles: T } = moving, air = RIDING_STATION_AIR_M;
  const candidates: number[] = [];
  for (let t = 0; t < T.length; t += 9) {
    const a = Math.min(T[t]!, T[t + 3]!, T[t + 6]!), b = Math.max(T[t]!, T[t + 3]!, T[t + 6]!);
    if (b >= x0 - air && a <= x1 + air) candidates.push(t);
  }
  const step = Math.min(Math.PI / 180, air / Math.max(reach, 0.01));
  const poses: number[] = [];
  for (let e = RIDING_STATION_PITCH[0]; e < RIDING_STATION_PITCH[1]; e += step) poses.push(e);
  poses.push(RIDING_STATION_PITCH[1]);
  let low = Infinity;
  const clips = [[0, x0, 1], [0, x1, -1], [2, z0, 1], [2, z1, -1]] as const, skip = z0 <= z1;
  for (const e of poses) for (const r of stroke > 0 ? [0, stroke] : [0]) {
    const turn = new THREE.Matrix4().makeRotationX(-e), pivot = new THREE.Matrix4().makeTranslation(0, pivotY, pivotZ);
    const full = pivot.clone().multiply(turn).multiply(new THREE.Matrix4().makeTranslation(0, -pivotY, -pivotZ));
    const gunM = pivot.clone().multiply(turn).multiply(new THREE.Matrix4().makeTranslation(0, -pivotY, -pivotZ - r));
    for (const t of candidates) {
      const M = t / 9 < moving.gunTriangles ? gunM : full;
      if (skip && sweepMissesFootprint(T, t, M.elements, z0, z1)) continue;
      let poly = SWEEP_A, spare = SWEEP_B, count = sweepTriangle(T, t, M, poly);
      for (const [axis, bound, dir] of clips) {
        count = clipSweep(poly, count, axis, bound, dir, spare);
        const posed = poly; poly = spare; spare = posed;
        if (!count) break;
      }
      for (let i = 0; i < count; i++) low = Math.min(low, poly[i * 3 + 1]!);
    }
  }
  return low;
}

/** Release 230: how much lower the head (its top cover, or the standard head's brow) must stand to keep twice the air
 * from everything that moves over it. */
function americanRwsHeadDrop(context: AmericanRwsBuildContext, moving: RidingStationMoving): number {
  const { headD, headH, headW, headY, recY, s, standard } = context;
  const halfW = (standard ? headW + 0.09 * s : headW) / 2, halfD = (standard ? headD + 0.05 * s : headD) / 2, z = 0.04 * s;
  const top = headY + headH / 2 + (standard ? 0.051 : 0.026) * s, foot = headY - headH / 2;
  const low = sweptLow(moving, -halfW, halfW, z - halfD, z + halfD, Math.hypot(recY - foot, Math.abs(z) + halfD));
  // twice the air, so the plates drawn there keep theirs from the sweep (ridingYawPlate)
  return Math.max(0, top - (low - 2 * RIDING_STATION_AIR_M));
}

/** Moves weapon parts from the fitting's frame into the pitch group's (its origin on the pivot). */
function pitchFrameParts(sets: readonly FittingParts[], pivotY: number, rise=0, pivotZ=0): void {
  for(const set of sets)for(const geos of Object.values(set.bySlot))for(const geometry of geos)geometry.translate(0,rise-pivotY,-pivotZ);
}
/** `recoil` (release 227 round 4, a riding cradle's gun): parts drawn in their own `auxiliaryWeaponRecoil` group under the
 * pitch group, at its origin, which the presentation slides back along the gun's axis on each shot. `inPitchFrame`: the
 * parts are already in the pitch frame (pitchFrameParts). */
function attachAuxiliaryWeapon(fitting: THREE.Group, parts: FittingParts, opts: FittingOptions, pivotY: number, rise=0, pivotZ=0, recoil?: FittingParts, inPitchFrame=false): void {
  if(!inPitchFrame)pitchFrameParts(recoil?[parts,recoil]:[parts],pivotY,rise,pivotZ);
  const weapon=fitAssemble('auxiliaryWeapon',parts,{...opts,rotation:[0,0,0]});
  weapon.name='auxiliaryWeaponPitch';weapon.position.set(0,pivotY,pivotZ);fitting.add(weapon);
  if(recoil){const gun=fitAssemble('auxiliaryWeapon',recoil,{...opts,rotation:[0,0,0]});gun.name='auxiliaryWeaponRecoil';weapon.add(gun);}
  fitting.userData.auxiliaryPivot=[0,pivotY,pivotZ];
  const bb=new THREE.Box3().setFromObject(fitting);
  fitting.userData.aabb={min:bb.min.toArray(),max:bb.max.toArray()};
  weapon.traverse(o=>{if(o instanceof THREE.Mesh)o.userData.appearanceRole='machineGun';});
}
function fittingAmericanRws(opts: FittingOptions = {}): THREE.Group {
  const cradle = fitParts(), gun = fitParts();
  // release 230: built once per option set (RIDING_STATION_PARTS)
  const key = `americanRws:${ridingCradleKey(opts)}`, stored = RIDING_STATION_PARTS.get(key);
  let context: AmericanRwsBuildContext;
  if (stored) {
    context = createAmericanRwsBuildContext(opts);
    restoreFittingParts(stored, [context.parts, cradle, gun]);
  } else {
    // release 230: the cradle and the gun first, then the head as low as their sweep asks, then the yaw stage round them
    const fleet = createAmericanRwsBuildContext(opts);
    addAmericanRwsWeaponSystem(fleet, cradle, gun);
    const moving = ridingStationMoving(cradle, gun, fleet.recY, 0, RIDING_CRADLE_RECOIL_M);
    context = createAmericanRwsBuildContext(opts, americanRwsHeadDrop(fleet, moving), moving);
    addAmericanRwsPedestal(context);
    addAmericanRwsSensorHead(context);
    addAmericanRwsTrunnions(context);
    addAmericanRwsVariantArmor(context);
    RIDING_STATION_PARTS.set(key, storeFittingParts([context.parts, cradle, gun]));
  }
  const fitting = assembleAmericanRws(context);
  fitting.userData.barrelAxisLocalY = context.recY;
  fitting.userData.muzzleLocalZ = 1.223 * context.s;
  attachAuxiliaryWeapon(fitting, cradle, opts, context.recY, 0, 0, gun);
  fitting.userData.auxiliaryRecoilM = RIDING_CRADLE_RECOIL_M;
  // the gun's steel (its receiver, barrel, belt and guard cage) is the station's machine gun
  const weaponMesh = fitting.getObjectByName('auxiliaryWeaponRecoil')?.children.find((child) => child.userData.fittingSlot === 'dark');
  if (weaponMesh) {
    weaponMesh.name = 'americanRwsMachineGun';
    weaponMesh.userData.appearanceRole = 'machineGun';
  }
  return fitting;
}

/**
 * Release 230 (the owner's field-equipment standard: nothing that moves passes through what does not): a remote station's
 * moving parts as its yaw stage sees them: the cradle's and the gun's triangles in the fitting's frame (the gun's first,
 * `gunTriangles` of them, recoiling `stroke` back along its axis inside the cradle), turning about the pivot
 * (0, pivotY, pivotZ) over the fleet's pitch range (machineGunGeometry.ts addPintleRidingCradle's: 0.18 rad down to
 * 0.76 rad up).
 */
interface RidingStationMoving {
  readonly triangles: Float64Array;
  readonly gunTriangles: number;
  readonly pivotY: number;
  readonly pivotZ: number;
  readonly stroke: number;
}
const RIDING_STATION_PITCH: readonly [number, number] = [-0.18, 0.76];
/** The air a riding station's yaw stage keeps from its moving parts (m; the fleet audit asks 1.5 mm). */
const RIDING_STATION_AIR_M = 0.002;

function ridingStationMoving(cradle: FittingParts, gun: FittingParts, pivotY: number, pivotZ: number, stroke: number): RidingStationMoving {
  const g = fittingTriangles(gun), c = fittingTriangles(cradle), triangles = new Float64Array(g.length + c.length);
  triangles.set(g); triangles.set(c, g.length);
  return { triangles, gunTriangles: g.length / 9, pivotY, pivotZ, stroke };
}

/**
 * Release 230: where a riding station's moving parts pass through a placed yaw-stage plate over the pitch range and the
 * recoil stroke. The plate is cut through its `thin` local axis (0 x, 1 y, 2 z): the rectangle in its face (the other two
 * axes in order, as [a0, b0, a1, b1]) round every section of the moving parts through the plate's slab
 * (RIDING_STATION_AIR_M either side) that meets the face, widened by the same air and clipped to the face, or null where
 * nothing passes. The poses step finely enough that no point within the plate's reach moves more than the air between two
 * of them; only the triangles that reach the plate's span across and round the pivot are posed.
 */
function sweptPortRect(moving: RidingStationMoving, plate: PlatePlacement, thin = 2): [number, number, number, number] | null {
  const dims = [plate[0], plate[1], plate[2]], air = RIDING_STATION_AIR_M, { pivotY, pivotZ, stroke, triangles: T } = moving;
  const [fa, fb] = [0, 1, 2].filter((k) => k !== thin) as [number, number], ha = dims[fa]! / 2, hb = dims[fb]! / 2, hc = dims[thin]! / 2;
  const m = plateMatrix(plate), inv = m.clone().invert(), v = new THREE.Vector3();
  // the plate's reach: its x span and its distance from the pivot's axis
  let px0 = Infinity, px1 = -Infinity, rFar = 0, py0 = Infinity, py1 = -Infinity, pz0 = Infinity, pz1 = -Infinity;
  for (const cx of [-1, 1]) for (const cy of [-1, 1]) for (const cz of [-1, 1]) {
    v.set(cx * dims[0]! / 2, cy * dims[1]! / 2, cz * dims[2]! / 2).applyMatrix4(m);
    px0 = Math.min(px0, v.x); px1 = Math.max(px1, v.x); py0 = Math.min(py0, v.y); py1 = Math.max(py1, v.y); pz0 = Math.min(pz0, v.z); pz1 = Math.max(pz1, v.z);
    rFar = Math.max(rFar, Math.hypot(v.y - pivotY, v.z - pivotZ));
  }
  const rNear = Math.hypot(Math.max(0, py0 - pivotY, pivotY - py1), Math.max(0, pz0 - pivotZ, pivotZ - pz1));
  const candidates: number[] = [];
  for (let t = 0; t < T.length; t += 9) {
    let x0 = Infinity, x1 = -Infinity, r0 = Infinity, r1 = 0, edge = 0;
    for (let k = 0; k < 9; k += 3) {
      x0 = Math.min(x0, T[t + k]!); x1 = Math.max(x1, T[t + k]!);
      const r = Math.hypot(T[t + k + 1]! - pivotY, T[t + k + 2]! - pivotZ); r0 = Math.min(r0, r); r1 = Math.max(r1, r);
      const n = (k + 3) % 9; edge = Math.max(edge, Math.hypot(T[t + n]! - T[t + k]!, T[t + n + 1]! - T[t + k + 1]!, T[t + n + 2]! - T[t + k + 2]!));
    }
    if (x1 < px0 - air || x0 > px1 + air) continue;
    if (r1 + stroke < rNear - air || r0 - edge - stroke > rFar + air) continue;
    candidates.push(t);
  }
  if (!candidates.length) return null;
  const step = Math.min(Math.PI / 180, air / Math.max(rFar + stroke, 0.01));
  const poses: number[] = [];
  for (let e = RIDING_STATION_PITCH[0]; e < RIDING_STATION_PITCH[1]; e += step) poses.push(e);
  poses.push(RIDING_STATION_PITCH[1]);
  let a0 = Infinity, b0 = Infinity, a1 = -Infinity, b1 = -Infinity;
  const turn = new THREE.Matrix4(), full = new THREE.Matrix4(), pivot = new THREE.Matrix4().makeTranslation(0, pivotY, pivotZ);
  for (const e of poses) for (const r of stroke > 0 ? [0, stroke / 2, stroke] : [0]) {
    turn.makeRotationX(-e);
    // fitting frame -> pitch frame (and the recoil) -> turned -> fitting frame -> the plate's frame
    const gunM = inv.clone().multiply(pivot).multiply(turn).multiply(new THREE.Matrix4().makeTranslation(0, -pivotY, -pivotZ - r));
    full.copy(inv).multiply(pivot).multiply(turn).multiply(new THREE.Matrix4().makeTranslation(0, -pivotY, -pivotZ));
    for (const t of candidates) {
      const M = t / 9 < moving.gunTriangles ? gunM : full;
      if (sweepMissesSlab(T, t, M.elements, thin, -hc - air, hc + air)) continue;
      let poly = SWEEP_A, spare = SWEEP_B, count = sweepTriangle(T, t, M, poly);
      for (const [bound, dir] of [[-hc - air, 1], [hc + air, -1]] as const) {
        count = clipSweep(poly, count, thin, bound, dir, spare);
        const posed = poly; poly = spare; spare = posed;
        if (!count) break;
      }
      if (!count) continue;
      let qa0 = Infinity, qb0 = Infinity, qa1 = -Infinity, qb1 = -Infinity;
      for (let i = 0; i < count; i++) {
        const a = poly[i * 3 + fa]!, b = poly[i * 3 + fb]!;
        qa0 = Math.min(qa0, a); qa1 = Math.max(qa1, a); qb0 = Math.min(qb0, b); qb1 = Math.max(qb1, b);
      }
      if (qa1 < -ha - air || qa0 > ha + air || qb1 < -hb - air || qb0 > hb + air) continue;
      a0 = Math.min(a0, qa0); a1 = Math.max(a1, qa1); b0 = Math.min(b0, qb0); b1 = Math.max(b1, qb1);
    }
  }
  if (a0 > a1) return null;
  return [Math.max(-ha, a0 - air), Math.max(-hb, b0 - air), Math.min(ha, a1 + air), Math.min(hb, b1 + air)];
}

/**
 * A remote station's yaw-stage plate (`geometry`, a box w x h x d round its origin, placed). Release 230: on a riding
 * station (`moving`) the plate is cut through its thinnest dimension round its moving parts' sweep (sweptPortRect):
 * drawn as the plates round the port, the port's two sides and the strips beyond it, so a port at an edge is a notch and
 * a plate nothing passes through is the plate as authored; a strip under 12 mm is left off, and so is a plate left with
 * under a quarter of its face.
 */
function ridingYawPlate(parts: FittingParts, moving: RidingStationMoving | undefined, slot: string, geometry: () => THREE.BufferGeometry,
  w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
  const dims = [w, h, d], thin = d <= w && d <= h ? 2 : h <= w ? 1 : 0, [fa, fb] = [0, 1, 2].filter((k) => k !== thin) as [number, number];
  const port = moving ? sweptPortRect(moving, [w, h, d, x, y, z, rx, ry, rz], thin) : null;
  if (!port) { parts.add(slot, geometry(), x, y, z, rx, ry, rz); return; }
  const [pa0, pb0, pa1, pb1] = port, ha = dims[fa]! / 2, hb = dims[fb]! / 2;
  const pieces = ([[-ha, -hb, pa0, hb], [pa1, -hb, ha, hb], [pa0, -hb, pa1, pb0], [pa0, pb1, pa1, hb]] as const)
    .filter(([a0, b0, a1, b1]) => a1 - a0 >= 0.012 && b1 - b0 >= 0.012);
  if (pieces.reduce((area, [a0, b0, a1, b1]) => area + (a1 - a0) * (b1 - b0), 0) < 0.25 * 4 * ha * hb) return;
  // (release 268 builder E: a port that leaves the whole face uncut, a sweep that only grazes an edge, draws the plate as
  // authored, its own geometry; the HC brow's bearing stations were lost to a plain box, and the contact receipt read it
  // as crossing the head's cover)
  const [whole] = pieces, uncut = 1e-6;
  if (pieces.length === 1 && whole[0] <= -ha + uncut && whole[1] <= -hb + uncut && whole[2] >= ha - uncut && whole[3] >= hb - uncut) {
    parts.add(slot, geometry(), x, y, z, rx, ry, rz);
    return;
  }
  for (const [a0, b0, a1, b1] of pieces) {
    const size = [...dims], at = [0, 0, 0];
    size[fa] = a1 - a0; size[fb] = b1 - b0; at[fa] = (a0 + a1) / 2; at[fb] = (b0 + b1) / 2;
    parts.add(slot, KIT.xform(KIT.box(size[0]!, size[1]!, size[2]!), at[0]!, at[1]!, at[2]!), x, y, z, rx, ry, rz);
  }
}

/** A remote station's small yaw-stage fitting (a lamp, bolt, lens or bezel: `geometry`, within a box w x h x d round its
 * origin). Release 230: left off a riding station whose moving parts sweep through it. */
function ridingYawFitting(parts: FittingParts, moving: RidingStationMoving | undefined, slot: string, geometry: () => THREE.BufferGeometry,
  w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void {
  if (moving && sweptPortRect(moving, [w, h, d, x, y, z, rx, ry, rz])) return;
  parts.add(slot, geometry(), x, y, z, rx, ry, rz);
}

/**
 * AbramsX-inspired open-yoke remote machine-gun family.
 *
 * This is deliberately a different silhouette from the enclosed CROWS/FLW
 * stations above: the slew drum, two load-bearing fork arms, cross-shaft,
 * receiver rails, ammunition coffin and EO head remain visibly separate.
 * Host-specific variants change protection and sensor layout while retaining
 * the same mechanical load path. Origin is the mounting foot; +Z is fire.
 *
 * Release 230 (the owner's field-equipment standard: nothing that moves passes through what does not): an armed station
 * rides its cradle. Its fleet rig kept the cross-shaft and the recoil rails on the yaw stage, through the receiver and the
 * saddle at the pivot, and pitched the coffin through the ammunition side's fork arm and strut (0 mm, thousands of
 * crossing triangle pairs). Now the cradle (saddle, recoil rails, two side plates and their trunnion pins, and the
 * variant's under-gun lamps) pitches about the pivot, the trunnions turning in bearings on the fork arms' inner faces
 * where the cross-shaft ran; the gun (receiver, barrel, chute, coffin and its lid) recoils inside the cradle; the coffin
 * hangs just outboard of its fork arm, which carries no outer strut; the variant plates the coffin stood round on the
 * ammunition side are not drawn; and every other yaw-stage plate is cut round the moving parts' sweep (ridingYawPlate).
 * The pivot, bore and muzzle are the fleet rig's.
 */
interface OpenYokeBuildContext {
  readonly opts: FittingOptions;
  readonly variant: string;
  readonly sizeStandard: string;
  readonly s: number;
  readonly ammoSide: number;
  readonly sensorSide: number;
  readonly body: string;
  readonly hasWeapon: boolean;
  readonly parts: FittingParts;
  readonly yokeCenterY: number;
  readonly receiverY: number;
  readonly receiverZ: number;
  readonly roofSensor: boolean;
  readonly sensorX: number;
  readonly classicPanther: boolean;
  readonly panther: boolean;
  readonly twinOptics: boolean;
  readonly sensorY: number;
  /** Release 230: an armed station's moving parts, once its cradle and gun are drawn (the yaw stage is cut round them). */
  readonly moving?: RidingStationMoving;
  /** Release 230: an armed station's cradle (the variant's under-gun lamps ride it). */
  readonly cradle?: FittingParts;
}

function createOpenYokeContext(opts: FittingOptions): OpenYokeBuildContext {
  const variant = opts.variant || 'expeditionary';
  const sizeStandard = opts.sizeStandard || 'custom';
  // The M1A3 tower is the fleet reference: its weapon and open-yoke hardware
  // are authored at 1.28x. Hosts may change armor, optics and ammunition
  // layout, but a full-size station must not quietly become a miniature.
  const s = sizeStandard === 'm1a3-full-tower' ? 1.28 : (opts.scale || 1);
  const ammoSide = Math.sign(opts.ammoSide || -1);
  const sensorSide = Math.sign(opts.sensorSide || -ammoSide);
  // (2026-10-09, fleet-weapons lane: the default 'detail' body draws in the hull's camouflage on rendered builds, fitMat)
  const body = opts.bodySlot || 'detail';
  const hasWeapon = opts.weapon !== false;
  const parts = fitParts();
  const yokeCenterY = 0.385 * s;
  const receiverY = yokeCenterY + 0.018 * s;
  const receiverZ = 0.185 * s;
  const roofSensor = opts.sensorMount === 'roof';
  const sensorX = roofSensor ? 0 : sensorSide * 0.30 * s;
  const classicPanther = variant === 'kf51-panther';
  const panther = classicPanther || variant === 'kf51b-panther';
  const twinOptics = variant === 'korean-twin' || panther;
  const sensorY = roofSensor
    ? yokeCenterY + 0.31 * s
    : yokeCenterY + (variant === 'a6m-arctic' || panther ? 0.015 : 0.005) * s;
  return {
    opts,variant,sizeStandard,s,ammoSide,sensorSide,body,hasWeapon,parts,
    yokeCenterY,receiverY,receiverZ,roofSensor,sensorX,classicPanther,panther,
    twinOptics,sensorY,
  };
}

/** Release 230: an armed station's fork arm (box w x h x d, centred at x, y, z, leaning rz): its face towards the bore and
 * its outer face at the height y, and its outer face's farthest reach (the foot's outer corner), all as |x|. */
function openYokeArm(s: number): { readonly w: number; readonly h: number; readonly d: number; readonly x: number; readonly y: number;
  readonly z: number; readonly lean: number; readonly innerAt: (y: number) => number; readonly outer: number } {
  const w = 0.065 * s, h = 0.30 * s, d = 0.105 * s, x = 0.165 * s, y = 0.34 * s, z = -0.015 * s, lean = 0.075;
  // the arm on +X leans its head inboard (rz +lean): the inner face's point at height y
  const innerAt = (at: number): number => {
    const ly = (at - y + w / 2 * Math.sin(lean)) / Math.cos(lean);
    return x - w / 2 * Math.cos(lean) - ly * Math.sin(lean);
  };
  return { w, h, d, x, y, z, lean, innerAt, outer: x + w / 2 * Math.cos(lean) + h / 2 * Math.sin(lean) };
}

/** Release 230: an armed station's trunnion: the pin's radius, the bearing on each fork arm's inner face (its ring's
 * width), and the cradle side plates' outer face (2.5 mm inside the bearing), as |x|. */
function openYokeTrunnion(context: OpenYokeBuildContext): { readonly pinR: number; readonly ringIn: number; readonly ringOut: number;
  readonly ringT: number; readonly armInner: number; readonly plateOuter: number; readonly seg: number } {
  const { receiverY, s } = context, seg = 24, pinR = 0.018 * s, ringT = 0.016 * s;
  const armInner = openYokeArm(s).innerAt(receiverY);
  return { pinR, seg, ringT, armInner, ringIn: (pinR + 0.0017) / Math.cos(Math.PI / seg), ringOut: 0.045 * s,
    plateOuter: armInner - ringT + 0.001 - 0.0025 };
}

function addOpenYokeBase(context: OpenYokeBuildContext): void {
  const {cylX}=KIT;
  const {body,parts,s,yokeCenterY}=context;
  // Buried slew bearing and gearbox: every upper member resolves to this
  // broad roof foot, so the station never reads as a floating gun prop.
  // roof-guns-292 (Kevin, 2026-12-29: "make these older auto cannon/ auto turret / machine guns a lot more realistic"): the
  // drum is a flanged bearing housing with its bolt circle under a two-race slew ring, the gearbox is a bevelled case with
  // bolted covers, and each fork arm is a cut plate rounded over its trunnion, with a bearing cap outside and a bolted foot.
  parts.add(body,turnedY([[0,0],[0.270 * s,0],[0.270 * s,0.024 * s],[0.248 * s,0.034 * s],[0.245 * s,0.072 * s],[0,0.072 * s]],20));
  parts.add('dark',turnedY([[0.200 * s,0.066 * s],[0.243 * s,0.066 * s],[0.243 * s,0.078 * s],[0.232 * s,0.081 * s],[0.232 * s,0.086 * s],
    [0.241 * s,0.089 * s],[0.241 * s,0.098 * s],[0.200 * s,0.098 * s],[0.200 * s,0.066 * s]],20));
  for (let i=0;i<10;i++) {
    const at=(i + 0.5) / 10 * Math.PI * 2;
    parts.add('dark',boltHead('y+',0.0085 * s,0.008 * s),0.2585 * s * Math.cos(at),0.0285 * s,0.2585 * s * Math.sin(at));
  }
  parts.add(body,bevelled(0.34 * s,0.105 * s,0.30 * s,0.022 * s,0.016 * s),0,0.1375 * s,-0.015 * s);
  parts.add('dark',bevelled(0.28 * s,0.025 * s,0.24 * s,0.006 * s,0.006 * s),0,0.2025 * s,-0.015 * s);
  for (const face of [-1,1]) {
    parts.add(body,bevelled(0.17 * s,0.058 * s,0.012 * s,0.008 * s,0.003 * s),0,0.136 * s,(-0.015 + face * 0.1525) * s);
    for (const dx of [-0.070,0.070]) parts.add('dark',boltHead(face > 0 ? 'z+' : 'z-',0.007 * s,0.006 * s),dx * s,0.136 * s,(-0.015 + face * 0.1585) * s);
  }

  // Open fork, exposed cross-shaft and recoil rails are the AbramsX cues.
  // (release 230: an armed station's cross-shaft is its trunnion bearings below, its rails ride its cradle, and the
  // ammunition side's arm carries no outer strut where the coffin swings)
  const arm=openYokeArm(s), top=arm.h / 2, armOutline: XY[]=[[-0.072 * s,-top],[0.066 * s,-top],[0.066 * s,-top + 0.055 * s],[0.0525 * s,top - 0.115 * s],
    [0.0525 * s,top - 0.040 * s],[0.032 * s,top - 0.008 * s],[0.006 * s,top],[-0.022 * s,top],[-0.044 * s,top - 0.012 * s],[-0.056 * s,top - 0.040 * s]];
  for (const side of [-1,1]) {
    parts.add(body,cutPlate(armOutline,arm.w,0.007 * s),side * arm.x,arm.y,arm.z,0,0,side * arm.lean);
    // the foot's bolts and the trunnion's bearing cap stand on the arm's outer face, inside the coffin's clearance
    const outerAt=(y: number): number => arm.innerAt(y) + arm.w / Math.cos(arm.lean);
    const facing=side > 0 ? 'x+' as const : 'x-' as const;
    const cap=turnedX([[0.040 * s,-0.004 * s],[0.040 * s,0.007 * s],[0.034 * s,0.011 * s],[0,0.011 * s]],16);
    parts.add('dark',side > 0 ? cap : KIT.xform(cap,0,0,0,0,Math.PI),side * outerAt(0.403 * s),0.403 * s,0);
    if (!(context.hasWeapon && side === context.ammoSide)) {
      for (const [y,z] of [[0.225,-0.062],[0.225,0.026],[0.258,-0.062],[0.258,0.026]] as const) {
        parts.add('dark',boltHead(facing,0.007 * s,0.007 * s),side * outerAt(y * s),y * s,z * s);
      }
      // the elevation actuator: a cylinder on the arm's foot, its rod to the bearing cap, in place of the plain strut
      const strut=turnedY([[0,-0.125 * s],[0.0165 * s,-0.125 * s],[0.0165 * s,0.030 * s],[0.0125 * s,0.036 * s],[0.0085 * s,0.036 * s],[0.0085 * s,0.125 * s],[0,0.125 * s]],10);
      parts.add('dark',strut,side * 0.213 * s,0.345 * s,0.010 * s,0,0,side * 0.14);
    }
  }
  if (context.hasWeapon) {
    // release 230: a bearing on each fork arm's inner face, its ring 1 mm into the arm, round the cradle's trunnion pin
    // with 1.7 mm of air (the ring's flats taken out)
    const { ringIn, ringOut, ringT, armInner, seg } = openYokeTrunnion(context);
    for (const side of [-1,1]) {
      parts.add('dark',place(machinedRing(ringIn,ringOut,ringT,0.003 * s,seg),0,0,0,0,0,Math.PI / 2),
        side * (armInner + 0.001 - ringT / 2) + ringT / 2,context.receiverY,0);
    }
  }
  else {
    // round 4 (2026-10-11; wave 386's critics on the Puma S1 and Type 89 sight towers: "a black tube skewered through its
    // column"): the sensor head's pitch shaft stays inside the head; only its trunnion caps show, on the fork arms'
    // outer faces (round 3's slim spindle ran visibly across the whole fork).
    for (const side of [-1,1]) parts.add('dark',cylX(0.034 * s,0.022 * s,12),side * 0.208 * s,yokeCenterY,-0.015 * s);
  }
}

/**
 * The station's weapon: the cradle (`cradle`, the pitch group's parts) and the gun (`gun`, its recoil group's; release
 * 230: the receiver, barrel, chute, coffin and lid recoil together inside the cradle, as a riding pintle's gun and can do).
 */
function addOpenYokeWeapon(context: OpenYokeBuildContext, cradle: FittingParts, gun: FittingParts): void {
  if (!context.hasWeapon) return;
  const {box,cylX}=KIT;
  const {ammoSide,receiverY,receiverZ,s,yokeCenterY}=context;
  // 2026-10-08 (tank-accessories round 5; wave 253 on the SEPv3 station: "a shoebox with a gun stuck on its face,
  // with no sensor window detail, feed chute, cable run or flash hider, so it reads as a simplified toy"): the M2 in
  // the cradle is the fleet's Browning construction in its remote form (the M2HB's true receiver section, feed cover
  // and feedway, retracting slide, solenoid housing at the back plate, perforated barrel support, heavy barrel and
  // conical flash hider) instead of two boxes and a tube. Its receiver keeps the yoke's datum: the bore on
  // receiverY, the receiver's 0.43 s length ending at the trunnion, and the barrel run out to the published muzzle.
  // the station's weapon class (default the M2HB; the VT-4A1's station carries the QJC-88)
  const clsKey=isMgClass(context.opts.cls) ? context.opts.cls : 'm2', cls=MG_CLASSES[clsKey];
  const sigma=0.43 * s / cls.rec[2];
  const flash=cls.flashL * sigma;
  const layout=createPintleLayout({cls:clsKey,scale:sigma / cls.s,remote:true,ammo:false,mount:'external-cradle',
    feed:ammoSide > 0 ? 'left' : 'right',
    barrelLength:1.295 * s - (receiverZ + 0.215 * s) - 0.10 * sigma - flash - 0.011},{
    add(slot,geometry,x=0,y=0,z=0,rx=0,ry=0,rz=0){
      gun.add(slot === 'shadow' ? 'shadow' : 'dark',geometry,x,y,z,rx,ry,rz);
    },
  });
  const dy=receiverY - layout.trunY, dz=receiverZ - layout.recZ;
  const shifted={...layout,parts:{add(slot:string,geometry:THREE.BufferGeometry,x=0,y=0,z=0,rx=0,ry=0,rz=0){
    layout.parts.add(slot,KIT.xform(geometry,x,y,z,rx,ry,rz),0,dy,dz);
  }}};
  addPintleReceiver(shifted);
  addPintleBarrel(shifted);
  // the cradle saddle under the receiver, and (release 230) the recoil rails beside it, which ride the cradle; the cradle is
  // painted with the vehicle, as a riding pintle's is (critic CN-4), one mesh
  // (release 230: its top 0.5 mm under the receiver's floor line, a slide fit as a riding pintle's floor)
  cradle.add('detail',box(0.150 * s,0.030 * s,0.36 * s),0,receiverY - layout.trunY + layout.bodyBottom - 0.0155 * s,receiverZ);
  for (const side of [-1,1]) cradle.add('detail',box(0.032 * s,0.035 * s,0.42 * s),
    side * 0.090 * s,yokeCenterY - 0.045 * s,0.145 * s);
  // release 230: the cradle's two side plates, from the rails up past the pivot, and their trunnion pins through the fork
  // arms' bearings (4 mm short of the arms)
  const { pinR, armInner, plateOuter } = openYokeTrunnion(context), plateT = 0.016 * s;
  const plateBottom = yokeCenterY - 0.045 * s + 0.0175 * s - 0.004 * s, plateTop = receiverY + 0.040 * s;
  for (const side of [-1,1]) {
    cradle.add('detail',box(plateT,plateTop - plateBottom,0.09 * s),side * (plateOuter - plateT / 2),(plateTop + plateBottom) / 2,0);
    const pinIn = plateOuter - 0.004 * s, pinOut = armInner - 0.004;
    cradle.add('detail',cylX(pinR,pinOut - pinIn,16),side * (pinIn + pinOut) / 2,receiverY,0);
  }

  // Asymmetric ammunition coffin and its lid on the ammo side (release 230: hung 2 mm outboard of its fork arm's foot,
  // where it swings with the gun).
  const ammoX=ammoSide * Math.max(0.305 * s,openYokeArm(s).outer + 0.002 + 0.1225 * s);
  // roof-guns-292: the coffin is an issue ammunition box in the army's drab (with its belt's brass in the same mesh, so it
  // costs no draw): pressed ribs, a lid held by two toggle latches, a carrying handle and a retaining strap.
  issueCan(gun,s,[ammoX,yokeCenterY - 0.055 * s,0.015 * s],[0.245,0.255,0.31],ammoSide);
  // The feed chute: a flexible channel of hinged links from the coffin's lid rising over the cradle into the receiver's
  // feedway (it was a stair of loose blocks), its open floor dark where the belt runs.
  const lidTop=yokeCenterY + 0.0955 * s;
  const feedX=ammoSide * (layout.bodyW / 2 + 0.012 * sigma), feedY=receiverY + layout.bodyH * 0.12;
  const p0=[ammoX - ammoSide * 0.03 * s,lidTop - 0.01 * s,0.06 * s], p3=[feedX,feedY,receiverZ - 0.02 * s];
  // (release 230: an armed station's chute arcs 30 mm x s lower, under the brows its swing would cut, still over its arm)
  const apex=Math.max(lidTop,feedY) + 0.045 * s;
  const at=(t:number):number[]=>{
    const u=1 - t, p1=[p0[0],apex,p0[2]], p2=[p3[0] + ammoSide * 0.06 * s,apex,p3[2]];
    return [0,1,2].map((k)=>u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
  };
  const links=9;
  for (let index=0;index<links;index++) {
    const a=at(index / links), b=at((index + 1) / links);
    const mid=[0,1,2].map((k)=>(a[k] + b[k]) / 2), len=Math.hypot(b[0] - a[0],b[1] - a[1]) + 0.012 * s;
    const roll=Math.atan2(b[1] - a[1],b[0] - a[0]);
    gun.add('dark',box(len,0.016 * s,0.085 * s),mid[0],mid[1],mid[2],0,0,roll);
    // roof-guns-292: the belt lies in the open channel, a round in every link (they were flat dark strips)
    gun.add(MG_AMMO_CAN_SLOT,stationRound(s),mid[0] - Math.sin(roll) * 0.0145 * s,mid[1] + 0.0145 * s * Math.cos(roll),mid[2]);
  }
}

/** Release 230: the adds an open-yoke station's sensor head and armour draw through: plates cut round an armed station's
 * moving parts' sweep, small fittings left off where it passes (ridingYawPlate, ridingYawFitting), and the test for the
 * ammunition side's plates an armed station's coffin hangs over (not drawn). */
function openYokeYaw(context: OpenYokeBuildContext): {
  plate: (slot: string, w: number, h: number, d: number, x: number, y: number, z: number, rx?: number, ry?: number, rz?: number,
    geometry?: () => THREE.BufferGeometry) => void;
  fitting: (slot: string, geometry: () => THREE.BufferGeometry, w: number, h: number, d: number, x: number, y: number, z: number,
    rx?: number, ry?: number, rz?: number) => void;
  underCoffin: (side: number) => boolean;
} {
  const { parts, moving } = context;
  return {
    plate: (slot, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, geometry = () => KIT.box(w, h, d)) =>
      ridingYawPlate(parts, moving, slot, geometry, w, h, d, x, y, z, rx, ry, rz),
    fitting: (slot, geometry, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) =>
      ridingYawFitting(parts, moving, slot, geometry, w, h, d, x, y, z, rx, ry, rz),
    underCoffin: (side) => context.hasWeapon && Math.sign(side) === context.ammoSide,
  };
}

/** Release 230: how much lower a yaw-stage part under an armed station's gun (a lamp bar: w wide and d deep at x, z, its
 * top at `top`) stands than authored, so the cradle's and the gun's sweep keeps twice the air above it (0 when unarmed). */
function openYokeUnderSweep(context: OpenYokeBuildContext, w: number, d: number, x: number, z: number, top: number): number {
  const { moving, receiverY, s } = context;
  if (!moving) return 0;
  const low = sweptLow(moving, x - w / 2, x + w / 2, z - d / 2, z + d / 2, Math.hypot(receiverY - top + 0.1 * s, Math.abs(z) + d / 2));
  return Math.max(0, top - (low - 2 * RIDING_STATION_AIR_M));
}

/** Release 230: the highest a riding station's moving parts come over x0..x1 through the pitch range and the recoil stroke,
 * in `bin`-wide slices of z from z0 to z1 (fitting frame; -Infinity where nothing passes), each slice widened by one
 * either side (a clipped section's top is sampled along its edges). */
function sweptHighByZ(moving: RidingStationMoving, x0: number, x1: number, z0: number, z1: number, bin: number, reach: number): Float64Array {
  const { pivotY, pivotZ, stroke, triangles: T } = moving, air = RIDING_STATION_AIR_M, v = new THREE.Vector3();
  const n = Math.max(1, Math.ceil((z1 - z0) / bin)), high = new Float64Array(n).fill(-Infinity);
  const candidates: number[] = [];
  for (let t = 0; t < T.length; t += 9) {
    const a = Math.min(T[t]!, T[t + 3]!, T[t + 6]!), b = Math.max(T[t]!, T[t + 3]!, T[t + 6]!);
    if (b >= x0 - air && a <= x1 + air) candidates.push(t);
  }
  const clip = (poly: number[][], axis: number, bound: number, dir: number): number[][] => {
    const next: number[][] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!, q = poly[(i + 1) % poly.length]!, dp = dir * (p[axis]! - bound), dq = dir * (q[axis]! - bound);
      if (dp >= 0) next.push(p);
      if (dp * dq < 0) { const u = dp / (dp - dq); next.push([0, 1, 2].map((k) => p[k]! + (q[k]! - p[k]!) * u)); }
    }
    return next;
  };
  const step = Math.min(Math.PI / 180, air / Math.max(reach, 0.01));
  const poses: number[] = [];
  for (let e = RIDING_STATION_PITCH[0]; e < RIDING_STATION_PITCH[1]; e += step) poses.push(e);
  poses.push(RIDING_STATION_PITCH[1]);
  const mark = (y: number, z: number): void => {
    const k = Math.floor((z - z0) / bin);
    for (const j of [k - 1, k, k + 1]) if (j >= 0 && j < n && y > high[j]!) high[j] = y;
  };
  for (const e of poses) for (const r of stroke > 0 ? [0, stroke] : [0]) {
    const turn = new THREE.Matrix4().makeRotationX(-e), pivot = new THREE.Matrix4().makeTranslation(0, pivotY, pivotZ);
    const full = pivot.clone().multiply(turn).multiply(new THREE.Matrix4().makeTranslation(0, -pivotY, -pivotZ));
    const gunM = pivot.clone().multiply(turn).multiply(new THREE.Matrix4().makeTranslation(0, -pivotY, -pivotZ - r));
    for (const t of candidates) {
      const M = t / 9 < moving.gunTriangles ? gunM : full;
      let poly: number[][] = [0, 3, 6].map((o) => v.set(T[t + o]!, T[t + o + 1]!, T[t + o + 2]!).applyMatrix4(M).toArray());
      for (const [axis, bound, dir] of [[0, x0, 1], [0, x1, -1], [2, z0, 1], [2, z1, -1]] as const) {
        poly = clip(poly, axis, bound, dir);
        if (!poly.length) break;
      }
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i]!, q = poly[(i + 1) % poly.length]!, k = Math.max(1, Math.ceil(Math.abs(q[2]! - p[2]!) / (bin / 2)));
        for (let j = 0; j <= k; j++) mark(p[1]! + (q[1]! - p[1]!) * j / k, p[2]! + (q[2]! - p[2]!) * j / k);
      }
    }
  }
  return high;
}

/** Release 230: how far an armed station's roof sensor (its shelf, from z0 to z1 at x0..x1, its underside at `bottom`)
 * stands back so its gun elevates in front of it with twice the air (0 when unarmed or nothing reaches it). */
function openYokeRoofSensorBack(context: OpenYokeBuildContext, x0: number, x1: number, z0: number, z1: number, bottom: number): number {
  const { moving, receiverY, s } = context;
  if (!moving) return 0;
  const bin = 0.004, back = 0.5 * s, from = z0 - back;
  const high = sweptHighByZ(moving, x0, x1, from, z1, bin, Math.hypot(bottom - receiverY + 0.1 * s, back + z1));
  const limit = bottom - 2 * RIDING_STATION_AIR_M;
  let first = Infinity;
  for (let k = 0; k < high.length; k++) if (high[k]! > limit) { first = from + k * bin; break; }
  if (!Number.isFinite(first)) return 0;
  if (first <= from) throw new Error('KIT.fittings.openYokeRws: no place behind the gun clears its roof sensor');
  return Math.max(0, z1 - first);
}

function addOpenYokeSensorHead(context: OpenYokeBuildContext): void {
  if (context.opts.sensorHead === false) return;
  const {cylZ}=KIT;
  const {body,parts,roofSensor,s,sensorSide,sensorX,sensorY,twinOptics}=context;
  const {plate,fitting,underCoffin}=openYokeYaw(context);
  // release 230: an armed station's roof sensor stands back (its shelf, head and optics together) as far as its gun's
  // elevation asks, on the fork tip away from the coffin (the feed chute swings over the other); zb is that set-back
  const zb=roofSensor ? openYokeRoofSensorBack(context,-0.17 * s,0.17 * s,0.025 * s - 0.145 * s,0.025 * s + 0.145 * s,
    sensorY - 0.12 * s - 0.020 * s) : 0;
  // Independent EO/thermal head on the opposite cheek. Hosts with a proper
  // roof-seated panoramic tower can omit this compact side head so the weapon
  // has an unobstructed firing lane and the two systems remain visually
  // distinct.
  if (roofSensor) {
    // Carry the panoramic head from the fork tips. The unarmed variant has
    // no receiver above the shaft, so the former raised shelf floated here.
    const footY = 0.46 * s, shelfY = sensorY - 0.12 * s;
    for (const side of [-1, 1]) if (!underCoffin(side)) plate(body,
      0.055 * s, shelfY - footY, 0.105 * s,
      side * 0.145 * s, (footY + shelfY) / 2, -0.015 * s);
    plate(body,0.34 * s,0.040 * s,0.29 * s,
      0,shelfY,0.025 * s - zb);
  }
  const headH=(twinOptics ? 0.20 : 0.24) * s;
  plate(body,0.215 * s,headH,0.215 * s,sensorX,sensorY,0.055 * s - zb,0,0,0,
    () => bevelled(0.215 * s,headH,0.215 * s,0.022 * s,0.010 * s));
  plate(body,0.190 * s,0.024 * s,0.19 * s,sensorX,sensorY + (twinOptics ? 0.112 : 0.132) * s,0.055 * s - zb,0,0,0,
    () => bevelled(0.190 * s,0.024 * s,0.19 * s,0.008 * s,0.008 * s));
  // roof-guns-292: the head's outboard side carries a bolted access cover with cooling fins, its back a sealed connector
  const sideX=sensorX + sensorSide * 0.1075 * s, sideFacing=sensorSide > 0 ? 'x+' as const : 'x-' as const;
  plate(body,0.010 * s,headH * 0.62,0.140 * s,sideX + sensorSide * 0.003 * s,sensorY - 0.004 * s,0.050 * s - zb,0,0,0,
    () => bevelled(0.010 * s,headH * 0.62,0.140 * s,0.003 * s,0.003 * s));
  for (const dy of [-0.036,-0.012,0.012,0.036]) plate('dark',0.010 * s,0.008 * s,0.100 * s,sideX + sensorSide * 0.010 * s,sensorY + dy * s,0.050 * s - zb);
  for (const dy of [-1,1]) for (const dz of [-0.058,0.058]) fitting('dark',() => boltHead(sideFacing,0.006 * s,0.005 * s),
    0.012 * s,0.012 * s,0.012 * s,sideX + sensorSide * 0.008 * s,sensorY + dy * headH * 0.25,(0.050 + dz) * s - zb);
  fitting('dark',() => turned([[0,-0.024 * s],[0.012 * s,-0.024 * s],[0.012 * s,-0.010 * s],[0.017 * s,-0.008 * s],[0.017 * s,0.003 * s]],10),
    0.034 * s,0.034 * s,0.050 * s,sensorX,sensorY - 0.055 * s,-0.0525 * s - zb);
  const opticXs=twinOptics ? [-0.045,0.045] : [0];
  // roof-guns-292: a single head looks through a round thermal objective, as the CROWS family's does, in a turned barrel
  // with a stepped rim; the twin heads keep their pair of flat windows
  const objective=0.050 * s, objectiveY=sensorY + 0.022 * s;
  if (!twinOptics) {
    fitting('glass',() => turned([[objective + 0.001,0],[objective * 0.72,0.006 * s],[0,0.008 * s]],20),
      objective * 2,objective * 2,0.010 * s,sensorX,objectiveY,0.1665 * s - zb);
    fitting('dark',() => turned([[objective + 0.014 * s,-0.004 * s],[objective + 0.014 * s,0.012 * s],[objective + 0.009 * s,0.022 * s],[objective,0.022 * s],[objective,0]],20),
      objective * 2 + 0.028 * s,objective * 2 + 0.028 * s,0.030 * s,sensorX,objectiveY,0.1625 * s - zb);
    for (const dx of [-0.084,0.084]) for (const dy of [-0.098,0.082]) fitting('dark',() => boltHead('z+',0.0055 * s,0.005 * s),
      0.012 * s,0.012 * s,0.012 * s,sensorX + dx * s,sensorY + dy * s,0.1625 * s - zb);
  } else for (const dx of opticXs) {
    plate('glass',(twinOptics ? 0.065 : 0.125) * s,
      (twinOptics ? 0.075 : 0.105) * s,0.014 * s,
    sensorX + dx * s,sensorY + 0.018 * s,0.170 * s - zb);
  }
  fitting('glass',() => cylZ(0.026 * s,0.014 * s,10),0.052 * s,0.052 * s,0.014 * s,
    sensorX - sensorSide * 0.055 * s,sensorY - 0.075 * s,0.171 * s - zb);
  // Round 5 (wave 253: "no sensor window detail"): each aperture sits in a dark bezel proud of the face (the day/thermal
  // window, the laser rangefinder's port beside the small lens), under a sun hood, and the head's power and video
  // cable runs from its underside down the fork to the slew drum.
  const faceZ=0.055 * s + 0.1075 * s - zb;
  if (twinOptics) for (const dx of opticXs) {
    const w=(twinOptics ? 0.065 : 0.125) * s, h=(twinOptics ? 0.075 : 0.105) * s;
    plate('dark',w + 0.022 * s,h + 0.022 * s,0.010 * s,sensorX + dx * s,sensorY + 0.018 * s,faceZ + 0.003 * s);
  }
  fitting('dark',() => cylZ(0.036 * s,0.016 * s,12),0.072 * s,0.072 * s,0.016 * s,
    sensorX - sensorSide * 0.055 * s,sensorY - 0.075 * s,faceZ + 0.006 * s);
  fitting('dark',() => cylZ(0.022 * s,0.02 * s,10),0.044 * s,0.044 * s,0.02 * s,
    sensorX + sensorSide * 0.055 * s,sensorY - 0.075 * s,faceZ + 0.008 * s);
  fitting('glass',() => cylZ(0.014 * s,0.008 * s,10),0.028 * s,0.028 * s,0.008 * s,
    sensorX + sensorSide * 0.055 * s,sensorY - 0.075 * s,faceZ + 0.016 * s);
  // the sun hood rests on the head's lid and runs out over the window
  // (roof-guns-292: deeper, with a cheek each side, so the windows sit in its shade)
  plate(body,0.206 * s,0.012 * s,0.100 * s,sensorX,sensorY + (twinOptics ? 0.124 : 0.144) * s + 0.006 * s,
    faceZ - 0.004 * s);
  const hoodY=sensorY + headH / 2 - 0.012 * s;
  for (const side of [-1,1]) plate(body,0.010 * s,0.052 * s,0.050 * s,sensorX + side * 0.0985 * s,hoodY,faceZ + 0.021 * s,0,0,0,
    () => cutPlate([[-0.025 * s,-0.026 * s],[0.025 * s,0.012 * s],[0.025 * s,0.026 * s],[-0.025 * s,0.026 * s]],0.010 * s));
  if (!roofSensor) {
    parts.add('dark',sweptTube([[sensorX - sensorSide * 0.06 * s,sensorY - 0.11 * s,-0.02 * s],
      [sensorX - sensorSide * 0.13 * s,sensorY - 0.17 * s,-0.06 * s],[sensorSide * 0.17 * s,0.24 * s,-0.09 * s],
      [sensorSide * 0.15 * s,0.14 * s,-0.10 * s]],0.011 * s,6,10));
  }
}

function addOpenYokeSepv3Armor(context: OpenYokeBuildContext): void {
  const {cylX}=KIT;
  const {body,s,sensorSide,sensorX,sensorY,yokeCenterY}=context;
  const {plate,fitting,underCoffin}=openYokeYaw(context);
  // 2026-10-08 (tank-accessories round 5; wave 253: "a shoebox with a gun stuck on its face"): the M1A2C's CROWS-LP
  // carries its sensors and rangefinder beside the gun, not under it, and the gun runs in the open. The full-width
  // roof plate and the two tall cheeks that boxed the cradle in are gone; the sensor head takes its armour (a
  // sloped top plate over the head and an outboard cheek, both bolted to the fork), and a low splash guard runs along
  // the cradle's ammunition side.
  const sx=sensorX, headTop=sensorY + 0.132 * s + 0.012 * s;
  plate(body,0.27 * s,0.03 * s,0.27 * s,sx,headTop + 0.015 * s,0.055 * s,-0.10,0,0);
  plate(body,0.03 * s,0.30 * s,0.25 * s,sx + sensorSide * 0.124 * s,sensorY + 0.01 * s,0.055 * s,0,0,sensorSide * 0.06);
  for (const dz of [-0.08,0.08]) {
    fitting('dark',() => cylX(0.009 * s,0.012 * s,6),0.012 * s,0.018 * s,0.018 * s,
      sx + sensorSide * 0.141 * s,sensorY + 0.09 * s,0.055 * s + dz * s);
    fitting('dark',() => cylX(0.009 * s,0.012 * s,6),0.012 * s,0.018 * s,0.018 * s,
      sx + sensorSide * 0.141 * s,sensorY - 0.07 * s,0.055 * s + dz * s);
  }
  if (!underCoffin(-sensorSide)) plate(body,0.03 * s,0.08 * s,0.36 * s,-sensorSide * 0.205 * s,yokeCenterY - 0.07 * s,0.12 * s);
}

function addOpenYokeTuskArmor(context: OpenYokeBuildContext): void {
  const {cylZ}=KIT;
  const {body,hasWeapon,s,yokeCenterY}=context;
  const {plate,fitting}=openYokeYaw(context);
  // (release 230: an armed station's plates stand 6 mm further forward, clear of its receiver's slide handle)
  for (const side of [-1,1]) {
    // roof-guns-292: the plate on the sight's side stood square in front of its windows. As on the M153's own side armour it
    // is now a wing along the head's outboard side, on two standoffs, and leaves the windows clear.
    if (side === context.sensorSide && context.opts.sensorHead !== false && !context.roofSensor) {
      const facing=side > 0 ? 'x+' as const : 'x-' as const, wx=context.sensorX + side * 0.137 * s, wy=context.sensorY - 0.004 * s;
      const wing: readonly XY[]=[[-0.145 * s,-0.130 * s],[0.085 * s,-0.130 * s],[0.135 * s,-0.085 * s],[0.135 * s,0.095 * s],[0.100 * s,0.130 * s],[-0.110 * s,0.130 * s],[-0.145 * s,0.095 * s]];
      plate(body,0.018 * s,0.260 * s,0.290 * s,wx,wy,0.060 * s,0,0,0,() => cutPlate(wing,0.018 * s,0.004 * s));
      for (const dy of [-0.080,0.080]) {
        plate('dark',0.028 * s,0.022 * s,0.220 * s,context.sensorX + side * 0.118 * s,wy + dy * s,0.030 * s); // back to the wing's rear edge
        for (const dz of [-0.065,0.065]) fitting('dark',() => boltHead(facing,0.0085 * s,0.008 * s),0.018 * s,0.018 * s,0.018 * s,
          wx + side * 0.009 * s,wy + dy * s,(0.050 + dz) * s);
      }
      continue;
    }
    const px=side * 0.234 * s, py=yokeCenterY + 0.015 * s, pz=0.275 * s + (hasWeapon ? 0.006 : 0), turn=-side * 0.08;
    // roof-guns-292: the plate's corners are cut and its edges bevelled, a stiffener is bolted across its face; it stands 9 mm outboard, its inner edge clear of the gun's sweep
    plate(body,0.25 * s,0.25 * s,0.030 * s,px,py,pz,0,turn,0,() => bevelled(0.25 * s,0.25 * s,0.030 * s,0.030 * s,0.005 * s));
    const face=(dx: number,dy: number,dz: number): [number,number,number] =>
      [px + dx * s * Math.cos(turn) + dz * s * Math.sin(turn),py + dy * s,pz - dx * s * Math.sin(turn) + dz * s * Math.cos(turn)];
    plate(body,0.200 * s,0.026 * s,0.010 * s,...face(0,-0.070,0.0185),0,turn,0);
    for (const [dx,dy,dz] of [[-0.085,-0.070,0.0235],[0.085,-0.070,0.0235],[-0.104,0.094,0.015],[0.104,0.094,0.015]] as const) {
      fitting('dark',() => boltHead('z+',0.0085 * s,0.008 * s),0.018 * s,0.018 * s,0.018 * s,...face(dx,dy,dz),0,turn,0);
    }
  }
  // the paired lamps under the gun; an armed station's cradle sweeps that place, so (release 230) they stand on the fork
  // arms' fronts, 0.30 s up, their housings 1 mm into the arms
  const arm=openYokeArm(s), lampY=0.30 * s, lampZ=arm.z + arm.d / 2 + 0.020 * s - 0.001;
  for (const side of [-1,1]) {
    const x=hasWeapon ? side * (arm.x + (arm.y - lampY) * Math.tan(arm.lean)) : side * 0.095 * s;
    const y=hasWeapon ? lampY : yokeCenterY - 0.105 * s, z=hasWeapon ? lampZ : 0.265 * s;
    fitting('dark',() => cylZ(0.032 * s,0.040 * s,12),0.064 * s,0.064 * s,0.040 * s,x,y,z);
    fitting('glass',() => cylZ(0.024 * s,0.008 * s,12),0.048 * s,0.048 * s,0.008 * s,x,y,z + 0.024 * s);
  }
}

function addOpenYokeArcticArmor(context: OpenYokeBuildContext): void {
  const {body,s,sensorSide,sensorX,sensorY,yokeCenterY}=context;
  const {plate,underCoffin}=openYokeYaw(context);
  plate(body,0.29 * s,0.030 * s,0.25 * s,
    sensorX,sensorY + 0.148 * s,0.055 * s);
  if (!underCoffin(-sensorSide)) plate('dark',0.030 * s,0.18 * s,0.20 * s,
    -sensorX,yokeCenterY - 0.05 * s,0.06 * s);
}

function addOpenYokeA7vArmor(context: OpenYokeBuildContext): void {
  const {body,s,yokeCenterY}=context;
  const {plate}=openYokeYaw(context);
  plate(body,0.58 * s,0.030 * s,0.28 * s,
    0,yokeCenterY + 0.135 * s,0.035 * s);
  // (release 230: the lamp bar under an armed station's gun stands below its cradle's sweep, openYokeUnderSweep)
  const drop=openYokeUnderSweep(context,0.44 * s,0.028 * s,0,0.23 * s,yokeCenterY - 0.105 * s + 0.0375 * s);
  plate('dark',0.44 * s,0.075 * s,0.028 * s,
    0,yokeCenterY - 0.105 * s - drop,0.23 * s);
}

function addOpenYokePumaArmor(context: OpenYokeBuildContext): void {
  const {body,s,yokeCenterY}=context;
  const {plate,underCoffin}=openYokeYaw(context);
  // Puma S1 signature: a narrow arrow brow, tall faceted yoke cheeks and a
  // central recoil bridge echo the RCT30 turret without widening the roof
  // footprint. This station is deliberately independent of the panoramic
  // optics tower fitted on the opposite side of the roof.
  plate(body,0.46 * s,0.034 * s,0.27 * s,
    0,yokeCenterY + 0.145 * s,0.025 * s);
  plate('detail',0.28 * s,0.026 * s,0.035 * s,
    0,yokeCenterY + 0.172 * s,0.175 * s);
  for (const side of [-1,1]) {
    if (underCoffin(side)) continue;
    plate(body,0.042 * s,0.23 * s,0.25 * s,
      side * 0.265 * s,yokeCenterY + 0.018 * s,0.020 * s,
      0,-side * 0.10,side * 0.14);
  }
}

function addOpenYokeLightTigerArmor(context: OpenYokeBuildContext): void {
  const {body,s,yokeCenterY}=context;
  const {plate,underCoffin}=openYokeYaw(context);
  // Light Tiger signature: split low shoulders and clipped outer guards
  // create a lighter Japanese demonstrator silhouette while preserving the
  // same real bearing/yoke/receiver load path.
  for (const side of [-1,1]) {
    plate(body,0.20 * s,0.034 * s,0.29 * s,
      side * 0.12 * s,yokeCenterY + 0.140 * s,0.020 * s,
      0,0,-side * 0.08);
    if (!underCoffin(side)) plate('detail',0.032 * s,0.18 * s,0.22 * s,
      side * 0.255 * s,yokeCenterY + 0.005 * s,0.035 * s,
      0,-side * 0.08,side * 0.12);
  }
  // (release 230: the bar under an armed station's gun stands below its cradle's sweep, openYokeUnderSweep)
  const drop=openYokeUnderSweep(context,0.30 * s,0.032 * s,0,0.235 * s,yokeCenterY - 0.118 * s + 0.0225 * s);
  plate('dark',0.30 * s,0.045 * s,0.032 * s,
    0,yokeCenterY - 0.118 * s - drop,0.235 * s);
}

function addOpenYokeKoreanArmor(context: OpenYokeBuildContext): void {
  const {s,yokeCenterY}=context;
  const {plate,underCoffin}=openYokeYaw(context);
  for (const side of [-1,1]) {
    if (underCoffin(side)) continue;
    // round 5 (contact receipt): the plates are bolted to the fork arms (they stood 3 cm off them)
    plate('detail',0.028 * s,0.16 * s,0.27 * s,
      side * 0.215 * s,yokeCenterY - 0.04 * s,0.045 * s,
      0,0,side * 0.12,() => new THREE.BoxGeometry(0.028 * s,0.16 * s,0.27 * s,1,2,4));
  }
}

function addOpenYokePantherArmor(context: OpenYokeBuildContext): void {
  const {body,classicPanther,s,sensorX,sensorY,yokeCenterY}=context;
  const {plate,fitting,underCoffin}=openYokeYaw(context);
  // Panther signature: a low arrow brow and two outward-canted armor
  // cheeks echo the main turret's faceting without hiding the open
  // mechanism. The base KF51 carries the denser demonstrator package:
  // three independently readable work lights, an elevated dual-channel
  // optic hood and two side warning apertures.
  plate(body,0.62 * s,0.035 * s,0.30 * s,
    0,yokeCenterY + 0.175 * s,0.035 * s,0,0,0);
  // 267 (accessory contact): the brow's lip is whole or not drawn (ridingYawFitting); cut round the sweep, its stub on the
  // ammunition side stood over the notch the coffin's swing takes out of the brow, touching nothing
  fitting('detail',() => KIT.box(0.44 * s,0.022 * s,0.025 * s),0.44 * s,0.022 * s,0.025 * s,
    0,yokeCenterY + 0.198 * s,0.188 * s);
  for (const side of [-1,1]) {
    if (underCoffin(side)) continue;
    plate(body,0.040 * s,0.27 * s,0.30 * s,
      side * 0.325 * s,yokeCenterY + 0.035 * s,0.030 * s,
      0,-side * 0.10,side * 0.16);
    plate('detail',0.026 * s,0.15 * s,0.22 * s,
      side * 0.365 * s,yokeCenterY - 0.015 * s,0.045 * s,
      0,-side * 0.10,side * 0.16);
  }
  if (!classicPanther) return;
  // (release 230: the lamp bar under an armed station's gun and its three lamps stand below its cradle's sweep,
  // openYokeUnderSweep)
  const drop=openYokeUnderSweep(context,0.50 * s,0.053 * s,0,0.2805 * s,yokeCenterY - 0.135 * s + 0.0525 * s);
  plate('dark',0.50 * s,0.105 * s,0.040 * s,
    0,yokeCenterY - 0.135 * s - drop,0.274 * s);
  // 267 (accessory contact): the bar rides a shelf off the gearbox's front face (its back 1 cm into the gearbox, its top
  // the bar's underside, under the bar's back half); dropped below the sweep, the bar had touched only its own lamps
  plate('dark',0.50 * s,0.015 * s,0.149 * s,
    0,yokeCenterY - 0.195 * s - drop,0.1995 * s);
  for (const x of [-0.155,0,0.155]) {
    plate('glass',0.105 * s,0.058 * s,0.014 * s,
      x * s,yokeCenterY - 0.135 * s - drop,0.300 * s);
  }
  plate(body,0.31 * s,0.075 * s,0.245 * s,
    sensorX,sensorY + 0.158 * s,0.048 * s);
  // 267 (accessory contact): each warning aperture's housing backs onto the sensor head's and cheek's front (it stood
  // 2 cm ahead of them); the ammunition side, whose cheek is not drawn, carries none (its housing was cut away by the
  // coffin's swing, leaving its lens alone in the air)
  for (const side of [-1,1]) {
    if (underCoffin(side)) continue;
    plate('dark',0.075 * s,0.085 * s,0.032 * s,
      side * 0.365 * s,yokeCenterY + 0.025 * s,0.196 * s,
      0,-side * 0.09,0);
    plate('glass',0.047 * s,0.050 * s,0.014 * s,
      side * 0.365 * s,yokeCenterY + 0.025 * s,0.217 * s,
      0,-side * 0.09,0);
  }
}

function addOpenYokeVariantArmor(context: OpenYokeBuildContext): void {
  if (context.variant === 'sepv3-armored') addOpenYokeSepv3Armor(context);
  else if (context.variant === 'tusk-urban') addOpenYokeTuskArmor(context);
  else if (context.variant === 'a6m-arctic') addOpenYokeArcticArmor(context);
  else if (context.variant === 'a7v-low') addOpenYokeA7vArmor(context);
  else if (context.variant === 'puma-s1-compact') addOpenYokePumaArmor(context);
  else if (context.variant === 'light-tiger-compact') addOpenYokeLightTigerArmor(context);
  else if (context.variant === 'korean-twin') addOpenYokeKoreanArmor(context);
  else if (context.panther) addOpenYokePantherArmor(context);
}

function openYokeTowerRise({ opts, sizeStandard }: OpenYokeBuildContext): number {
  return opts.towerRise ?? (sizeStandard === 'm1a3-full-tower' ? 0.18 : 0);
}

function applyOpenYokeTowerRise(context: OpenYokeBuildContext): number {
  const { torus } = KIT;
  const { body, parts, s } = context;
  const towerRise = openYokeTowerRise(context);
  if (towerRise <= 0) return towerRise;
  for (const geometries of Object.values(parts.bySlot)) {
    for (const geometry of geometries) geometry.translate(0, towerRise, 0);
  }
  // roof-guns-292: the riser stands on a bolted flange and carries a service cover on its rear
  const rAt=(y: number): number => (0.272 - 0.017 * y / towerRise) * s;
  parts.add(body, turnedY([[0,0],[0.285 * s,0],[0.285 * s,0.016 * s],[rAt(0.020 * s),0.022 * s],[rAt(towerRise),towerRise],[0,towerRise]],20));
  if (towerRise > 0.1) {
    const y=towerRise * 0.54, z=-rAt(y) - 0.001, h=towerRise * 0.52;
    parts.add(body, bevelled(0.150 * s,h,0.022 * s,0.008 * s,0.004 * s), 0, y, z);
    for (const dx of [-0.058,0.058]) for (const dy of [-0.34,0.34]) parts.add('dark', boltHead('z-',0.0065 * s,0.006 * s), dx * s, y + dy * h, z - 0.011 * s);
  }
  parts.add('dark', torus(0.245 * s, 0.018 * s, 22),
    0, towerRise - 0.010, 0);
  return towerRise;
}

function stampOpenYokeMetadata(
  fitting: THREE.Group,
  context: OpenYokeBuildContext,
  towerRise: number,
): void {
  const {
    ammoSide, classicPanther, hasWeapon, opts, panther, receiverY, roofSensor,
    s, sensorSide, sizeStandard, variant,
  } = context;
  fitting.name = `fitting_openYokeRws_${variant}`;
  fitting.userData.designFamily = 'abramsx-open-yoke-v1';
  fitting.userData.browningDerivedStandard = 'cot-browning-family-v2';
  fitting.userData.stationVariant = variant;
  fitting.userData.remoteControlled = true;
  fitting.userData.hasWeapon = hasWeapon;
  fitting.userData.weaponName = hasWeapon ? (opts.weaponName || '12.7 mm remote machine gun') : null;
  fitting.userData.caliberMm = hasWeapon ? (opts.caliberMm || 12.7) : null;
  fitting.userData.ammoSide = ammoSide;
  fitting.userData.sensorSide = sensorSide;
  fitting.userData.hasIntegratedSensorHead = opts.sensorHead !== false;
  fitting.userData.sensorMount = roofSensor ? 'roof' : 'side';
  fitting.userData.hasVisibleFeedBelt = hasWeapon;
  fitting.userData.hasConnectedFeed = hasWeapon;
  fitting.userData.hasEngineeredCradle = true;
  fitting.userData.hasWorkLights = panther;
  // 267: an armed base KF51 shows four (its ammunition side carries no warning aperture)
  fitting.userData.lightCount = classicPanther ? (hasWeapon ? 4 : 5) : (panther ? 2 : 0);
  fitting.userData.machineGunFinish = 'gunmetal';
  fitting.userData.firingAxis = hasWeapon ? '+Z' : null;
  fitting.userData.barrelAxisLocal = hasWeapon ? [0, 0, 1] : null;
  fitting.userData.barrelElevationRad = hasWeapon ? 0 : null;
  fitting.userData.muzzleLocalZ = hasWeapon ? 1.295 * s : null;
  fitting.userData.barrelAxisLocalY = hasWeapon ? receiverY + towerRise : null;
  fitting.userData.sizeStandard = sizeStandard;
  fitting.userData.scale = s;
  fitting.userData.towerRise = towerRise;
}

function fittingOpenYokeRws(opts: FittingOptions = {}): THREE.Group {
  const base=createOpenYokeContext(opts);
  const cradle=fitParts(), gun=fitParts();
  // release 230: an armed station is built once per option set (RIDING_STATION_PARTS)
  const key=base.hasWeapon ? `openYokeRws:${ridingCradleKey(opts)}` : '', stored=key ? RIDING_STATION_PARTS.get(key) : undefined;
  let context: OpenYokeBuildContext=base, towerRise: number;
  if (stored) {
    restoreFittingParts(stored,[base.parts,cradle,gun]);
    towerRise=openYokeTowerRise(base);
  } else {
    addOpenYokeBase(base);
    // release 230: an armed station's cradle and gun first, so its yaw stage is drawn round their sweep
    addOpenYokeWeapon(base,cradle,gun);
    if (base.hasWeapon) context={...base,cradle,moving:ridingStationMoving(cradle,gun,base.receiverY,0,RIDING_CRADLE_RECOIL_M)};
    addOpenYokeSensorHead(context);
    addOpenYokeVariantArmor(context);

    // The reference M1A3 station stands on a real powered riser rather than a
    // bearing plate alone. Lift the complete working assembly as one unit and
    // close the load path back to the roof with a broad, contiguous pedestal.
    // This adds height without inflating the weapon, sensors or side armor.
    towerRise = applyOpenYokeTowerRise(context);
    if (key) RIDING_STATION_PARTS.set(key,storeFittingParts([base.parts,cradle,gun]));
  }

  const fitting = fitAssemble('openYokeRws', context.parts, opts);
  stampOpenYokeMetadata(fitting, context, towerRise);
  attachAuxiliaryWeapon(fitting,cradle,opts,context.receiverY+towerRise,towerRise,0,context.hasWeapon ? gun : undefined);
  if (context.hasWeapon) fitting.userData.auxiliaryRecoilM=RIDING_CRADLE_RECOIL_M;
  const weaponMesh = fitting.children.find((child) => child.userData.fittingSlot === 'dark');
  if (context.hasWeapon && weaponMesh) {
    weaponMesh.name = 'openYokeRwsMachineGun';
    weaponMesh.userData.appearanceRole = 'machineGun';
  }
  return fitting;
}

/**
 * Open-lattice stowage rack with soft fill (§B3 dressing). The rack is a
 * complete welded structure (floor grid, outer fence, end returns, diagonal
 * braces and hull/turret mounting feet), never a gray/black slab standing in
 * for a basket. Tone-varied duffels/crates/tarp rolls sit inside the lattice.
 * Origin: center of the rack FLOOR plane; +z is the open/outboard face.
 * @param {object} opts
 *   mats; w=1.2 rack width; d=0.45 depth; h=0.30 rail height;
 *   posts   post count                     (default from width)
 *   rails   1..3 horizontal rails          (default 2)
 *   mesh    open wire-grid fence            (default true)
 *   fill    0..1 soft-fill density         (default 0.75; 0 = bare rack)
 *   seed, shadows, rotation
 * Envelope: x ±w/2, y 0..~1.35h with fill (0..h bare), z ±d/2 — see
 * group.userData.aabb.
 */
interface StowageRackFrameReceipt {
  readonly floorCross: number;
  readonly floorStrings: number;
  readonly nPosts: number;
}

/** The v3 frame (FittingOptions.frame): stowageFrame.ts's basket on the rack's envelope, its mount face at -d/2 and its
 *  outer face at +d/2, its floor's top at the old grid's, its top rail at the old top rail's height; the mounting pads in
 *  the old feet's slot, everything else in the frame's. */
function addStowageBasketFrame(parts: FittingParts, opts: FittingOptions, w: number, d: number, h: number,
  rails: number): StowageRackFrameReceipt {
  const r = basketFrame({ x0: -w / 2, x1: w / 2, face: -d / 2, back: d / 2, floor: 0.024, top: h * 0.95,
    style: opts.frameStyle ?? 'tube', midRails: Math.max(1, rails - 1), armDrop: Math.min(0.12, h * 0.4) },
  (part, g) => parts.add(part === 'mount' ? 'hull' : 'dark', g));
  return { floorCross: Math.max(2, Math.round(w / 0.35)) - 1, floorStrings: 0, nPosts: r.posts };
}

function addStowageRackFrame(
  parts: FittingParts,
  opts: FittingOptions,
  w: number,
  d: number,
  h: number,
  rails: number,
  rod: number,
): StowageRackFrameReceipt {
  // Round 4 (2026-10-07, wave 215 on the Type 99A: "the turret-rear cage is thick square bar like a roof rack"): the
  // fence is welded round tube, posts and rails a tube's width (6 sides), the wire grid thin round rod; the floor
  // lattice and the feet are the v2 rack's.
  const tube=rod * 0.5, railR=rod * 0.56, wire=Math.max(0.005, rod * 0.22);
  const zMount=-d / 2 + rod / 2;
  const zFace=d / 2 - rod / 2;
  // closed tube (an open end shows its inside, which the sealed check reads as an opening): six sides, a four-sided wire
  const bar=(a: readonly number[], b: readonly number[], r: number, seg = 6): void => {
    const start=new THREE.Vector3(a[0],a[1],a[2]), delta=new THREE.Vector3(b[0] - a[0],b[1] - a[1],b[2] - a[2]);
    const len=delta.length();
    if (len < 1e-6) return;
    const geometry=new THREE.CylinderGeometry(r,r,len,seg,1,false);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize()));
    geometry.translate(start.x + (b[0] - a[0]) / 2,start.y + (b[1] - a[1]) / 2,start.z + (b[2] - a[2]) / 2);
    parts.add('dark',geometry);
  };
  const addSideBrace=(x: number,y0: number,z0: number,y1: number,z1: number): void => bar([x,y0,z0],[x,y1,z1],tube * 0.85);

  // Floor lattice: cross-ribs and longitudinal stringers leave actual open
  // air between members. This is the silhouette the old full-size floor/back
  // boxes erased at rear and elevated three-quarter views.
  const floorY=rod / 2;
  const floorCross=Math.max(3,Math.min(8,Math.round(d / 0.12) + 1));
  const floorStrings=Math.max(3,Math.min(9,Math.round(w / 0.22) + 1));
  parts.add('dark',KIT.openRackGrid(w,d,rod,floorCross,floorStrings),0,floorY,0);

  // Fence: posts + rails on the outer face, short end rails closing the bay.
  const nPosts=Math.min(10,Math.max(2,opts.posts || Math.round(w / 0.22)));
  for (let i=0;i<nPosts;i++) {
    const x=-w / 2 + 0.02 + i * ((w - 0.04) / (nPosts - 1));
    bar([x,0,zFace],[x,h,zFace],tube);
  }
  const railYs=rails === 1
    ? [h * 0.95]
    : rails === 2 ? [h * 0.95,h * 0.45] : [h * 0.95,h * 0.70,h * 0.45];
  for (const ry of railYs) {
    bar([-w / 2,ry,zFace],[w / 2,ry,zFace],railR);
    for (const sx of [-1,1]) bar([sx * (w / 2 - railR),ry,-d / 2],[sx * (w / 2 - railR),ry,d / 2],railR);
  }
  for (const sx of [-1,1]) {
    const x=sx * (w / 2 - rod / 2);
    bar([x,0,zMount],[x,h,zMount],tube);
    // Triangulated end returns and two real mounting feet make the basket
    // visibly load-bearing instead of a floating rectangle.
    addSideBrace(x,rod,zFace,h * 0.94,zMount);
    addSideBrace(x,rod,zMount,h * 0.94,zFace);
    parts.add('hull',KIT.box(0.12,0.055,rod * 1.4),sx * (w * 0.31),
      0.035,zMount - rod * 0.25);
  }
  if (opts.mesh !== false) {
    // Open wire grid at the outer face. The former single box here was the
    // fleet-wide "gray square" proxy called out in visual review.
    const gridCols=Math.max(3,Math.min(12,Math.round(w / 0.14)));
    const gridRows=Math.max(2,Math.min(6,Math.round(h / 0.11)));
    const zg=zFace - rod * 0.62;
    for (let i=1;i<gridCols;i++) {
      const x=-w / 2 + i * (w / gridCols);
      bar([x,h * 0.11,zg],[x,h * 0.93,zg],wire,4);
    }
    for (let i=1;i<gridRows;i++) {
      const y=h * 0.12 + i * (h * 0.76 / gridRows);
      bar([-w * 0.485,y,zg],[w * 0.485,y,zg],wire,4);
    }
  }
  return {floorCross,floorStrings,nPosts};
}

/** Radial segments of the rack's rolls (2026-10-07, round 3: ten sides read as facets up close). */
const RACK_ROLL_SEG = 16;

// 2026-10-05 (tank-accessories lane): the rack's load in the sewn / molded grammar of the newest equipment
// (accessoryPrimitives.ts): nailed crates with steel bands, rolled bedrolls with their rolled layers showing, sewn
// duffels cinched by their straps with a lid flap and a front pocket, and a strapped tarp roll over the load. The
// random draws, slots, seats and envelopes are the v2 rack's.

/** A fabric part along +Z turned to lie along X, its pressed base on `floor`; straps on its cinch stations. */
function addRackFabric(parts: FittingParts, slot: string, spec: FabricSpec, x: number, floor: number, z: number,
  yaw: number, lean = 0): { lift: number; top: number } {
  // round 5: a load may lean over on its own axis (X) toward the fence or the turret; it is seated after the lean
  const body = place(place(fabricBody(spec), 0, 0, 0, 0, Math.PI / 2, 0), 0, 0, 0, lean, 0, 0);
  body.computeBoundingBox();
  const lift = floor - body.boundingBox!.min.y;
  const top = lift + body.boundingBox!.max.y;
  parts.add(slot, body, x, lift, z, 0, yaw, 0);
  for (const station of spec.cinch ?? []) {
    parts.add('dark', place(place(fabricStrap(spec, station), 0, 0, 0, 0, Math.PI / 2, 0), 0, 0, 0, lean, 0, 0), x, lift, z, 0, yaw, 0);
  }
  return { lift, top };
}

/**
 * A tie from a load's top over to the rack's outer top rail: a webbing run (a thin ribbon) with its hook block on the
 * rail. Round 4 (2026-10-07, wave 216 on the Strv 103A's tail rack: loads "sit loose, unstrapped").
 */
function addRackTie(parts: FittingParts, x: number, yTop: number, zTop: number, railY: number, railZ: number, yaw: number,
  zEdge?: number, yEdge = yTop - 0.012): void {
  // round 5: a tie that runs down to a rail below the load's top first runs over the top to the load's front edge
  // (`zEdge`, `yEdge`: where the strap leaves the load), then down to the rail, rather than straight through the load
  const run = (y0: number, z0: number, y1: number, z1: number): void => {
    const dy = y1 - y0, dz = z1 - z0, len = Math.hypot(dy, dz);
    if (len < 0.02) return;
    parts.add('dark', place(block(0.03, 0.004, len), 0, 0, 0, Math.atan2(-dy, dz), 0, 0), x, (y0 + y1) / 2, (z0 + z1) / 2, 0, yaw, 0);
  };
  if (zEdge !== undefined && zEdge > zTop + 0.02 && railY < yEdge - 0.02) {
    run(yTop, zTop, yEdge, zEdge);
    run(yEdge, zEdge, railY, railZ);
  } else run(yTop, zTop, railY, railZ);
  parts.add('dark', block(0.036, 0.02, 0.018), x, railY - 0.006, railZ - 0.004, 0, yaw, 0);   // hook on the rail
}

/**
 * One load in the rack. Round 4 (2026-10-07, wave 215 on the M60A1: "the canvas bundles in the rack are rigid logs with
 * no sag or cinch"; wave 216 on the Strv 103A: "an orange block with two olive rods jutting from a hole is no
 * identifiable kit", "the dome and drum sit loose, unstrapped"): soft loads settle onto the rack floor (flattened
 * bases), pinch under their webbing (a fifth of the section) and are tied over to the outer rail; every soft load is
 * the issue canvas; the crate's bands wrap it a few millimetres proud instead of standing as plates.
 */
function addStowageRackBundle(
  parts: FittingParts,
  rng: () => number,
  w: number,
  d: number,
  h: number,
  index: number,
  count: number,
  rod = 0.024,
  railYs: readonly number[] = [h * 0.95],
): { soft: boolean; top: number } {
  // Round 5 (2026-10-08; wave 255 on the Type 99A: "the cage load is tidy and symmetrical: tilt it, let it sag, and lash
  // it"; the coordinator: "canvas tan, faded olive, black rubber"): every load turns further on the floor and sits
  // forward or back in the bay, the crate tips onto one edge, the soft loads lean over and slump by their own amounts,
  // every fourth is a black rubberized bag in place of a fourth olive one, and the crate is lashed to the rail too. The
  // loads keep clear of the end returns' braces (the contact receipt: a crate stood through one on the M60A1).
  const x0=(count === 1 ? 0 : -w / 2 + 0.18 + index * ((w - 0.36) / (count - 1)))
    + (rng() - 0.5) * 0.03;
  const slots=['canvasCloth','wood','canvasCloth','dark'];
  const slot=slots[index % slots.length];
  const yaw=(rng() - 0.5) * 0.36;
  const z=d * 0.04 + (rng() - 0.5) * d * 0.14;
  const railZ=d / 2 - 0.01;
  // round 5 (wave 256 on the Strv 103A: "rigid flat bars that stick up past the top of the bundle without wrapping it
  // or reaching a deck anchor"): a tie runs from the load's top down to the highest fence rail below it, or the floor
  const railFor=(top: number): number => Math.max(0.03, ...railYs.filter((ry) => ry <= top - 0.04));
  // the load's centre may come no nearer the end returns than its own half-width (turned) and the brace's tube
  const clampX=(halfW: number, halfD: number): number => {
    const reach=halfW * Math.abs(Math.cos(yaw)) + halfD * Math.abs(Math.sin(yaw));
    const room=Math.max(0, w / 2 - rod * 1.6 - reach);
    return THREE.MathUtils.clamp(x0, -room, room);
  };
  if (slot === 'wood') {
    const bw=0.24 + rng() * 0.06;
    const bh=0.16 + rng() * 0.05;
    const bd=d * 0.62;
    const tilt=(rng() - 0.5) * 0.18;                       // tipped onto one edge (about Z)
    const x=clampX(bw / 2, bd / 2);
    const cy=bh / 2 + 0.02 + Math.abs(Math.sin(tilt)) * bw / 2;
    // a nailed crate with two steel bands girdling it, 3 mm proud
    parts.add('wood',place(moldedBox(bw,bh,bd,0.008,1,0.006),0,0,0,0,0,tilt),x,cy,d * 0.02,0,yaw,0);
    // (round 5: a millimetre off the crate's faces, so no band face lies in a crate face; the contact receipt read the
    // shared faces as the crate cut by its own bands)
    for (const band of [-0.3,0.3]) {
      const bx=band * bw, t=0.003, wb=0.018, g=0.001;
      for (const [sx,sy,sz,py,pz] of [[wb,t,bd + 2 * (t + g),bh / 2 + g + t / 2,0],[wb,t,bd + 2 * (t + g),-bh / 2 - g - t / 2,0],
        [wb,bh + 2 * g,t,0,bd / 2 + g + t / 2],[wb,bh + 2 * g,t,0,-bd / 2 - g - t / 2]] as const) {
        parts.add('dark',place(place(block(sx,sy,sz),bx,py,pz),0,0,0,0,0,tilt),x,cy,d * 0.02,0,yaw,0);
      }
    }
    const top=cy + bh / 2 + Math.abs(Math.sin(tilt)) * bw / 2;
    const lid=cy + bh / 2 + 0.003;                          // the lid at the tie, the strap's thickness over it
    addRackTie(parts,x,lid,d * 0.02 + bd * 0.3,railFor(top),railZ,yaw,d * 0.02 + bd / 2 + 0.006,lid);
    return { soft: false, top };
  }
  if (index % 3 === 0) {
    const r=0.10 + rng() * 0.035;
    const len=0.22 + rng() * 0.10;
    const sag=0.22 + rng() * 0.2, lean=(rng() - 0.5) * 0.5;
    const x=clampX(len / 2 + 0.02, r);
    // a rolled bedroll settled on the floor bars: two straps pinch it, its rolled layers showing at the ends
    // 2026-10-07 (round 3: "rolls with eight visible facets"): sixteen sides and a wound spiral at each end
    const roll: FabricSpec = { len, hw: r, hh: r, exponent: 2.1, endScale: 0.92, endLength: 0.05, flatten: sag,
      wrinkle: 0.05, seg: RACK_ROLL_SEG, stations: 5, cinch: [-len * 0.22, len * 0.22], cinchDepth: 0.2, seed: 31 + index };
    const { lift, top }=addRackFabric(parts,slot,roll,x,0.02,z,yaw,lean);
    for (const end of [-1,1] as const) {
      parts.add('dark',place(place(rolledEndSpiral(r * 0.88,end * len / 2,end,16),0,0,0,0,Math.PI / 2,0),0,0,0,lean,0,0),
        x,lift,z,0,yaw,0);
    }
    addRackTie(parts,x,top - 0.004,z + r * 0.35,railFor(top),railZ,yaw,z + r * 0.7,top - r * 0.286 + 0.002);
    return { soft: true, top };
  }
  const bw=0.22 + rng() * 0.08;
  const bh=0.16 + rng() * 0.06;
  const bd=d * (0.46 + rng() * 0.16);
  const slump=0.3 + rng() * 0.25, crease=0.05 + rng() * 0.04;
  const x=clampX(bw / 2 + 0.02, bd / 2);
  // a sewn duffel lying across the rack, slumped onto the floor by its own amount: cinched by two straps, a lid flap over
  // its top, a pocket on its face, tied over to the outer rail
  const duffel: FabricSpec = { len: bw, hw: bd / 2 / 1.05, hh: bh / (2 + 0.05 - 0.82 * 0.32), exponent: 3,
    endScale: 0.62, endLength: 0.14, flatten: slump, wrinkle: crease, seg: 10, stations: 5,
    cinch: [-bw * 0.24, bw * 0.24], cinchDepth: 0.18, seed: 47 + index };
  const { top }=addRackFabric(parts,slot,duffel,x,0.02,z,yaw);
  const flap: FabricSpec = { len: bw * 0.62, hw: bd * 0.27, hh: 0.018, exponent: 3, endScale: 0.8, endLength: 0.1,
    flatten: 0.6, wrinkle: 0.03, seg: 8, stations: 4, seed: 53 + index };
  addRackFabric(parts,slot,flap,x,top - 0.022,z,yaw);
  const pocket: FabricSpec = { len: bw * 0.46, hw: 0.028, hh: bh * 0.22, exponent: 3.4, endScale: 0.7, endLength: 0.2,
    flatten: 0.3, wrinkle: 0.03, seg: 6, stations: 3, seed: 59 + index };
  const pocketGeometry=place(fabricBody(pocket),0,0,0,0,Math.PI / 2,0).translate(0,0.02 + bh * 0.42,bd * 0.47);
  parts.add(slot,pocketGeometry,x,0,z,0,yaw,0);
  addRackTie(parts,x,top - 0.006,z + bd * 0.3,railFor(top),railZ,yaw,z + bd * 0.46,top - bh * 0.3);
  return { soft: true, top };
}

function addStowageRackFill(
  parts: FittingParts,
  opts: FittingOptions,
  w: number,
  d: number,
  h: number,
  rng: () => number,
  rod = 0.024,
  railYs: readonly number[] = [h * 0.95],
): number {
  const fill=opts.fill ?? 0.75;
  if (fill <= 0) return 0;
  const count=Math.max(1,Math.round(fill * w / 0.26));
  let softBundleCount=0, loadTop=0;
  for (let index=0;index<count;index++) {
    const load=addStowageRackBundle(parts,rng,w,d,h,index,count,rod,railYs);
    if (load.soft) softBundleCount++;
    loadTop=Math.max(loadTop,load.top);
  }
  // One long tarp roll across wide racks, lying on the loads (round 4: it rested at a fixed height whatever was below,
  // a rigid log over a gap) with a 3 cm sag over its middle, pinched under its two straps and tied to the outer rail.
  if (w > 0.8 && fill >= 0.5) {
    const r=0.085, len=w * 0.55, axisY=Math.max(h * 0.62,loadTop) + r * 0.86;
    const tarp: FabricSpec = { len, hw: r, hh: r, exponent: 2.1, endScale: 0.92, endLength: 0.04, flatten: 0.12,
      wrinkle: 0.04, sag: 0.03, seg: RACK_ROLL_SEG, stations: 7, cinch: [-w * 0.16, w * 0.16], cinchDepth: 0.2, seed: 67 };
    const alongX=(geometry: THREE.BufferGeometry): THREE.BufferGeometry => place(geometry,0,0,0,0,Math.PI / 2,0);
    parts.add('canvasCloth',alongX(fabricBody(tarp)),0,axisY,d * 0.02);
    for (const station of tarp.cinch ?? []) {
      parts.add('dark',alongX(fabricStrap(tarp,station)),0,axisY,d * 0.02);
      addRackTie(parts,station,axisY + r * 0.8,d * 0.02 + r * 0.3,
        Math.max(0.03,...railYs.filter((ry) => ry <= axisY + r * 0.8 - 0.04)),d / 2 - 0.01,0);
    }
    for (const end of [-1,1] as const) parts.add('dark',alongX(rolledEndSpiral(r * 0.88,end * len / 2,end,18)),0,axisY,d * 0.02);
  }
  return softBundleCount;
}

function fittingStowageRack(opts: FittingOptions = {}): THREE.Group {
  const w = opts.w || 1.2, d = opts.d || 0.45, h = opts.h || 0.30;
  const rails = Math.min(3, Math.max(1, opts.rails || 2));
  const rng = fitRng(opts.seed ?? 1);
  const parts = fitParts();
  // round 4: bar stock capped at 2.4 cm (was 3.2 cm square, "thick square bar like a roof rack")
  const rod = Math.max(0.016, Math.min(0.024, Math.min(w, d, h) * 0.07));
  const {floorCross,floorStrings,nPosts}=opts.frame === 'v3'
    ? addStowageBasketFrame(parts,opts,w,d,h,rails)
    : addStowageRackFrame(parts,opts,w,d,h,rails,rod);
  const softBundleCount=addStowageRackFill(parts,opts,w,d,h,rng,rod,
    rails === 1 ? [h * 0.95] : rails === 2 ? [h * 0.95,h * 0.45] : [h * 0.95,h * 0.70,h * 0.45]);
  const fitting = fitAssemble('stowageRack', parts, opts);
  fitting.userData.designFamily = 'cot-open-lattice-bustle-v2';
  fitting.userData.openLattice = true;
  fitting.userData.solidProxyPanels = 0;
  fitting.userData.floorCrossMembers = floorCross;
  fitting.userData.floorStringers = floorStrings;
  fitting.userData.outerFencePosts = nPosts;
  fitting.userData.mountingFeet = 2;
  fitting.userData.softBundleCount = softBundleCount;
  fitting.userData.fabricProfiles = ['rolled-tarp', 'duffel', 'ruck-with-flap'];
  fitting.userData.loadFamily = 'cot-sewn-rack-load-v3';
  fitting.userData.rackEnvelope = { widthM: w, depthM: d, heightM: h };
  return fitting;
}

/**
 * Draped tow cable with end eyes + clamp blocks.
 * Origin: caller's local frame — `pts` are LOCAL [x,y,z] knots (>= 2), the
 * tube runs through them (CatmullRom, centripetal).
 * @param {object} opts  mats; pts (required); r=0.020; eyes=true; seg=20;
 *   tone 'dark'|'pale' (default 'dark'); seed, shadows, rotation
 */
function fittingTowCable(opts: FittingOptions = {}): THREE.Group {
  const pts = opts.pts;
  if (!pts || pts.length < 2) throw new Error('KIT.fittings.towCable: opts.pts (>= 2 local [x,y,z]) required');
  const r = opts.r || 0.020;
  const slot = opts.tone === 'pale' ? 'detail' : 'dark';
  const parts = fitParts();
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  // Round 5 (2026-10-08; wave 255 on the T-90M: "the tow-cable eye reads as a rubbery ring, not braided steel"): the
  // rope is laid wire (strandRope: its section swells on alternate sides and turns a sixth each span, so three strands
  // wind along the lay), and each end is a spliced eye: the rope itself turned back in a teardrop to a pressed steel
  // ferrule round both legs, in place of a fat torus and a block.
  const seg = opts.seg || 20;
  parts.add(slot, strandRope(new THREE.TubeGeometry(curve, seg, r, 6, false), curve, seg));
  if (opts.eyes !== false) {
    const up = new THREE.Vector3(0, 1, 0);
    for (const t of [0, 1]) {
      const p = curve.getPointAt(t);
      const out = curve.getTangentAt(t).multiplyScalar(t === 0 ? -1 : 1);
      // the eye lies in the plane of the rope and the level square to it: flat on a deck, flat along a plate's band
      const side = new THREE.Vector3().crossVectors(out, up);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      side.normalize();
      const at = (u: number, v: number): THREE.Vector3 => p.clone().addScaledVector(out, u).addScaledVector(side, v);
      const L = r * 7.5, W = r * 2.7;
      const loop = new THREE.CatmullRomCurve3([at(r * 0.4, r * 1.0), at(L * 0.42, W * 0.92), at(L * 0.84, W * 0.78), at(L, 0),
        at(L * 0.84, -W * 0.78), at(L * 0.42, -W * 0.92), at(r * 0.4, -r * 1.0)], false, 'centripetal');
      parts.add(slot, strandRope(new THREE.TubeGeometry(loop, 14, r * 0.92, 6, false), loop, 14));
      // the ferrule: a pressed sleeve round the throat, both legs and the rope's end inside it, in the rope's own draw
      // (a second slot cost every cable fitting a mesh and a draw)
      const ferrule = new THREE.CylinderGeometry(r * 2.2, r * 2.2, r * 3.6, 8, 1, false)
        .applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, out))
        .translate(p.x + out.x * r * 0.9, p.y + out.y * r * 0.9, p.z + out.z * r * 0.9);
      parts.add(slot, ferrule);
    }
  }
  return fitAssemble('towCable', parts, opts);
}

/**
 * Laid wire rope from a six-sided TubeGeometry along `curve` with `seg` spans (round 5): each ring's section swells on
 * alternate sides and turns a sixth from span to span, so three strands wind along the rope's lay and catch the light
 * as rope, not as a smooth hose. Same vertices and triangles.
 */
function strandRope(tube: THREE.TubeGeometry, curve: THREE.Curve<THREE.Vector3>, seg: number): THREE.BufferGeometry {
  const position = tube.getAttribute('position');
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, c);
    for (let j = 0; j <= 6; j++) {
      const k = i * 7 + j;
      v.fromBufferAttribute(position, k).sub(c).multiplyScalar(1 + 0.14 * Math.cos(Math.PI * j + 1.05 * i)).add(c);
      position.setXYZ(k, v.x, v.y, v.z);
    }
  }
  tube.computeVertexNormals();
  return tube;
}

/**
 * Jerry can row with retaining strap.
 * Origin: bottom center of the row; cans face +z.
 * @param {object} opts  mats; count=2; gap=0.05; slot='detail'
 *   ('detail' pale metal | 'canvasCloth' olive | 'hull' scheme-painted);
 *   strap=true; seed, shadows, rotation
 * Envelope: x ±(count*(0.16+gap))/2, y 0..0.49, z ±0.19 (2026-10-05: the shared pressed can).
 */
function fittingJerryCans(opts: FittingOptions = {}): THREE.Group {
  const requestedCount = Math.max(2, Math.floor(opts.count ?? 2));
  const count = requestedCount % 2 === 0 ? requestedCount : requestedCount + 1;
  const gap = opts.gap ?? 0.05;
  // owner 2026-08-06: cans read too bright fleet-wide in 'detail' pale
  // metal — default to the olive canvas tone; callers may still opt in.
  const slot = opts.slot || 'canvasCloth';
  const rng = fitRng(opts.seed ?? 1);
  const parts = fitParts();
  const pitchX = 0.16 + gap;
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * pitchX;
    const yaw = (rng() - 0.5) * 0.10;
    // 2026-10-05: the fleet's one pressed 20 L can (accessoryKits.ts jerrycanParts): the stamped X on both
    // broad faces (the gap shows the inner ones), the three-grip handle comb, the spout and its cap.
    const can = jerrycanParts(1, [-1, 1]);
    for (const part of [can.body, ...can.stamps, can.spine, ...can.grips]) parts.add(slot, part, x, 0, 0, 0, yaw, 0);
    if (can.spout) parts.add('dark', can.spout, x, 0, 0, 0, yaw, 0);
    // two foot rails seat every can in the rack
    for (const rail of [-0.11, 0.11]) parts.add('dark', place(block(0.15, 0.018, 0.04), 0, 0.009, rail), x, 0, 0, 0, yaw, 0);
  }
  if (opts.strap !== false) {
    // round 5 (2026-10-08; the contact receipt: the strap ran 3 mm into the cans' ends and stood free past the row):
    // the strap girdles the row a millimetre clear of the cans (their welded end seams at z 0.1765, the end cans' sides
    // at canOuter) and is held at its corners by the two uprights, its buckle on its front run
    const w = count * pitchX + 0.02;
    const canOuter = ((count - 1) / 2) * pitchX + 0.0825, run = 2 * (canOuter + 0.004);
    parts.add('dark', block(run, 0.028, 0.012), 0, 0.30, 0.1835);
    parts.add('dark', block(run, 0.028, 0.012), 0, 0.30, -0.1835);
    for (const sx of [-1, 1]) parts.add('dark', block(0.006, 0.028, 0.379), sx * (canOuter + 0.0075), 0.30, 0);
    parts.add('dark', block(0.026, 0.48, 0.026), -w / 2 + 0.018, 0.24, -0.16);
    parts.add('dark', block(0.026, 0.48, 0.026), w / 2 - 0.018, 0.24, -0.16);
    parts.add('detail', block(0.055, 0.045, 0.024), 0, 0.30, 0.1995);
  }
  const fitting = fitAssemble('jerryCans', parts, opts);
  fitting.userData.designFamily = 'cot-jerry-can-rack-v3';
  fitting.userData.requestedCanCount = requestedCount;
  fitting.userData.canCount = count;
  fitting.userData.paired = true;
  fitting.userData.pairCount = count / 2;
  fitting.userData.stampedFaces = count * 2;
  fitting.userData.bridgeHandles = count * 3;
  fitting.userData.threadedSpouts = count;
  fitting.userData.retainingCradle = opts.strap !== false;
  return fitting;
}

/**
 * Spare track-link strip (worn track steel — never blockout black, r5 law).
 * Origin: strip center; links run along z. Use opts.rotation for glacis
 * lay-flat / turret-side hang poses.
 * @param {object} opts  mats; links=4; width=0.5; pitch=0.165; seed,
 *   shadows, rotation=[rx,ry,rz]
 */
function fittingSpareTrackLinks(opts: FittingOptions = {}): THREE.Group {
  const { box, cylY } = KIT;
  const links = Math.max(1, opts.links || 4);
  const width = opts.width || 0.5;
  const pitch = opts.pitch || 0.165;
  const runDepth = (links - 1) * pitch + 0.15;
  const parts = fitParts();
  // A real stowed link course is retained by rails/clamps, not balanced on
  // isolated pads. The rails meet the underside of every link and the four
  // broad feet recess into the host armor, providing one continuous load
  // path even when the fitting is rotated onto a glacis or turret wall.
  // 2026-10-07 (tank-accessories round 4; wave 214 on the Oplot-M stow-0: "a grey stepped block of identical bars reads
  // as a placeholder. Give it material and fixings"): every link is a link, not two boxes: a shoe plate between two
  // round hinge barrels, a grouser bar, and an end connector with its wedge-bolt head at each end; two clamp bars run
  // the course over the rails, drop to the rails' ends on bolted brackets and are bolted down. Same envelope above
  // the carrier (links -0.0225..0.05, clamps to 0.062), same rails, feet and base offset; the rails run 2.5 cm past
  // the course at each end to take the brackets. The clamps, brackets and their bolts are the carrier's painted steel
  // (`detail`, as the rails and feet) and the connectors and wedge bolts the links' own track steel (`spareTrack`), so
  // the fitting keeps its two draws: a third gunmetal slot cost every carrier one more draw and buffer for a tone
  // within a few levels of the track steel (round 4 verification, 2026-10-07).
  const railY = -0.0315;
  const clampZ = runDepth / 2 + 0.02;
  for (const x of [-width * 0.32, width * 0.32]) {
    parts.add('detail', box(0.030, 0.018, runDepth + 0.05), x, railY, 0);
    for (const z of [-runDepth * 0.4, runDepth * 0.4]) {
      parts.add('detail', box(0.105, 0.019, 0.045), x, -0.031, z);
    }
    parts.add('detail', box(0.026, 0.008, runDepth + 0.05), x, 0.054, 0);                  // clamp bar over the grousers
    for (const end of [-1, 1]) {
      parts.add('detail', box(0.026, 0.094, 0.008), x, 0.011, end * clampZ);               // bracket down to the rail
      parts.add('detail', cylY(0.009, 0.009, 0.008, 6), x, 0.062, end * (clampZ - 0.012)); // clamp bolt head
    }
  }
  // fleet lane 2026-10-08 (circular-cap audit, the BMP-2's course): below a 0.156 m pitch two neighbours' hinge barrels
  // overlapped, their end discs one coplanar overlap; there the neighbours share one barrel on the joint between them,
  // as a track's links share their pin, and only the course's two ends keep a barrel of their own.
  // VEH-13 (2026-10-15): the link itself is the fleet's one spare link (spareLinkGeometry.ts), in the spare links' own
  // weathered steel (`spareLink`).
  const sharedHinge = pitch < 2 * (0.0565 + 0.0215);
  for (let k = 0; k < links; k++) {
    const z = (k - (links - 1) / 2) * pitch;
    const barrels: Array<-1 | 1 | 'shared'> = [];
    for (const side of [-1, 1] as const) {
      const inner = side > 0 ? k < links - 1 : k > 0;
      if (!sharedHinge || !inner) barrels.push(side);
      else if (side > 0) barrels.push('shared');
    }
    emitSpareLink((geo, x, y, zz) => parts.add('spareLink', geo, x, y, zz), width, z, { barrels, pitch });
  }
  const fitting = fitAssemble('spareTrackLinks', parts, opts);
  fitting.userData.designFamily = 'cot-spare-track-carrier-v2';
  fitting.userData.mountAxisLocal = [0, 1, 0];
  fitting.userData.mountBaseOffsetM = 0.041;
  fitting.userData.hasContinuousCarrier = true;
  fitting.userData.carrierRailCount = 2;
  fitting.userData.carrierFootCount = 4;
  return fitting;
}

/**
 * Headlight pod cluster with brush guards.
 * Origin: center between pods at drum axis height; lenses face +z.
 * @param {object} opts  mats; pods=2; spacing=0.16; r=0.055; guard=true;
 *   lens='glass' ('glass' | 'dark' — dark-lens law for pale decks);
 *   rake=-0.30 (drum pitch, matches glacis rake); seed, shadows, rotation
 */
function fittingLightCluster(opts: FittingOptions = {}): THREE.Group {
  const { box, cylZ, xform } = KIT;
  const pods = Math.max(1, opts.pods || 2);
  const spacing = opts.spacing ?? 0.16;
  const r = opts.r || 0.055;
  const rake = opts.rake ?? -0.30;
  const lensSlot = opts.lens === 'dark' ? 'dark' : 'glass';
  const parts = fitParts();
  for (let i = 0; i < pods; i++) {
    const x = (i - (pods - 1) / 2) * spacing;
    parts.add('detail', xform(cylZ(r, r * 1.35, 12), 0, 0, 0, rake, 0, 0), x, 0, 0);
    const lens = cylZ(r * 0.8, 0.02, 12);
    if (opts.nightKind) markVehicleNightLens(lens, opts.nightKind, { tint: opts.nightTint });
    parts.add(lensSlot, xform(xform(lens, 0, 0, r * 0.72), 0, 0, 0, rake, 0, 0), x, 0, 0);
    if (opts.guard !== false) {
      // Round 5 (2026-10-08; the contact receipt: the guard bars ran straight through the lamp housing): a brush
      // guard in front of the lens, two uprights and two cross bars a centimetre clear of its face, tied back over
      // the housing's crown and under its belly by a strap each, all welded bar
      const zf = r * 0.72 + 0.022, t = 0.016;
      const guard = (g: THREE.BufferGeometry): void => parts.add('dark', xform(g, 0, 0, 0, rake, 0, 0), x, 0, 0);
      for (const sx of [-1, 1]) guard(xform(box(t, 2 * r + 2 * t, t), sx * r * 0.45, 0, zf));
      for (const sy of [-1, 1]) {
        guard(xform(box(r * 0.9 + 2 * t, t, t), 0, sy * (r + t / 2), zf));
        guard(xform(box(t, t, zf), 0, sy * (r + t / 2), zf / 2));
      }
    }
  }
  return fitAssemble('lightCluster', parts, opts);
}

/**
 * Smoke-launcher tube bank (one cluster — call twice for L/R, mirroring
 * `splay` sign and x anchor).
 * Origin: bracket center; tubes fan forward/up from it.
 * @param {object} opts  mats; count=4; r=0.038; len=0.24; pitch=-0.5 (tube
 *   pitch rx); splay=1.12 (cluster yaw — negative for the far side);
 *   arc=0.55; spacing=0.095; base=true; caps=true; slot='detail'
 *   ('detail' pale tubes | 'dark'); seed, shadows, rotation
 */
function fittingSmokeBank(opts: FittingOptions = {}): THREE.Group {
  const { box, cylZ, xform } = KIT;
  const n = Math.min(8, Math.max(1, opts.count || 4));
  const r = opts.r || 0.038;
  const len = opts.len || 0.24;
  const pitch = opts.pitch ?? -0.5;
  const splay = opts.splay ?? 1.12;
  const arc = opts.arc ?? 0.55;
  const spacing = opts.spacing ?? 0.095;
  const slot = opts.slot || 'detail';
  const parts = fitParts();
  for (let k = 0; k < n; k++) {
    const f = k - (n - 1) / 2;
    const a = splay + f * (arc / n);
    const dx = Math.cos(splay) * f * spacing;
    const dz = -Math.sin(splay) * f * spacing;
    // Fleet lane round 2 (2026-10-08; wave 257 on the Leclerc, Merkava 4, T-72B3M and M1A2 TUSK: "prism-shaped smoke
    // dischargers"): round tubes (twelve sides; the eight-sided tubes read as prisms at close range) with round dark
    // muzzle caps of the same footprint as before (a decor bank seats against them on the PT-91 Twardy), and the bank on
    // a painted bracket instead of a dark block
    parts.add(slot, xform(markSmokeTube(cylZ(r, len, 12)), 0, 0, 0, pitch, a, 0), dx, 0, dz);
    if (opts.caps !== false) {
      parts.add('dark', xform(xform(cylZ(r * 0.88, 0.012, 12), 0, 0, len / 2 + 0.007), 0, 0, 0, pitch, a, 0), dx, 0, dz);
    }
  }
  if (opts.base !== false) {
    parts.add(slot, xform(box(n * spacing + 0.06, 0.05, 0.08), 0, -0.06, -0.06, 0, splay * 0.5, 0));
  }
  return fitAssemble('smokeBank', parts, opts);
}

/**
 * Commander's sight tower standing above the cupola: a round column to a squared head with its window band and lid. A
 * roof fitting to the height gate (tools/body-height-parts.mjs 'roofSight'): published heights are taken to the cupola
 * or the roof gun, so the body leaves the tower out and the roof-fittings top keeps it (267, Main's ruling on the AMX-40).
 * Origin: the column's foot, on its turntable.
 * @param {object} opts  mats; colR=0.15; colR2=0.165 (foot); colH=0.48; head=[0.34, 0.168, 0.34]; window=[0.24, 0.084];
 *   roundHead=false (a drum head of diameter head[0]); seed, shadows, rotation
 */
function fittingRoofSight(opts: FittingOptions = {}): THREE.Group {
  const { box, cylY } = KIT;
  const colR = opts.colR ?? 0.15, colR2 = opts.colR2 ?? 0.165, colH = opts.colH ?? 0.48;
  const [hx, hy, hz] = opts.head ?? [0.34, 0.168, 0.34];
  const [wx, wy] = opts.window ?? [0.24, 0.084];
  const parts = fitParts();
  if (opts.housing) {
    opts.housing(parts);
    return fitAssemble('roofSight', parts, opts);
  }
  parts.add('detail', cylY(colR, colR2, colH, 20), 0, colH / 2, 0);
  const headY = colH + hy / 2 - 0.006;
  // a round head (the Leclerc's HL-70) or a squared one (the AMX-40's), its window on the front, its lid on top
  if (opts.roundHead) {
    parts.add('detail', cylY(hx / 2, hx / 2, hy, 22), 0, headY, 0);
    parts.add('detail', cylY(hx / 2 - 0.02, hx / 2, 0.024, 22), 0, headY + hy / 2 + 0.012, 0);
  } else {
    parts.add('detail', box(hx, hy, hz), 0, headY, 0);
    parts.add('detail', box(hx - 0.04, 0.024, hz - 0.04), 0, headY + hy / 2 + 0.012, 0);
  }
  // a round head carries its window in a flat-faced housing proud of the drum, so the frame reads square-on
  const faceZ = opts.roundHead ? hx / 2 + 0.02 : hz / 2;
  if (opts.roundHead) parts.add('detail', box(wx + 0.06, wy + 0.06, 0.10), 0, headY + 0.004, faceZ - 0.05);
  parts.add('dark', box(wx, wy, 0.02), 0, headY + 0.004, faceZ + 0.005);
  parts.add('glass', box(wx - 0.03, wy - 0.024, 0.012), 0, headY + 0.004, faceZ + 0.017);
  return fitAssemble('roofSight', parts, opts);
}

/**
 * Whip antenna on a base pot (PALE-REFUND-aware: the thin member defaults to
 * the PALE detail slot so it refunds silhouette cost; pass slot:'dark' only
 * over pale backdrops).
 * Origin: pot base on the deck.
 * @param {object} opts  mats; h=0.9; r=0.011; rake=0.06 (rz lean);
 *   base=true; slot='detail'; seed, shadows, rotation
 * Round 3 (2026-10-07, "perfectly rigid straight rods with no curve or flex"): the rod is the shared whip construction
 * (accessoryKits.ts whipAntennaParts) — tapered, bowed toward its lean, sagging when raked, its foot and tip height the
 * old straight rod's — and a pot-mounted whip stands in a coiled spring (the pot's dark slot).
 */
function fittingAntennaWhip(opts: FittingOptions = {}): THREE.Group {
  const { cylY } = KIT;
  const h = opts.h || 0.9;
  const r = opts.r || 0.011;
  const rake = opts.rake ?? 0.06;
  const slot = opts.slot || 'detail';
  const parts = fitParts();
  const pot = opts.base !== false;
  if (pot) {
    parts.add('dark', cylY(0.035, 0.045, 0.08, 10), 0, 0.04, 0);
    parts.add('dark', cylY(0.020, 0.020, 0.05, 8), 0, 0.10, 0);
  }
  const baseTop = pot ? 0.12 : 0;
  const whip = whipAntennaParts({ h, r, rake, seed: opts.seed ?? 1, spring: pot });
  parts.add(slot, whip.rod, 0, baseTop, 0);
  if (whip.spring) parts.add('dark', whip.spring, 0, baseTop, 0);
  const group = fitAssemble('antennaWhip', parts, opts);
  // A whip on its base pot stands on the roof: the factory drops it onto the stock under its foot when it is mounted
  // upright on a rig and hovers up to 0.70 m over it (fittingSnap.ts; owner 2026-10-19 sweep: whips hovered 2-24 cm
  // over their roofs on a dozen tanks).
  if (pot) group.userData.seatOnRig = { mode: 'down', reachM: 0.70 };
  return group;
}

/**
 * Unditching log with cinch straps (rear-deck dressing, soviet tradition).
 * Origin: log axis center; log runs along x ('x') or z ('z').
 * @param {object} opts  mats; len=2.4; r=0.13; axis='x'; straps=2; seed,
 *   shadows, rotation
 */
function fittingUnditchingLog(opts: FittingOptions = {}): THREE.Group {
  const { box } = KIT;
  const len = opts.len || 2.4;
  const r = opts.r || 0.13;
  const straps = Math.max(0, opts.straps ?? 2);
  const rng = fitRng(opts.seed ?? 1);
  const parts = fitParts();
  // 2026-10-05 (tank-accessories lane): a trunk, not a pipe. 2026-10-07 (round 3: the critics still read "a smooth green
  // pipe" — the PT-91's log took a green-grey wood and every log's sawn ends took the scheme's fitting paint): the shared
  // bark log (accessoryPrimitives.barkLog) with furrowed bark, knots and a cut branch stub, pale sawn ends in the fixed
  // pale canvas tone with darker growth rings and drying checks, and open steel bands with their buckles seated on the
  // bark; inside the old envelope, the strap draws unchanged.
  // Round 4 (2026-10-07; wave 216 on the PT-91: "a smooth brown tub"): the deep-furrowed trunk with its own baked wood
  // colours (barkLog `tinted`) in the vertex-coloured log wood: grey-brown bark, pale sapwood ends round a warmer
  // heart, darker rings and checks, all one draw; the pale canvas stays the desert / IDF soft-kit role (FSP-06).
  const log = barkLog({ len, r, seed: opts.seed ?? 1, relief: 2, tinted: true });
  for (const part of [log.bark, ...(log.stub ? [log.stub] : []), ...log.ends, ...log.grain]) parts.add('bark', part);
  for (let i = 0; i < straps; i++) {
    const x = -len / 2 + (i + 1) * (len / (straps + 1)) + (rng() - 0.5) * 0.10;
    const band = log.radiusAt((x + len / 2) / len) * 1.09;
    parts.add('dark', place(latheY([[band, 0], [band + 0.006, 0.003], [band + 0.006, 0.029], [band, 0.032]], 14),
      x - 0.016, 0, 0, 0, 0, -Math.PI / 2));                                                            // steel band
    parts.add('dark', box(0.034, r * 0.9, 0.016), x, -r * 0.62, r * 0.55, 0.5, 0, 0);                // buckle
  }
  if (opts.axis !== 'z') return fitAssemble('unditchingLog', parts, opts);
  const r0 = opts.rotation || [0, 0, 0];
  return fitAssemble('unditchingLog', parts, { ...opts, rotation: [r0[0] || 0, (r0[1] || 0) + Math.PI / 2, r0[2] || 0] });
}

// 2026-10-09 (fleet-weapons lane): an exact weapon keeps its source-measured solids but takes the fleet's weapon finish
// like every generated gun: its hardware gunmetal becomes weapon steel (grain, oil sheen, worn crease edges) and its flat
// fitting paint the hull's camouflage on the vehicle-scale box UV. The rendered material set links the pair
// (tankFactoryCore linkWeaponFinish: dark -> weapon steel, detail -> hull); non-rendering builds have no link and keep
// their materials and geometry byte-identical.
function applyExactWeaponFinish(group: THREE.Group): void {
  const finished = new Set<THREE.BufferGeometry>();
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !object.geometry || Array.isArray(object.material)) return;
    const target = weaponFinishFor(object.material as THREE.Material);
    if (!target) return;
    // in place: the positions (which the asset and ledger fingerprints hash) never change
    const geometry = object.geometry as THREE.BufferGeometry;
    if (finished.has(geometry)) { object.material = target; return; }
    finished.add(geometry);
    const steel = target.userData?.weaponFinish === 'weaponSteel';
    if (steel) prepareWeaponFinishGeometry(geometry, KIT.boxUV);
    else {
      const camoUvScale = Number(target.userData?.camoUvScale);
      if (Number.isFinite(camoUvScale) && camoUvScale > 0) KIT.boxUV(geometry, camoUvScale);
      geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 3).fill(1), 3));
    }
    object.material = target;
  });
}

// Register a source-measured fitting whose exterior cannot be represented by
// one of the generic constructors without losing certified geometry. The
// caller supplies the real mesh group; this helper only validates/stamps the
// same marker and AABB contract as fitAssemble. It is intentionally not a
// marker-only escape hatch: at least one visible mesh is mandatory and every
// mesh in the group receives the fitting type for the integrity census.
function fittingMarkExact(group: THREE.Group, type: string): THREE.Group {
  if (!group?.isGroup || !type) throw new Error('KIT.fittings.markExact: visible Group and type are required');
  let meshCount = 0;
  group.traverse((object) => {
    // three's own type flag, not instanceof: a lazily loaded profile pack can hold a second copy of three in a dev
    // server whose dependency optimizer re-ran mid-session (2026-10-10: a Leopard 2A5 bot's exact loader gun failed
    // here and aborted the battle start). One copy in a production bundle; identical results there.
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (material?.colorWrite === false) return;
    meshCount++;
    if (!mesh.name) mesh.name = `fitting_${type}_part_${meshCount}`;
    mesh.userData.fitting = type;
    mesh.userData.fittingExact = true;
    mesh.userData.combatHitboxRole = 'equipment';
    mesh.userData.surfaceMarkupSelectable = true;
  });
  if (!meshCount) throw new Error('KIT.fittings.markExact: group must contain visible mesh geometry');
  group.name = `fitting_${type}_exact`;
  group.userData.fitting = type;
  group.userData.fittingRoot = true;
  group.userData.fittingExact = true;
  group.userData.combatHitboxRole = 'equipment';
  group.userData.surfaceMarkupSelectable = true;
  if (type === 'pintleMG') {
    // Exact hero weapons retain their source-measured exterior, but still
    // participate in the fleet-wide Browning-family quality/finish contract.
    // Do not claim feed/cradle capabilities here: exact builders stamp those
    // only when their authored geometry actually contains them.
    group.userData.browningDerivedStandard = 'cot-browning-family-v2-exact';
    group.userData.machineGunFinish = 'gunmetal';
    group.userData.sourceMeasuredMachineGun = true;
    applyExactWeaponFinish(group);
  }
  const bb = new THREE.Box3().setFromObject(group);
  group.userData.aabb = { min: bb.min.toArray(), max: bb.max.toArray() };
  return group;
}

/**
 * Seat a machine-gun fitting by its muzzle (fleet-weapons lane, 2026-10-10): moves the fitting so the tip of its own
 * barrel stands at `muzzle` (the fitting parent's frame) on the barrel's own axis, read from the gun body's vertices at
 * the tip. A source-measured gun replaced by the fleet's Browning construction keeps its authored barrel line and reach
 * this way, whatever the class's receiver and mount dimensions. Returns the fitting.
 */
function fittingSeatMuzzle(fitting: THREE.Group, muzzle: readonly [number, number, number]): THREE.Group {
  const body = fitting.getObjectByName('browningDerivedMachineGunBody')
    ?? fitting.getObjectByName('americanM2HBBody');
  if (!(body instanceof THREE.Mesh)) throw new Error('KIT.fittings.seatMuzzle: the fitting carries no gun body');
  const position = body.geometry.getAttribute('position');
  let tipZ = -Infinity;
  for (let i = 0; i < position.count; i++) tipZ = Math.max(tipZ, position.getZ(i));
  let axisY = 0, axisX = 0, count = 0;
  for (let i = 0; i < position.count; i++) {
    if (position.getZ(i) < tipZ - 0.02) continue;
    axisX += position.getX(i); axisY += position.getY(i); count++;
  }
  fitting.position.set(muzzle[0] - axisX / count, muzzle[1] - axisY / count, muzzle[2] - tipZ);
  fitting.userData.seatedMuzzle = [...muzzle];
  return fitting;
}

export const FITTINGS = {
  seatMuzzle: fittingSeatMuzzle,
  pintleMG: fittingPintleMG,
  americanM2: fittingAmericanM2,
  americanRws: fittingAmericanRws,
  openYokeRws: fittingOpenYokeRws,
  stowageRack: fittingStowageRack,
  towCable: fittingTowCable,
  jerryCans: fittingJerryCans,
  spareTrackLinks: fittingSpareTrackLinks,
  lightCluster: fittingLightCluster,
  smokeBank: fittingSmokeBank,
  antennaWhip: fittingAntennaWhip,
  roofSight: fittingRoofSight,
  unditchingLog: fittingUnditchingLog,
  markExact: fittingMarkExact,
};
