/**
 * swordBladeModel.ts — Sword Tanks' blade as drawn (sword-tanks-281; owner 2026-12-02: the blade replaces the barrel).
 * One procedural blade for every hull, fitted to its rig: the barrel's recoil group hidden, the blade seated in the gun
 * group from the mantlet face out to the simulation's tip (SwordRules.lengthM from the trunnion, sim/swordBlades.ts), so
 * what is drawn is what strikes. A turretless hull (a casemate) gets a pivot post on its roof at the armour's turret
 * pivot, the blade on it, since the blade there turns all the way round whatever its gun could.
 *
 * The blade stands on its edge (owner 2026-12-02, from the stills: 'vertical', the flat to the sides), so a blade seen
 * from a flank, as a parry sees it, reads broad. A lens section (thick at the spine, thin at the edges), tapering to a
 * clipped point; a darker fuller down the middle; a bright bevel on each edge in the team's tint; a crossguard collar
 * where the barrel met the mantlet.
 *
 * The hilt stays seated (sword-combos-283; owner 2026-12-08: "make sure his sword is attached to the gun instead of
 * floating"): the guard sits on the mantlet's drawn face and its grip runs back into the mantlet, in the gun's frame; a
 * move's reach slides only the blade, out along a ram from the guard, so a thrust's blade never leaves the gun.
 *
 * Rendering only (three's own math): the simulation never reads it.
 */
import * as THREE from 'three';
import type { BladeMount } from '../sim/bladeMount.ts';
import { createSwordTrail } from './swordTrail.ts';

export interface SwordBladeOptions {
  /** From the trunnion (the gun group's origin) to the tip, m: SwordRules.lengthM. */
  lengthM: number;
  /** The team's tint for the edge bevels. */
  edgeColor?: THREE.ColorRepresentation;
  /** How the flat lies: 'vertical' (the flat to the sides, broad from a flank: the owner's pick, the default) or
   * 'horizontal' (the edges to the sides, leading a traverse; the stills' comparison). */
  flat?: 'horizontal' | 'vertical';
}

/** The hilt's measures (m): the blade's base half width and spine, the guard's depth, the grip's radius and how far it
 *  runs back into the mantlet behind the guard, and the ram's radius. */
const HILT = Object.freeze({ baseHalf: 0.29, spine: 0.09, guardDepth: 0.16, gripR: 0.15, gripBackM: 0.35, ramR: 0.085 });

const STEEL = 0x8f989f;
const FULLER = 0x6d747b;
const GUARD = 0x2f3337;

/** The blade's half width (m) at a fraction `u` of its length from the guard: broad at the base, a clipped point. */
function halfWidthAt(u: number, baseHalf: number): number {
  if (u < 0.82) return baseHalf * (1 - 0.28 * u);
  // the clip: the last 18 % runs to the point
  const k = (u - 0.82) / 0.18;
  return baseHalf * (1 - 0.28 * 0.82) * (1 - k);
}

/**
 * The blade body along +Z from z0 to z1: a lens section (spine thickness `spine`, edges `edge`) at `rings` stations.
 * Vertices per station: left edge, upper spine, right edge, lower spine (a rhombus), so the faces catch light as two
 * bevels a side.
 */
function bladeBody(z0: number, z1: number, baseHalf: number, spine: number, rings = 24): THREE.BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const u = i / rings, z = z0 + (z1 - z0) * u;
    const half = Math.max(0.004, halfWidthAt(u, baseHalf)), t = Math.max(0.004, spine * (1 - 0.65 * u)) / 2;
    positions.push(-half, 0, z, 0, t, z, half, 0, z, 0, -t, z);
  }
  for (let i = 0; i < rings; i++) {
    const a = i * 4, b = (i + 1) * 4;
    for (let s = 0; s < 4; s++) {
      const s1 = (s + 1) % 4;
      index.push(a + s, b + s, a + s1, a + s1, b + s, b + s1);
    }
  }
  // the base cap
  index.push(0, 1, 2, 0, 2, 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  const flat = geometry.toNonIndexed();
  flat.computeVertexNormals();
  geometry.dispose();
  return flat;
}

