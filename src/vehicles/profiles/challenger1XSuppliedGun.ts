// Measured source outer tube and sixteen-facet mouth. Nominal120 mm
// gameplay is not used to stretch this owner-selected visual reference. The
// blind octagonal bore inside the mouth was closed on 2026-09-22 (owner: holes
// are added, not carved, to save triangles); its law stays recorded below.
import * as THREE from 'three';
import { KIT } from './kit.ts';
import { sectionSolid, type SolidSection } from './sectionSolid.ts';
import { c1Length as m, c1Point as p, CHALLENGER1_SUPPLIED_DATUMS as D } from './challenger1XSuppliedFrame.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';

function turned(rows:readonly(readonly[number,number])[]):THREE.BufferGeometry{
  return new THREE.LatheGeometry(rows.map(([z,r])=>new THREE.Vector2(m(r),p(0,0,z)[2]-D.trunnion[2])),48)
    .rotateX(Math.PI/2);
}
function polygon(path:THREE.Path,radius:number):void{
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8,x=m(radius)*Math.cos(a),y=m(radius)*Math.sin(a);
    if(i===0)path.moveTo(x,y);else path.lineTo(x,y);
  }
  path.closePath();
}
function throatRadius(rawZ:number):number{
  return m(rawZ===211.141739?3.574:rawZ===215.590546?3.464567:2.9133855);
}
function octagonalThroat():THREE.BufferGeometry{
  const floor=211.141739,shoulder=215.590546,mouth=216.220474,outer=3.574,
    shape=new THREE.Shape();
  // The source mouth is a sixteen-facet solid stepping 3.574 -> 3.464567 ->
  // 2.9133855 from the blind floor to the mouth; polygon ray radii reproduce
  // that section change without copying source contour vertices, and
  // sub-millimetre exporter quantization is not baked. Owner 2026-09-22 ("the
  // point of adding holes instead of carving them into the barrel is that we
  // save on triangles"): the extrusion is solid, closed at the mouth. Until then
  // it carried the source bore as a hole: a sixteen-facet 2.383416 entrance
  // reducing to eight facets at the floor (2.383416*cos(pi/8)/cos(faceAngle)),
  // 5.078735 source units (115.6 mm) deep to the blind floor at 211.141739 with
  // a dark stock disc at floor+.025. The factory's dark mouth disc at the tube
  // edge hid that recess entirely; the law stays recorded here and in
  // challenger1XSupplied.selftest.mjs.
  polygon(shape,outer);
  const g=new THREE.ExtrudeGeometry(shape,{depth:m(mouth-floor),steps:2,bevelEnabled:false,curveSegments:12});
  const position=g.attributes.position;
  for(let i=0;i<position.count;i++){
    const fraction=position.getZ(i)/m(mouth-floor),rawZ=fraction<.25?floor:fraction<.75?shoulder:mouth;
    const x=position.getX(i),y=position.getY(i),r=Math.hypot(x,y),target=throatRadius(rawZ);
    position.setX(i,x*target/r);position.setY(i,y*target/r);
    position.setZ(i,p(0,0,rawZ)[2]-D.trunnion[2]);
  }
  g.computeVertexNormals();g.computeBoundingBox();return g;
}
/** Release 280 (Kevin 2026-11-28: "they need proper gun assemblies and mantlets for their guns to attach to their
 *  turrets"): the L11A5's mantlet, the armoured block between the cheeks that the gun's cradle and sleeve run through,
 *  pitching with the gun about the trunnion (the gunMount bucket rides rig_gun). It is centred on the turret's axis,
 *  14 mm right of the gun's (the source's trunnion stands off the axis; the pitch axis runs across the turret, so the
 *  block's place along it does not change its swing), 0.7 source units (16 mm) clear of each cheek's inner wall. Its back is cut to the
 *  arc each edge sweeps from -10 to +20 degrees, so it keeps 1.2 source units (27 mm) from the opening's back plate
 *  (challenger1XSuppliedTurret.ts gunOpening) through the whole travel; its front stands back from the cheeks' noses,
 *  its top under their inner edges. Its underside is round, a half circle about the pitch axis no wider than the turned
 *  boss's circle (the boss was trimmed in release 240 so the gun pitches clear of the deck round the turret), so the
 *  block adds no stop to the gun's travel at any bearing (tools/gun-depression-sweep.mjs against the same build without
 *  it). A flat underside's square lower corners hung under and outboard of the boss: the gun stood off the deck at full
 *  elevation from 12 to 150 degrees of yaw and lost up to 4.7 degrees of depression over the front corners. Behind the
 *  trunnion every station's foot stays over the boss's rear edge at full elevation (-7.2 at +20 degrees). Stations in
 *  source units from the trunnion: [along, underside radius, top, half-width]. */
