import * as THREE from 'three';
import { KIT, FITTINGS } from './kit.ts';
import { beginAuxiliaryStation, type StationDatum } from './auxiliaryStation.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';
import { paintAmmoVertexColours, prepareWeaponFinishGeometry } from '../weaponFinish.ts';

type Slot = 'turretDark' | 'turretDetail' | 'turretGlass' | 'turretAmmo';
/** `turretRounds`: belted cartridges, brass-coloured runs of the ammunition mesh (no mesh or draw of their own). */
type AuthoredSlot = Slot | 'turretRounds';
type Point = readonly [number, number, number];

/** A station's paint: `drabShade` darkens its issue-drab parts (1 = the army's drab; the JGSDF Type 90's M2 and cradle
 *  are a darker olive-grey than its ammunition can, type90X.ts). */
interface StationLook { readonly drabShade?: number;
  /** One mesh a material on the yaw stage too, instead of one a piece (roof-guns-292's rebuilt stations). */
  readonly merged?: boolean;
  /** Authored z past which a pitching steel part is the gun's barrel run, drawn as a mesh of its own. The roof-gun
   *  inventory boxes each mesh, so a barrel merged with a wide sight or feed swept a box as long as the one and as wide
   *  as the other, and took the drone dock's clear roof (roof-guns-292). Receipt builds only, which the inventory and the
   *  dock seats are measured on: a drawn tank keeps its gun's steel in one draw. */
  readonly barrelFrom?: number }

/** Takes the parts that end short of `from` out of a gun's steel and returns them; the barrel run stays in the list. */
function splitBarrel(steel: THREE.BufferGeometry[], from: number): THREE.BufferGeometry[] {
  const short = steel.filter((part) => { part.computeBoundingBox(); return part.boundingBox!.max.z < from; });
  if (short.length === steel.length) return [];
  steel.splice(0, steel.length, ...steel.filter((part) => !short.includes(part)));
  return short;
}