/** A thin strip along each edge (the bevel), from z0 to z1, following the taper; raised a hair over the faces. */
function edgeStrips(z0: number, z1: number, baseHalf: number, rings = 24): THREE.BufferGeometry {
  const positions: number[] = [];
  const band = 0.05;
  for (const side of [-1, 1]) {
    for (let i = 0; i < rings; i++) {
      const u0 = i / rings, u1 = (i + 1) / rings;
      const za = z0 + (z1 - z0) * u0, zb = z0 + (z1 - z0) * u1;
      const ha = halfWidthAt(u0, baseHalf), hb = halfWidthAt(u1, baseHalf);
      for (const y of [0.0015, -0.0015]) {
        const ia = side * Math.max(0, ha - band), ib = side * Math.max(0, hb - band);
        positions.push(side * ha, y, za, ia, y, za, side * hb, y, zb, ia, y, za, ib, y, zb, side * hb, y, zb);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** The blade, its base `guardDepth` past z0 (the mantlet face) and its tip at `lengthM`, along +Z of its parent. */
export function createSwordBlade(z0: number, options: SwordBladeOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = 'sword_blade';
  const length = options.lengthM - z0;
  const bladeStart = z0 + HILT.guardDepth;
  const steel = new THREE.MeshStandardMaterial({ color: STEEL, metalness: 0.6, roughness: 0.42 });
  const fullerMat = new THREE.MeshStandardMaterial({ color: FULLER, metalness: 0.85, roughness: 0.45 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: options.edgeColor ?? 0xd8dde2, metalness: 0.6, roughness: 0.2,
    emissive: options.edgeColor ?? 0x000000, emissiveIntensity: options.edgeColor ? 0.35 : 0, side: THREE.DoubleSide });
  const body = new THREE.Mesh(bladeBody(bladeStart, options.lengthM, HILT.baseHalf, HILT.spine), steel);
  body.name = 'sword_blade_body';
  // the fuller: a darker groove down the first two thirds, on both faces
  const fullerLength = (options.lengthM - bladeStart) * 0.62;
  const flatG = new THREE.Group();
  flatG.name = 'sword_blade_flat';
  for (const y of [1, -1]) {
    const fuller = new THREE.Mesh(new THREE.PlaneGeometry(0.07, fullerLength), fullerMat);
    fuller.rotation.x = -Math.PI / 2 * y;
    fuller.position.set(0, y * (HILT.spine / 2 - 0.004), bladeStart + 0.15 + fullerLength / 2);
    fuller.name = 'sword_blade_fuller';
    flatG.add(fuller);
  }
  const edges = new THREE.Mesh(edgeStrips(bladeStart, options.lengthM, HILT.baseHalf), edgeMat);
  edges.name = 'sword_blade_edges';
  // the flat: the body, its edges and fullers banked a quarter turn about the blade's axis for 'vertical'
  flatG.add(body, edges);
  if ((options.flat ?? 'vertical') === 'vertical') flatG.rotation.z = Math.PI / 2;
  group.add(flatG);
  group.userData.swordLengthM = length;
  group.userData.swordEdge = edgeMat;
  group.userData.swordBaseZ = bladeStart;
  return group;
}

/**
 * The hilt at the mantlet face z0, in the gun's frame: the guard (a round collar, a tsuba) just past the face and the grip
 * (a sleeve where the barrel's root was) from `gripBackM` inside the mantlet up to the guard, so it reads as part of the
 * gun from any side. Never slid by a move.
 */
export function createSwordHilt(z0: number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'sword_hilt';
  const guardMat = new THREE.MeshStandardMaterial({ color: GUARD, metalness: 0.7, roughness: 0.5 });
  const guard = new THREE.Mesh(new THREE.CylinderGeometry(HILT.baseHalf + 0.16, HILT.baseHalf + 0.16, HILT.guardDepth * 0.6, 28), guardMat);
  guard.rotation.x = Math.PI / 2;
  guard.position.set(0, 0, z0 + HILT.guardDepth * 0.7);
  guard.name = 'sword_hilt_guard';
  const back = Math.max(0.02, z0 - HILT.gripBackM), front = z0 + HILT.guardDepth * 0.5;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(HILT.gripR * 0.9, HILT.gripR, front - back, 16), guardMat);
  grip.rotation.x = Math.PI / 2;
  grip.position.set(0, 0, (back + front) / 2);
  grip.name = 'sword_hilt_grip';
  group.add(guard, grip);
  group.userData.gripBackZ = back;
  group.userData.guardFrontZ = z0 + HILT.guardDepth;
  return group;
}

/** The ram a reach drives the blade out on: a rod from the guard's front to the blade's base, stretched by setMove. */
function createSwordRam(): THREE.Mesh {
  const mat = new THREE.MeshStandardMaterial({ color: FULLER, metalness: 0.85, roughness: 0.35 });
  const geometry = new THREE.CylinderGeometry(HILT.ramR, HILT.ramR, 1, 12);
  geometry.rotateX(Math.PI / 2);
  geometry.translate(0, 0, 0.5);
  const ram = new THREE.Mesh(geometry, mat);
  ram.name = 'sword_ram';
  ram.visible = false;
  return ram;
}

/**
 * The mantlet's drawn face, z in the gun group's frame: rays cast back along the bore from 2 m out, on a ring round it
 * (outside the barrel's hole), at the drawn turret and gun (the recoil group, the blade and the shadow-only proxies left
 * out: a proxy runs to the muzzle), the median of the faces they meet; 0.4 where none meets one.
 */
export function mantletFaceZ(turretG: THREE.Object3D, gunG: THREE.Object3D, recoilG: THREE.Object3D | null): number {
  turretG.updateWorldMatrix(true, true);
  const drawn: THREE.Object3D[] = [];
  turretG.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    for (let o: THREE.Object3D | null = mesh; o && o !== turretG.parent; o = o.parent) {
      if (!o.visible || o === recoilG || o.name.startsWith('sword_')) return;
    }
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (materials.every((m) => !m || m.colorWrite === false || m.visible === false)) return;
    drawn.push(mesh);
  });
  const ray = new THREE.Raycaster();
  const from = new THREE.Vector3(), back = new THREE.Vector3(0, 0, -1).transformDirection(gunG.matrixWorld);
  const faces: number[] = [];
  const OUT = 2;
  for (const r of [0.2, 0.28]) for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    gunG.localToWorld(from.set(Math.cos(a) * r, Math.sin(a) * r, OUT));
    ray.set(from, back);
    ray.far = OUT;
    const hit = ray.intersectObjects(drawn, false)[0];
    if (hit) faces.push(OUT - hit.distance);
  }
  if (!faces.length) return 0.4;
  faces.sort((x, y) => x - y);
  return Math.min(1.6, Math.max(0.15, faces[faces.length >> 1]!));
}