const MANTLET:readonly(readonly[number,number,number,number])[]=[[-5.2,1.6,1.4,7.8],[-4.6,5.0,3.1,7.8],
  [-3.8,6.0,5.3,7.8],[-3.0,6.3,7.5,7.8],[-2.2,6.6,9.5,7.8],[4.6,6.85,8.15,7.8],[11.4,6.0,6.8,7.8],[12.0,5.9,6.2,7.2]];
function addMantlet(P:TankBuilderPort):void{
  const axis=D.turretPivot[0]-D.trunnion[0],bevel=m(.6),shoulder=m(.5),arc=8;
  // counter-clockwise from +z: the underside's half circle left to right, then the flanks and the chamfered top
  const ring=(radius:number,top:number,half:number):[number,number][]=>[
    ...Array.from({length:arc+1},(_,i):[number,number]=>{const a=Math.PI*(1+i/arc);return[radius*Math.cos(a),radius*Math.sin(a)];}),
    [half,shoulder],[half,top-bevel],[half-bevel,top],[-half+bevel,top],[-half,top-bevel],[-half,shoulder],
  ].map(([x,y]):[number,number]=>[axis+x,y]);
  P.add('gunMount',sectionSolid(MANTLET.map(([z,radius,top,half]):SolidSection=>({z:m(z),ring:ring(m(radius),m(top),m(half))}))));
  // the trunnion's caps on the block's flanks, on the pitch axis
  for(const side of[-1,1])P.addEquipment('gunMountDark',KIT.cylX(m(2.6),m(.2),24),axis+side*m(7.75),0,0);
}
export function addChallenger1SuppliedGun(P:TankBuilderPort):void{
  const floor=211.141739;
  const barrel:readonly(readonly[number,number])[]=[[20.748032,0],[20.748032,4.448819],
    [58.188976,5.354331],[117.047241,4.645669],[117.322838,4.370079],
    [125.551178,4.291339],[125.866142,5.472441],[129.645676,5.472441],
    [129.803146,4.724410],[151.850388,4.566929],[152.086609,5.275591],
    [153.543304,5.413],[163.858261,4.291339],[170.708664,3.976378],
    [172.322830,4.251969],[195.314957,4.094489],[196.850388,3.818898],
    [202.401581,4.212599],[202.834641,3.779528],[floor,3.574],[floor,0]];
  P.add('gun',turned(barrel));
  P.add('gun',octagonalThroat());
  // (release 240: the boss behind the trunnion trimmed from 9.78 to 6.6 source units: at 9.78 it hung 1.598 m, under the
  // 1.622 roof round the turret, at every pitch and bearing, so the gun had no clear pitch at any yaw; at 6.6 its rear
  // edge keeps 4 cm over that roof at full elevation)
  // (release 280: the boss now runs inside the mantlet block, so it keeps inside the block's round underside, 0.61 off its axis: 5.6 at its
  // rear face and 6.2 at its widest station, not 6.6 and 7.46, which stood through the block's left flank 11 mm from the
  // cheek wall)
  const mantle:readonly(readonly[number,number])[]=[[17.834646,0],[17.834646,5.6],
    [25.35433,6.2],[32.007874,6.00394],[38.661419,5.41339],
    [58.228348,5.37402],[58.228348,0]];
  P.add('gunMount',turned(mantle));
  addMantlet(P);
  // Actual small longitudinal muzzle-reference hood, not a broad MRS box.
  P.add('gun',KIT.box(m(5.905512),m(3.0),m(14.606292)),0,m(5.15),p(0,0,207.224411)[2]-D.trunnion[2]);
  P.muzzleZ=D.muzzleZ-D.trunnion[2];
}