/** Preserve an authored weapon's actual solids while giving it one fitting owner. */
export function sourceMachineGun(P: TankBuilderPort, yaw: Point, datum?: StationDatum, look: StationLook = {}) {
  const local = (point: Point): [number,number,number] => point.map((v,i)=>v-yaw[i]) as [number,number,number];
  const station = datum && beginAuxiliaryStation(P, {...datum,
    yaw: local(datum.yaw), pivot: local(datum.pivot), muzzle: local(datum.muzzle)});
  const parts: Record<Slot, THREE.BufferGeometry[]> = { turretDark: [], turretDetail: [], turretGlass: [], turretAmmo: [] };
  // 2026-10-09 (fleet-weapons lane): the gun's steel is weapon steel (weaponFinish.ts) and the station's painted solids
  // (shields, housings, cradles, lids) carry the hull's camouflage on the vehicle-scale box UV, as the real stations are
  // painted with the vehicle; they were the flat hardware gunmetal and the scheme's flat fitting paint. Non-rendering
  // (receipt) builds have no weapon steel and keep their materials and geometry byte-identical.
  const rendered = Boolean(P.mats.weaponSteel);
  // 2026-10-11 (fleet-weapons lane, round 4; waves 345-386's critics: station ammunition boxes "wear hull camo instead
  // of issue drab"): a station's ammunition box and drum take the army's issue drab on rendered builds ('turretAmmo').
  // Receipt builds have no drab and file those parts with the painted solids, so their geometry stays byte-identical.
  const drab = rendered && P.mats.ammoDrab ? P.mats.ammoDrab : null;
  const material = (slot:Slot): THREE.Material => slot==='turretDark' ? (P.mats.weaponSteel ?? P.mats.dark)
    : slot==='turretGlass' ? P.mats.glass : slot==='turretAmmo' && drab ? drab : rendered ? P.mats.hull : P.mats.detail;
  const finish = (slot:Slot, geometry:THREE.BufferGeometry, rounds:readonly (readonly [number,number])[] = []): THREE.BufferGeometry => {
    const m = material(slot);
    if (slot==='turretAmmo' && drab) {
      prepareWeaponFinishGeometry(geometry, KIT.boxUV);
      paintAmmoVertexColours(geometry, drab, false, rounds);
      const shade = look.drabShade ?? 1, colour = geometry.getAttribute('color') as THREE.BufferAttribute | undefined;
      if (shade !== 1 && colour) for (let i = 0; i < colour.array.length; i++) (colour.array as Float32Array)[i] *= shade;
      return geometry;
    }
    if (m.userData?.weaponUvScale) return prepareWeaponFinishGeometry(geometry, KIT.boxUV);
    const camoUvScale = Number(m.userData?.camoUvScale);
    if (rendered && Number.isFinite(camoUvScale) && camoUvScale > 0) {
      KIT.boxUV(geometry, camoUvScale);
      // the camouflage paint samples vertex colours: a missing attribute renders black (fitAssemble's precedent)
      geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 3).fill(1), 3));
    }
    return geometry;
  };
  let stage: 'yaw'|'pitch' = 'pitch';
  /** A slot's parts as one finished geometry; its cartridges keep their brass runs. */
  const join = (slot: Slot, list: readonly THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const rounds: [number, number][] = [];
    let first = 0;
    for (const part of list) {
      const count = part.index?.count ?? part.getAttribute('position').count;
      if (part.userData.ammoCartridge) rounds.push([first, count]);
      first += count;
    }
    const geometry = finish(slot, KIT.mergeAll(list), rounds);
    // mergeAll owns flattened intermediates, but indexed authored inputs
    // remain ours. Their CPU-only resources must not be retained either.
    for (const part of list) if (part.index) part.dispose();
    return geometry;
  };
  const support = (slot: Slot, finished: THREE.BufferGeometry): void => {
    if (!station) return;
    const mesh=new THREE.Mesh(finished, material(slot));
    mesh.name='sourceMachineGun_yawSupport';mesh.castShadow=mesh.receiveShadow=true;
    mesh.position.copy(station.root.position).negate();station.root.add(mesh);
    P.disposables.push(finished);
  };
  const yawParts: Record<Slot, THREE.BufferGeometry[]> = { turretDark: [], turretDetail: [], turretGlass: [], turretAmmo: [] };
  return {
    stage(value: 'yaw'|'pitch'): void { stage=value; },
    markSupport(): void { station?.mark('yaw'); },
    add(authored: AuthoredSlot, geometry: THREE.BufferGeometry, x: number, y: number, z: number, rx=0, ry=0, rz=0): void {
      // without the drab (receipt builds) the box files with the painted solids and its rounds with the steel
      const slot: Slot = authored==='turretRounds' ? (drab ? 'turretAmmo' : 'turretDark')
        : authored==='turretAmmo' && !drab ? 'turretDetail' : authored;
      const part=KIT.xform(geometry, x-yaw[0], y-yaw[1], z-yaw[2], rx, ry, rz);
      if (authored==='turretRounds') part.userData.ammoCartridge=true;
      if (station && stage==='yaw') {
        if (look.merged) yawParts[slot].push(part);
        else support(slot, finish(slot, part));
      } else parts[slot].push(part);
    },
    finish(): THREE.Group {
      for (const slot of ['turretDark', 'turretDetail', 'turretGlass', 'turretAmmo'] as const) {
        if (yawParts[slot].length) support(slot, join(slot, yawParts[slot]));
      }
      const group = new THREE.Group();
      const fittings = rendered || look.barrelFrom === undefined ? [] : splitBarrel(parts.turretDark, look.barrelFrom - yaw[2]);
      for (const [slot, list, name] of [['turretDark', parts.turretDark, 'turretDark'], ['turretDark', fittings, 'fittings'],
        ['turretDetail', parts.turretDetail, 'turretDetail'], ['turretGlass', parts.turretGlass, 'turretGlass'],
        ['turretAmmo', parts.turretAmmo, 'turretAmmo']] as const) {
        if (!list.length) continue;
        const geometry = join(slot, list);
        const mesh = new THREE.Mesh(geometry, material(slot));
        mesh.name = `sourceMachineGun_${name}`;
        mesh.castShadow = mesh.receiveShadow = true;
        group.add(mesh);
        P.disposables.push(geometry);
      }
      group.userData.firingAxis = '+Z';
      group.userData.barrelAxisLocal = [0, 0, 1];
      group.userData.barrelElevationRad = 0;
      if (station) {
        station.attachPitch(group);
        const name=station.root.name;
        FITTINGS.markExact(station.root, 'pintleMG');
        station.root.name=name;
        return station.root;
      }
      FITTINGS.markExact(group, 'pintleMG');
      P.turretG.add(group);
      return group;
    },
  };
}
