import assert from 'node:assert/strict';
import { BufferGeometry, Float32BufferAttribute, Ray, Triangle, Vector3 } from 'three';
import { sectionSolid } from './sectionSolid.ts';
import { polyMultiLoft, pushConvexQuad } from '../factoryGeometry.ts';
import { sampleArmorFace, sampleConvexArmorFace } from './armorFaceSampling.ts';
import { shellPart, mirroredSurfaceError } from '../../../tools/base-shell-audit-math.mjs';
import { shellEdgeTopology, properSurfaceCrossings, weldedPanelConcavity } from '../../../tools/base-shell-integrity.mjs';
import '../../../tools/tank-surface-collect.mjs';
import { createTank } from '../tankFactory.ts';
import { TYPE10_X_DATUMS } from './type10X.ts';
import { betweenBuilds } from '../../../tools/build-loop-yield.mjs';

const close = (a,b,message,tolerance=0.000003) => assert.ok(Math.abs(a-b)<tolerance,`${message}: ${a} vs ${b}`);
function panelFaces(part, count) {
  for(let i=0;i<count;i+=2) assert.ok(weldedPanelConcavity(part.triangles[i],part.triangles[i+1])<0.000003,
    `welded panel ${i/2} must have outward support facets`);
}
const stations=[{z:-1,ring:[[-1,0],[1,0],[.7,1],[-.7,1]]},
  {z:1,ring:[[-.9,0],[.9,0],[.4,.8],[-.4,.8]]}];
const legacy=sectionSolid(stations),explicitDefault=sectionSolid(stations,{sideQuadDiagonal:'ac'});
assert.deepEqual(legacy.attributes.position.array,explicitDefault.attributes.position.array,'default section output stays unchanged');
assert.ok(mirroredSurfaceError(shellPart(legacy),shellPart(legacy)).maxM>.005,'old diagonal is a real asymmetric surface control');
assert.throws(()=>panelFaces(shellPart(legacy),8),/outward support/,'old inward fold must fail');
const welded=sectionSolid(stations,{sideQuadDiagonal:'convex'}),weldedPart=shellPart(welded);
panelFaces(weldedPart,8);close(mirroredSurfaceError(weldedPart,weldedPart).maxM,0,'reflected welded faces agree');
assert.deepEqual(shellEdgeTopology(weldedPart),{boundary:0,nonmanifold:0,inconsistent:0});
assert.equal(properSurfaceCrossings(weldedPart).length,0);assert.ok(weldedPart.volume>0);
const plan=[[-1,1],[1,1],[1,-1],[-1,-1]],rings=[{height:0,inset:1},{height:[1,.8,.9,.7],inset:[.7,.6,.8,.5]}];
const loft=polyMultiLoft(plan,rings,{convexSideQuads:true});panelFaces(shellPart(loft),8);
assert.deepEqual(polyMultiLoft(plan,rings).attributes.position.array,
  polyMultiLoft(plan,rings,{convexSideQuads:false}).attributes.position.array,'default loft output stays unchanged');

// Non-coplanar crossing versus separated triangles exercises the actual face
// intersection predicate, independently of any vehicle implementation.
const trianglePair=(offset=0)=>{
  const g=new BufferGeometry();g.setAttribute('position',new Float32BufferAttribute([
    -1,0,-1,1,0,-1,0,0,1, 0,-1,-.5+offset,0,1,-.5+offset,.2,0,.5+offset,
  ],3));return shellPart(g);
};
assert.ok(properSurfaceCrossings(trianglePair()).length>0,'piercing control rejected');
assert.equal(properSurfaceCrossings(trianglePair(4)).length,0,'separated control remains valid');