function isInside(object: THREE.Object3D, ancestor: THREE.Object3D): boolean {
  for (let o: THREE.Object3D | null = object.parent; o; o = o.parent) if (o === ancestor) return true;
  return false;
}

export interface FittedSwordBlade {
  readonly blade: THREE.Group;
  /** The guard and grip, seated in the mount (never slid), and the mantlet face z they sit at. */
  readonly hilt: THREE.Group;
  readonly faceZ: number;
  /** The group the blade turns with (the gun group, or a casemate's roof pivot). */
  readonly mount: THREE.Object3D;
  /** A casemate's roof pivot: its yaw and the blade's pitch, hull-relative (rad); nothing where the turret carries it. */
  setLay(yaw: number, pitch: number): void;
  /** The edge bevels' tint (the viewer's ally or enemy colour). */
  setEdgeColor(color: number): void;
  /** The move's slide (sword-combos-283; sim/swordBlades.ts bladeMatrix): metres out along the blade and degrees about
   *  its axis (the flat's turn). The move's yaw and pitch turn the turret and the gun (the lay the caller draws). */
  setMove(reachM: number, rollDeg: number): void;
  /** The swing's ribbon (fx/swordTrail.ts) this frame: sampled while `on`, fading over its life either way. */
  setTrail(on: boolean, dtS: number): void;
  /** The ribbon's hit-streak look: its span multiplier and heat (game/swordStreakLook.ts). */
  setStreak(span: number, heat: number): void;
  dispose(): void;
}

/**
 * Fits the blade to a built tank's rig (tankFactoryCore's rig_turret / rig_gun / rig_recoil): the recoil group hidden,
 * the blade in the gun group from the mantlet face. A turretless hull's blade stands on a roof post at `turretPivot`
 * with the gun's pivot offset, turned by setLay. Returns null for a rig with no gun group.
 */