// Type 10B dimensions independently exercise a marked roof corner. The
// old bilinear sample is off the physical two-facet roof; the replacement
// point and normal must lie on an emitted support triangle on both sides.
for(const side of [-1,1]){
  let corners=[[.176,.638,1.342],[1.43,.671,.638],[1.375,.616,-.715],[.407,.660,.165]].map(([x,y,z])=>[side*x,y,z]);
  const normal=new Vector3().crossVectors(new Vector3(...corners[1]).sub(new Vector3(...corners[0])),new Vector3(...corners[2]).sub(new Vector3(...corners[0])));
  const ordered=normal.y>0?corners:[corners[0],corners[3],corners[2],corners[1]],positions=[];
  pushConvexQuad(positions,...ordered);
  const triangles=[0,9].map(i=>new Triangle(...[0,3,6].map(k=>new Vector3(...positions.slice(i+k,i+k+3)))));
  const distance=p=>Math.min(...triangles.map(t=>t.closestPointToPoint(p,new Vector3()).distanceTo(p)));
  assert.ok(distance(sampleArmorFace(...corners,.5,.5,[0,1,0]).point)>.015,'old bilinear roof has visible separation');
  for(const u of [.16,.38,.60,.82])for(const v of [.12,.36,.60,.84]){
    const sample=sampleConvexArmorFace(...corners,u,v,[0,1,0]);close(distance(sample.point),0,'cassette seat lies on welded face');
    assert.ok(triangles.some(t=>t.closestPointToPoint(sample.point,new Vector3()).distanceTo(sample.point)<1e-7&&t.getNormal(new Vector3()).dot(sample.normal)>.99999));
  }
}

// Source provenance selects the repaired native structural emissions, not a
// second fixture reconstruction. Each selector has an exact expected count
// so deleting or bypassing the stock cannot silently pass this regression.
// Release 280 (Kevin's markup on the Mk 1's front wall): the supplied Challenger 1 turret's body (8-point section, its
// front end open), its two cheeks (4-point, their rear ends open) and the gun opening's back plate (one quad) are one
// shell joined edge for edge (challenger1XSuppliedTurret.ts body): each part has one cap or none, so none is closed on
// its own, and the four together must be closed and manifold.
const C1_SUPPLIED_FRONT={sectionContour:p=>p.bucket==='hull'?7:p.part.triangles.length===2?0:p.part.size.z>3?8:4,
  capsOf:p=>p.bucket==='hull'?2:1,joinedShell:p=>p.bucket==='turret'};