export function fitSwordBlade(root: THREE.Object3D, options: SwordBladeOptions & { mount: BladeMount }): FittedSwordBlade | null {
  const gunG = root.getObjectByName('rig_gun');
  if (!gunG) return null;
  const recoilG = root.getObjectByName('rig_recoil') ?? null;
  const turretG = root.getObjectByName('rig_turret') ?? gunG;
  const face = options.mount.roofPost ? 0 : mantletFaceZ(turretG, gunG, recoilG);
  if (recoilG) recoilG.visible = false;
  // a casemate's gun is built into its hull (the hullGun buckets, tankFactoryCore.ts) with its muzzle group: hidden too
  const hidden: THREE.Object3D[] = [];
  const turretless = options.mount.roofPost;
  if (turretless) {
    root.traverse((object) => {
      if (object.visible && (object.name === 'hullGun' || object.name === 'hullGunDark' || object.name === 'rig_muzzle'
        || object.name.startsWith('muzzleBore'))) hidden.push(object);
    });
    for (const object of hidden) object.visible = false;
  }
  let mount: THREE.Object3D = gunG;
  let yawG: THREE.Object3D | null = null;
  const extras: THREE.Object3D[] = [];
  if (turretless) {
    // the roof post (sim/bladeMount.ts): a squat drum on the hull's top over the turret pivot, the blade at
    // its trunnion; the simulation's frame, hull · T(pivot) · Ry(yaw) · T(trunnion) · Rx(−pitch)
    const hullG = root.getObjectByName('rig_hull') ?? root;
    const { pivot, trunnion } = options.mount;
    yawG = new THREE.Group();
    yawG.name = 'sword_roof_pivot';
    yawG.position.set(pivot[0], pivot[1], pivot[2]);
    const drumMat = new THREE.MeshStandardMaterial({ color: GUARD, metalness: 0.6, roughness: 0.55 });
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.52, trunnion[1] + 0.05, 24), drumMat);
    drum.position.y = (trunnion[1] + 0.05) / 2 - 0.05;
    drum.name = 'sword_roof_drum';
    yawG.add(drum);
    const pitchG = new THREE.Group();
    pitchG.name = 'sword_roof_trunnion';
    pitchG.position.set(trunnion[0], trunnion[1], trunnion[2]);
    yawG.add(pitchG);
    hullG.add(yawG);
    extras.push(yawG);
    mount = pitchG;
  }
  const bladeZ0 = turretless ? 0.25 : face;
  const blade = createSwordBlade(bladeZ0, options);
  // the hilt, seated in the gun's frame (owner 2026-12-08: "attached to the gun instead of floating"), and the slide
  // (sword-combos-283): a move's reach slides the blade out along its axis on the ram and its roll turns the flat; its yaw
  // and pitch are the turret's and the gun's (the drawn lay), as the simulation's frame has them
  const hilt = createSwordHilt(bladeZ0);
  const ram = createSwordRam();
  const slide = new THREE.Group();
  slide.name = 'sword_slide';
  slide.add(blade);
  mount.add(hilt, ram, slide);
  extras.push(hilt, ram, slide);
  const guardFrontZ = hilt.userData.guardFrontZ as number, bladeBaseZ = blade.userData.swordBaseZ as number;
  const trail = createSwordTrail(root, blade, bladeZ0, options.lengthM);
  trail.setColor(new THREE.Color(options.edgeColor ?? 0xd8dde2).getHex());
  extras.push(trail.mesh);
  const DEG = Math.PI / 180;
  return {
    blade,
    hilt,
    faceZ: bladeZ0,
    mount,
    setLay(yaw: number, pitch: number) {
      if (!yawG) return;
      yawG.rotation.y = yaw;
      mount.rotation.x = -pitch;
    },
    setMove(reachM: number, rollDeg: number) {
      slide.position.z = reachM;
      slide.rotation.z = rollDeg * DEG;
      // the ram: from inside the guard out to the blade's base while the blade is out past it
      const span = bladeBaseZ + reachM - guardFrontZ;
      ram.visible = span > 0.01;
      if (ram.visible) { ram.position.z = guardFrontZ - 0.05; ram.scale.z = span + 0.1; }
    },
    setTrail(on: boolean, dtS: number) {
      trail.update(on, dtS);
    },
    setStreak(span: number, heat: number) {
      trail.setStreak(span, heat);
    },
    setEdgeColor(color: number) {
      const edge = blade.userData.swordEdge as THREE.MeshStandardMaterial;
      if (edge.color.getHex() === color) return;
      trail.setColor(color);
      edge.color.setHex(color);
      edge.emissive.setHex(color);
      edge.emissiveIntensity = 0.35;
    },
    dispose() {
      if (recoilG) recoilG.visible = true;
      for (const object of hidden) object.visible = true;
      for (const extra of extras) extra.removeFromParent();
      for (const holder of extras) holder.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => m.dispose());
      });
    },
  };
}