const targets={
  // release 265: each bow shoulder is cut at the track's inner face (x 1.12) into its inboard half (0.40 m) and the half
  // over the track (0.72 m), each convex, each mirrored by its peer of the same width
  ztz99a2:{expected:4,select:p=>p.bucket==='hull'&&p.site.includes('buildZTZ99A2Hull (')&&((p.part.size.x>.39&&p.part.size.x<.41&&p.part.size.z>2.14&&p.part.size.z<2.15)||(p.part.size.x>.71&&p.part.size.x<.73&&p.part.size.z>2.29&&p.part.size.z<2.31))&&p.part.bounds.max.y<1.63,convexAll:true,mirrorPair:true},
  k2_black_panther:{expected:3,select:p=>p.bucket==='turret'&&p.part.geometryType==='BufferGeometry'&&p.part.triangles.length===92&&p.site.includes('k2X.ts'),sectionContour:p=>p.part.size.x>2?8:6},
  // owner 2026-11-04 ("tbf the k21 turret just neds to be completely redesigined. it just wrong"): new K21 turret
  // (profiles/k21Turret.ts addShell/addSideKit): the lofted 5-station shell became six closed convex plates cut from one
  // set of measured planes (rear body, the two front halves either side of the gun slot, the slot floor and its two
  // chamfered corners) and the left wall's appliqué panel; the hull's 14-point section is unchanged
  k21:{expected:8,select:p=>p.part.geometryType==='BufferGeometry'&&((p.bucket==='hull'&&p.site.includes('buildK21Hull (')&&p.part.size.z>6)||(['turret','turretExternalArmor'].includes(p.bucket)&&p.site.includes('k21Turret.ts'))),sectionContour:p=>p.bucket==='hull'?14:0},
  marder2:{expected:4,select:p=>p.part.geometryType==='BufferGeometry'&&p.site.includes('buildMarder2 (')&&((p.bucket==='hull'&&p.part.size.z>7)||(p.bucket==='turret'&&p.part.vertices.length>8)),sectionContour:p=>p.bucket==='hull'?8:p.part.size.x>2?6:5},
  challenger1_mk3:{expected:6,select:p=>(p.bucket==='turret'&&p.site.includes('at body (')&&p.site.includes('challenger1XSuppliedTurret.ts'))||(p.bucket==='hull'&&p.site.includes('at sponson (')&&p.site.includes('challenger1XSuppliedHull.ts')),...C1_SUPPLIED_FRONT},
  // release 262: the Mk 1 and Mk 2 on the Mk 3's supplied-file build
  challenger1_mk2:{expected:6,select:p=>(p.bucket==='turret'&&p.site.includes('at body (')&&p.site.includes('challenger1XSuppliedTurret.ts'))||(p.bucket==='hull'&&p.site.includes('at sponson (')&&p.site.includes('challenger1XSuppliedHull.ts')),...C1_SUPPLIED_FRONT},
  challenger1_mk1:{expected:6,select:p=>(p.bucket==='turret'&&p.site.includes('at body (')&&p.site.includes('challenger1XSuppliedTurret.ts'))||(p.bucket==='hull'&&p.site.includes('at sponson (')&&p.site.includes('challenger1XSuppliedHull.ts')),...C1_SUPPLIED_FRONT},
  // release 262: the FV4030/5's slab-sided body, gun ridge, two sloped cheeks and the two gun-nose plates either side
  // of the slot (challenger1HistoricTurret.ts)
  challenger_x:{expected:6,select:p=>p.bucket==='turret'&&p.site.includes('at shell (')&&p.site.includes('challenger1HistoricTurret.ts')&&p.part.geometryType==='BufferGeometry',sectionContour:p=>p.part.size.x>1.2?8:p.part.size.z>1?7:6},
  kf41_lynx:{expected:8,select:p=>(p.bucket==='hull'&&p.site.includes('buildLynxHull (')&&p.part.geometryType==='BufferGeometry'&&(p.part.vertices.length===70||(p.part.vertices.length===8&&p.part.bounds.max.z<-3)))||(p.bucket==='turret'&&((p.site.includes('buildLynxTurretArmor (')&&p.part.vertices.length===30)||p.site.includes('addLynxTurretCheek ('))),sectionContour:p=>p.part.geometryType==='ExtrudeGeometry'?null:p.bucket==='hull'?(p.part.vertices.length===70?10:4):p.part.vertices.length===30?6:5},
  lrmv_lynx:{expected:6,select:p=>(p.bucket==='hull'&&p.site.includes('buildLynxHull (')&&p.part.geometryType==='BufferGeometry'&&(p.part.vertices.length===70||(p.part.vertices.length===8&&p.part.bounds.max.z<-3)))||(p.bucket==='turret'&&p.site.includes('buildLrmvLynx (')&&p.part.geometryType==='BufferGeometry'&&[8,24].includes(p.part.vertices.length)),sectionContour:p=>p.bucket==='hull'?(p.part.vertices.length===70?10:4):p.part.vertices.length===24?6:4},
  carro45t:{expected:3,select:p=>p.bucket==='turret'&&p.part.geometryType==='BufferGeometry'&&p.site.includes('buildCarro45TTurretStage1 (')&&p.part.vertices.length>8,sectionContour:p=>p.part.size.x>2?8:5},
  // 274: the Strv 103 family's one casemate (profiles/strv103Hull.ts: the chamfered tub and the sponsoned upper body, two
  // closed section solids over the measured stations)
  strv103b:{expected:2,select:p=>p.bucket==='hull'&&p.site.includes('at casemate (')&&p.site.includes('strv103Hull.ts'),sectionContour:p=>p.part.vertices.length<=60?6:8,mirror:true},
  strv103a:{expected:2,select:p=>p.bucket==='hull'&&p.site.includes('at casemate (')&&p.site.includes('strv103Hull.ts'),sectionContour:p=>p.part.vertices.length<=60?6:8,mirror:true},
  strv103e:{expected:2,select:p=>p.bucket==='hull'&&p.site.includes('at casemate (')&&p.site.includes('strv103Hull.ts'),sectionContour:p=>p.part.vertices.length<=60?6:8,mirror:true},
  // 274: the UDES 03 (the trials prototype), the netted 103B and the Strv 152 on the same casemate
  udes03:{expected:2,select:p=>p.bucket==='hull'&&p.site.includes('at casemate (')&&p.site.includes('strv103Hull.ts'),sectionContour:p=>p.part.vertices.length<=60?6:8,mirror:true},
  strv103b_net:{expected:2,select:p=>p.bucket==='hull'&&p.site.includes('at casemate (')&&p.site.includes('strv103Hull.ts'),sectionContour:p=>p.part.vertices.length<=60?6:8,mirror:true},
  strv152:{expected:2,select:p=>p.bucket==='hull'&&p.site.includes('at casemate (')&&p.site.includes('strv103Hull.ts'),sectionContour:p=>p.part.vertices.length<=60?6:8,mirror:true},
  m1a2_abrams:{expected:2,select:p=>p.site.includes('buildTurretArmor (')&&p.site.includes('abramsSourceX.ts')&&p.bucket==='turret'&&p.part.size.z>2&&p.part.bounds.max.z>2&&p.part.bounds.min.z>-.02&&p.part.size.x>1},
  // release 263: the rebuilt ZTZ-85-III's welded hexagon is one convex hull (profiles/ztz85iii.ts weldedShell)
  ztz85_iii:{expected:1,select:p=>p.site.includes('addTurret (')&&p.site.includes('ztz85iii.ts')&&p.bucket==='turret'&&p.part.size.x>2.2,convexAll:true,mirror:true},
  // the hull section's 7 stations became 11 when release 240's engine-block ramp climbed under the turret (9b4d25ad55):
  // (11-1)×6×2 sides + 2×4 caps = 128 triangles, 80 before
  sabra_mk2:{expected:3,select:p=>(p.site.includes('buildSabraHull (')&&p.part.triangles.length===128)||(p.site.includes('buildSabraTurretArmor (')&&p.bucket==='turret'&&p.part.triangles.length===44),mirror:true},
  // release 275 (china-turrets-275, from photographs): the turret shell stops at z .64 (4 hexagon stations, 44 triangles;
  // 6 and 68 when it ran out to the old pointed nose), and the front is the two add-on modules either side of the
  // mantlet slot (profiles/type96bX.ts addType96FrontModules, 6 stations of 5, 56 triangles), each the other's mirror
  type96b:{expected:5,select:p=>p.part.triangles.length>24&&((p.site.includes('buildType96Hull (')&&p.bucket==='hull'&&p.part.geometryType!=='ExtrudeGeometry')||(p.site.includes('buildType96Turret (')&&p.bucket==='turret'&&p.part.geometryType==='BufferGeometry'&&p.part.triangles.length===44)||(p.site.includes('addType96FrontModules (')&&p.bucket==='turret'&&p.part.vertices.length===30&&p.part.triangles.length===56)),
    mirror:p=>!p.site.includes('addType96FrontModules (')},
  // release 267: the 10B on the true-size Type 10's welded turret (profiles/type10X.ts turretArmor: the shell, 10 stations
  // of a 12-point ring, 236 triangles, and a cheek nose either side of the boot, 7 stations of 7, 94, measured unequal)
  // with the upgrade's two add-on wedges over the cheeks (japan.ts addType10BWedges, 3 stations of 4, 20, laid in
  // turretDetail). The wedges' side panels are the contours read here: the Type 10 turret's own quads are not convex-split.
  type10b:{expected:5,buckets:['turretDetail'],select:p=>p.part.geometryType==='BufferGeometry'&&((p.bucket==='turret'&&p.site.includes('turretArmor (')&&p.site.includes('/type10X.ts:')&&((p.part.vertices.length===120&&p.part.triangles.length===236)||(p.part.vertices.length===49&&p.part.triangles.length===94)))||(p.bucket==='turretDetail'&&p.site.includes('addType10BWedges (')&&p.part.vertices.length===12&&p.part.triangles.length===20)),sectionContour:p=>p.bucket==='turretDetail'?4:null},
  k1a1:{expected:2,select:p=>(p.site.includes('hullBody (')&&p.bucket==='hull'&&p.part.bounds.min.z>2&&p.part.bounds.max.z<3.49)||(p.site.includes('turretBody (')&&p.bucket==='turret'&&p.part.triangles.length===92)},
  // release 262: the STB-1 and the Type 74 share one family hull (profiles/type74Family.ts addHullBody), the welded tub
  // between the tracks (6-point section) and the two sponsons over them (5-point sections)
  stb1:{expected:3,select:p=>p.site.includes('addHullBody (')&&p.site.includes('type74Family.ts')&&p.bucket==='hull'&&p.part.geometryType==='BufferGeometry',sectionContour:p=>p.part.size.x>1.9?6:5,tubAndSponsons:true},
  type74:{expected:3,select:p=>p.site.includes('addHullBody (')&&p.site.includes('type74Family.ts')&&p.bucket==='hull'&&p.part.geometryType==='BufferGeometry',sectionContour:p=>p.part.size.x>1.9?6:5,tubAndSponsons:true},
  t90ms_2011:{expected:1,select:p=>p.site.includes('at turret (')&&p.site.includes('/t90msX.ts:')&&p.bucket==='turret'&&p.part.triangles.length===268},
  mbt70:{expected:1,select:p=>p.bucket==='turret'&&p.part.bounds.min.z<-2.91&&p.part.bounds.max.z>1.6&&p.part.vertices.length>80},
  challenger2:{expected:2,select:p=>p.bucket==='hull'&&p.part.size.x<.021&&p.part.size.z>7&&p.part.bounds.min.y>1.16},
  t90sm_2013:{expected:1,select:p=>p.site.includes('buildT90SMXTurret (')&&p.bucket==='turret'&&p.part.triangles.length===156},
};
let checked=0;
for(const [id,config]of Object.entries(targets))for(const quality of ['high','low']){
  await betweenBuilds(); // the last build is free to go (tools/build-loop-yield.mjs)
  const emissions=[];
  const tank=createTank(id,null,{proceduralOnly:true,quality,camoSeed:4242,geometryReceipt:true,
    partCensus(bucket,g,source){if(source==='add'&&(['hull','turret','turretExternalArmor','turretDark',...config.buckets??[]].includes(bucket)||g.userData.nativeShellFixtureRole))emissions.push({bucket,g,site:new Error().stack??''});}});
  try{
    const parts=emissions.map(p=>({...p,part:shellPart(p.g,{geometryType:p.g.type})})).filter(config.select);
    assert.equal(parts.length,config.expected,`${id}/${quality} complete repaired stock is present`);
    for(const entry of parts){
      const {part,g}=entry;
      if(config.sectionContour){
        // Read actual emitted triangle pairs, retaining degenerate datum
        // triangles so cap indices cannot shift onto an unrelated face.
        const pos=g.getAttribute('position'),n=config.sectionContour(entry);
        const sideVertices=pos.count-3*(config.capsOf?.(entry)??2)*(n-2);
        for(let i=0;n&&i<sideVertices;i+=6){
          const pair=new BufferGeometry();pair.setAttribute('position',new Float32BufferAttribute(Array.from(pos.array.slice(i*3,(i+6)*3)),3));
          const triangles=shellPart(pair).triangles;
          if(triangles.length===2)assert.ok(weldedPanelConcavity(...triangles)<.000003,`${id}/${quality} section panel ${i/6} outward facets`);
          pair.dispose();
        }
      }
      if(config.convexAll)for(const face of part.triangles){const n=face.triangle.getNormal(new Vector3());
        for(const v of part.vertices)assert.ok(n.dot(new Vector3(...v).sub(face.triangle.a))<.000003,`${id}/${quality} convex welded body`);}
      if(config.mirrorPair){const peer=parts.find(p=>p!==entry&&p.part.bounds.min.x*part.bounds.min.x<0&&Math.abs(p.part.size.x-part.size.x)<.005);assert.ok(peer,'opposite shoulder present');
        close(mirroredSurfaceError(part,peer.part).maxM,0,`${id}/${quality} paired shoulder interiors`);}

      assert.equal(properSurfaceCrossings(part).length,0,`${id}/${quality} structural face crossings`);
      const edges=shellEdgeTopology(part);assert.equal(edges.inconsistent,0,`${id}/${quality} consistent native winding`);
      assert.equal(edges.nonmanifold,0,`${id}/${quality} manifold native panels`);
      if(!config.cap&&!config.joinedShell?.(entry))assert.equal(edges.boundary,0,`${id}/${quality} closed finite stock`);
      if(config.panels)panelFaces(part,config.panels);
      if(id==='k1a1'&&part.triangles.length===92)panelFaces(part,80);
      if(config.tubAndSponsons){
        // the tub is its own mirror (its nose chamfers taper, so it is not one convex body); each sponson mirrors the other
        if(part.bounds.min.x<0&&part.bounds.max.x>0)close(mirroredSurfaceError(part,part).maxM,0,`${id}/${quality} tub mirror interiors`);
        else{const peer=parts.find(p=>p!==entry&&p.part.bounds.min.x*p.part.bounds.max.x>0&&p.part.bounds.min.x*part.bounds.min.x<0);
          assert.ok(peer,`${id}/${quality} opposite sponson present`);close(mirroredSurfaceError(part,peer.part).maxM,0,`${id}/${quality} paired sponsons`);}
        if(id==='stb1'&&part.bounds.min.x*part.bounds.max.x>0)for(const face of part.triangles){const n=face.triangle.getNormal(new Vector3());
          for(const v of part.vertices)assert.ok(n.dot(new Vector3(...v).sub(face.triangle.a))<.000003,'STB sponson is outward convex stock');}
      }
      if(id==='type10b'&&entry.bucket==='turretDetail'){
        // the wedges mirror each other about the hull's centreline, 2.76 mm off the turret's own frame (its pivot's x)
        const hullFrame=e=>{const moved=e.g.clone().translate(TYPE10_X_DATUMS.turretPivot[0],0,0),shell=shellPart(moved);moved.dispose();return shell;};
        const peer=parts.find(p=>p!==entry&&p.bucket==='turretDetail');assert.ok(peer,`${id}/${quality} opposite wedge present`);
        close(mirroredSurfaceError(hullFrame(entry),hullFrame(peer)).maxM,0,`${id}/${quality} paired wedges`);
      }
      if(id==='type96b'&&entry.site.includes('addType96FrontModules (')){
        const peer=parts.find(p=>p!==entry&&p.site.includes('addType96FrontModules ('));assert.ok(peer,`${id}/${quality} opposite front module present`);
        assert.ok(part.bounds.max.x*peer.part.bounds.max.x<0,`${id}/${quality} front modules sit either side of the slot`);
        close(mirroredSurfaceError(part,peer.part).maxM,0,`${id}/${quality} paired front modules`);
      }
      if(typeof config.mirror==='function'?config.mirror(entry):config.mirror)close(mirroredSurfaceError(part,part).maxM,0,`${id}/${quality} mirror interiors`);
      if(config.cap){
        const top=part.bounds.max.y,roof=part.triangles.filter(t=>t.points.every(p=>Math.abs(p[1]-top)<.000001));
        // Base roof is 3.70060687152 m² before the vehicle's authored 1.05 scale.
        close(roof.reduce((sum,t)=>sum+t.area,0),3.70060687152*1.05**2,'T90 roof stays inside its concave outline',.00001);
      }
      checked++;
    }
    if(config.joinedShell){
      const joined=parts.filter(config.joinedShell),soup=new BufferGeometry();
      soup.setAttribute('position',new Float32BufferAttribute(joined.flatMap(({g})=>Array.from(g.getAttribute('position').array)),3));
      const edges=shellEdgeTopology(shellPart(soup));soup.dispose();
      assert.ok(joined.length>1&&edges.boundary===0&&edges.nonmanifold===0&&edges.inconsistent===0,
        `${id}/${quality} the joined shell is closed and manifold (${joined.length} parts, ${JSON.stringify(edges)})`);
    }
    if(id==='kf41_lynx'||id==='lrmv_lynx'){
      const scale=.9,body=parts.find(p=>p.bucket==='turret'&&p.part.vertices.length===(id==='kf41_lynx'?30:24)).part;
      const role=id==='kf41_lynx'?'lynx-cheek-fastener-washer':'lrmv-cheek-fitting';
      const fixtures=emissions.filter(p=>p.g.userData.nativeShellFixtureRole===role);
      assert.equal(fixtures.length,id==='kf41_lynx'?16:8,'all bilateral armor-mounted fittings are present');
      for(const {g}of fixtures){
        const fixture=shellPart(g),center=fixture.bounds.getCenter(new Vector3());
        const ray=new Ray(new Vector3(Math.sign(center.x)*3,center.y,center.z),new Vector3(-Math.sign(center.x),0,0));
        let best=Infinity,normal;
        for(const face of body.triangles){const hit=ray.intersectTriangle(face.triangle.a,face.triangle.b,face.triangle.c,false,new Vector3());
          if(hit&&hit.distanceTo(ray.origin)<best){best=hit.distanceTo(ray.origin);normal=face.triangle.getNormal(new Vector3());}}
        assert.ok(normal,'fitting has an actual native carrier');
        let tested=0;
        const separation=point=>{
          const probe=new Ray(point.clone().addScaledVector(normal,1),normal.clone().negate());let distance=Infinity;
          for(const face of body.triangles){const hit=probe.intersectTriangle(face.triangle.a,face.triangle.b,face.triangle.c,false,new Vector3());if(hit)distance=Math.min(distance,hit.distanceTo(probe.origin));}
          return distance-1;
        };
        for(const face of fixture.triangles)if(face.triangle.getNormal(new Vector3()).dot(normal)<-.999){
          const point=face.triangle.getMidpoint(new Vector3());
          close(separation(point),-(id==='kf41_lynx'?.001:.002)*scale,'fixture foot embeds in actual carrier',.00001);
          assert.ok(separation(point.clone().addScaledVector(normal,.05))>.04,'detached fitting is a failing control');tested++;
        }
        assert.ok(tested>=2,'fitting back faces independently tested');
      }
      if(id==='kf41_lynx'){
        const pockets=parts.filter(p=>p.part.geometryType==='ExtrudeGeometry');assert.equal(pockets.length,2);
        const front=y=>y<=2.76?1.63+.525*(y-2.64):1.693-1.75*(y-2.76);
        const oldY=[2.4,2.61,2.825];
        assert.ok(Math.abs(oldY.map(front).reduce((a,b)=>a+b)/3-front(oldY.reduce((a,b)=>a+b)/3))>.04,
          'a triangle bridging the roof break is a material phantom-surface control');
        for(const {part}of pockets){
          for(const face of part.triangles){const normal=face.triangle.getNormal(new Vector3());if(Math.abs(normal.z)<.3)continue;
            const center=face.triangle.getMidpoint(new Vector3()),worldY=center.y/scale+2.29;
            const expected=(front(worldY)-(normal.z>0?0:.21)+.15)*scale;
            close(center.z,expected,'aperture stock obeys actual planar roof breaks',.000002);
          }
          const x=part.bounds.min.x<0?-.545:.745;
          for(const y of [2.60,2.75,2.78]){
            const ray=new Ray(new Vector3(x*scale,(y-2.29)*scale,3),new Vector3(0,0,-1));
            assert.equal(part.triangles.filter(face=>ray.intersectTriangle(face.triangle.a,face.triangle.b,face.triangle.c,false,new Vector3())).length,0,
              'the real optical aperture stays empty through both roof slopes');
          }
        }
      }
    }
    if(id==='sabra_mk2'){
      const source=parts.find(p=>p.part.bounds.min.z>.4).part;
      const covers=emissions.filter(p=>p.bucket==='turretExternalArmor'&&p.site.includes('buildSabraTurretArmor ('));
      assert.equal(covers.length,4,'all four Sabra roof covers remain');
      for(const {g}of covers){
        const cover=shellPart(g);assert.deepEqual(shellEdgeTopology(cover),{boundary:0,nonmanifold:0,inconsistent:0},'continuous finite Sabra cover');
        for(const triangle of cover.triangles)if(triangle.triangle.getNormal(new Vector3()).y>.3){
          const point=triangle.triangle.getMidpoint(new Vector3()),ray=new Ray(point.clone().add(new Vector3(0,1,0)),new Vector3(0,-1,0));
          let y=-Infinity;for(const t of source.triangles){const h=ray.intersectTriangle(t.triangle.a,t.triangle.b,t.triangle.c,false,new Vector3());if(h)y=Math.max(y,h.y);}
          close(point.y-y,.012,'cover follows actual native welded face');
        }
      }
    }
  }finally{tank.dispose();}
}
for(const g of [legacy,explicitDefault,welded,loft])g.dispose();
console.log(`welded shell surfaces: ${checked} native HIGH/LOW structural parts, fitted covers, and geometric negative controls passed`);
