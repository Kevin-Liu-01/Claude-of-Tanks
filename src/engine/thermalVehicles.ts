import {Matrix4,Mesh,MeshStandardMaterial,Vector4,type Material,type Object3D} from 'three';
import {tagUnlitVehiclePixels} from './vehicleOcclusion.ts';
import {lightTune} from './lightModelCore.ts';
import {heatPartOf,installPieceFrames,pieceFramesOf,vehicleMeshRevision,type PieceFrames} from './pieceFrames.ts';
export {heatPartOf};
interface ThermalActor {
  id?:string;team?:string;networkVisible?:boolean;
  combat?:{destroyed?:boolean}|null;
  visual?:{root?:Object3D|null}|null;
  /** (fx-ir-hull-heat-229) the hull's length and its engine module (the damage model's box, in the hull's frame) */
  spec?:{dims?:{hullLengthM?:number}|null;armor?:{modules?:ReadonlyArray<{module?:string;min?:ArrayLike<number>;max?:ArrayLike<number>}>|null}|null}|null;
  /** (fx-ir-hull-heat-229) its ground speed (m/s): the running gear warms by it */
  state?:{speed?:number}|null;
}
/** (ac130-fx-228 follow-up, the coordinator: "a killed vehicle goes dark at once in thermal") a destroyed hull keeps its
 * heat and cools: its stand-in's heat share falls as exp(-age / WRECK_COOL_S) from the battle (sim) time it was first
 * seen destroyed, in WRECK_HEAT_LEVELS steps, until under 1 / WRECK_HEAT_LEVELS it is the cold wreck's own material.
 * Render-only and deterministic: the age is the simulation clock's. (240, the coordinator: "a wreck reads cold from ~5 s")
 * 20 s -> 30 s: a burning hull holds its fire for its column's ~40 s; and the share now walks the emission down the heat
 * lens's grade window (WRECK_HEAT_FLOOR, cotHeatEmission) instead of scaling it, which put a half-hot wreck under the
 * window's cold edge (1.55) about ten seconds after the kill. */
export const WRECK_COOL_S = 30;
/** (240) the emission a wreck's heat share walks down to (cotHeatEmission): just under the heat lens's cold edge
 *  (engine/post.ts thermalHeat: 1.55 .. 3.1), so a cooling wreck fades through the window's greys to cold */
export const WRECK_HEAT_FLOOR = 1.45;
export const WRECK_HEAT_LEVELS = 12;
/** The wreck's heat share (0..1, quantised; 0 = cold) `ageS` seconds after it was destroyed. */
export function wreckHeatLevel(ageS:number):number{
  if(!(ageS>=0))return 0;
  const level=Math.round(Math.exp(-ageS/WRECK_COOL_S)*WRECK_HEAT_LEVELS);
  return level>=1?level/WRECK_HEAT_LEVELS:0;
}
/** (fx-ir-hull-heat-229, the coordinator: "close up a live hull is a flat white slab: the heat signal saturates") a hull's
 * heat map in the heat lens, in emission (the grade reads 1.55 .. 3.1 as cold .. white-hot): the engine deck and its
 * exhaust end hottest (round the damage model's engine box, up through the deck), the running gear warm by the drive
 * heat, the barrel by the gun heat, the hull sides and turret cooler. A hull small on the screen keeps the old flat
 * white-hot (HEAT_FAR): the map fades in from HEAT_NEAR_A to HEAT_NEAR_B of the screen's height along its length. */
export const HEAT_FAR = 4;
export const HEAT_HULL = 2.2;
export const HEAT_ENGINE = 4.6;
/** The engine heat's falloff (m), a uniform (the QA hook's THERMAL_ENGINE_R tunes it). (fx-ir-day-heat-229) 1.2 m was
 *  tried for softer edges and taken back: the blind critic preferred 0.7 at night (a close hull's white share of its hot
 *  pixels 15-17 % at 0.7, 31 % at 1.2 — the engine's white core grew from 0.49 to 0.85 m past its box). */
export const HEAT_ENGINE_R = 0.7;
export const HEAT_GEAR_COLD = 1.5, HEAT_GEAR_HOT = 2.8;
export const HEAT_GUN_COLD = 1.7, HEAT_GUN_HOT = 3.4;
export const HEAT_NEAR_A = 0.06, HEAT_NEAR_B = 0.13;
/** a friendly hull's share of a hostile's heat (the old 2.2 against 4) */
export const HEAT_FRIENDLY = 0.55;
/** The drive heat (0..1): the running gear warms toward |speed| / DRIVE_HOT_MPS over DRIVE_WARM_S and cools over
 * DRIVE_COOL_S — one exact exponential per frame on the simulation clock. */
export const DRIVE_HOT_MPS = 8, DRIVE_WARM_S = 25, DRIVE_COOL_S = 90;
export function driveHeatStep(heat:number,speedMps:number,dtS:number):number{
  if(!(dtS>0))return heat;
  const target=Math.min(1,Math.abs(speedMps||0)/DRIVE_HOT_MPS);
  return target+(heat-target)*Math.exp(-dtS/(target>heat?DRIVE_WARM_S:DRIVE_COOL_S));
}
/** The gun heat (0..1): each shot adds GUN_SHOT_HEAT (and more for a heavier calibre), cooling over GUN_COOL_S — in
 * closed form on the shots' own simulation times (`shell:fired`'s timeS). */
const GUN_SHOT_HEAT = 0.12, GUN_SHOT_CALIBRE_HEAT = 0.25;
export const GUN_COOL_S = 40;
export function gunShotHeat(caliberMm:number):number{
  return GUN_SHOT_HEAT+GUN_SHOT_CALIBRE_HEAT*Math.min(1,Math.max(0,((caliberMm||0)-30)/122));
}
export function gunHeatAt(heat:number,shotAtS:number,timeS:number):number{
  const age=timeS-shotAtS;
  return age>=0?heat*Math.exp(-age/GUN_COOL_S):0;
}
const f=(v:number):string=>v.toFixed(3);
const HEAT_VERTEX_PARS=`uniform mat4 uHeatInv;
uniform vec4 uHeatK;
varying vec3 vHeatP;
varying float vHeatNear;`;
const HEAT_VERTEX=`
  {
    vec4 heatW = vec4( transformed, 1.0 );
    #ifdef USE_BATCHING
      heatW = batchingMatrix * heatW;
    #endif
    #ifdef USE_INSTANCING
      heatW = instanceMatrix * heatW;
    #endif
    vHeatP = ( uHeatInv * modelMatrix * heatW ).xyz;
    // the hull's length on the screen (a share of its height): the map fades in as the hull grows
    float heatSpan = 0.5 * projectionMatrix[ 1 ][ 1 ] * uHeatK.w / max( -mvPosition.z, 1.0 );
    vHeatNear = smoothstep( ${f(HEAT_NEAR_A)}, ${f(HEAT_NEAR_B)}, heatSpan );
  }`;
const HEAT_FRAGMENT_PARS=`uniform vec4 uHeatEng0; // the engine box's min xyz, the falloff squared
uniform vec4 uHeatEng1; // its max xyz, 1 for a wreck (its heat share walks the emission to WRECK_HEAT_FLOOR)
uniform vec4 uHeatK;
uniform float uHeatPart;
varying vec3 vHeatP;
varying float vHeatNear;
float cotHeatEmission() {
  float e;
  if ( uHeatPart > 1.5 ) e = ${f(HEAT_GUN_COLD)} + ${f(HEAT_GUN_HOT)} * uHeatK.y;
  else if ( uHeatPart > 0.5 ) e = ${f(HEAT_GEAR_COLD)} + ${f(HEAT_GEAR_HOT)} * uHeatK.x;
  else {
    // round the engine box in plan, up through the deck above it (to 0.6 m over its top), cooling below it
    vec3 c = 0.5 * ( uHeatEng0.xyz + uHeatEng1.xyz ), h = 0.5 * ( uHeatEng1.xyz - uHeatEng0.xyz );
    vec2 dxz = max( abs( vHeatP.xz - c.xz ) - h.xz, 0.0 );
    float dy = max( uHeatEng0.y - vHeatP.y, 0.0 ) + max( vHeatP.y - uHeatEng1.y - 0.6, 0.0 );
    e = ${f(HEAT_HULL)} + ${f(HEAT_ENGINE)} * exp( -( dot( dxz, dxz ) + dy * dy ) / max( uHeatEng0.w, 1e-3 ) );
  }
  float hot = mix( ${f(HEAT_FAR)}, e, vHeatNear );
  return mix( hot * uHeatK.z, mix( ${f(WRECK_HEAT_FLOOR)}, hot, uHeatK.z ), uHeatEng1.w );
}`;
/** One vehicle's heat state and the uniforms its stand-ins share. */
interface HeatRecord {
  inv:{value:Matrix4};eng0:{value:Vector4};eng1:{value:Vector4};k:{value:Vector4};
  /** per source material: its stand-ins by part (hull, gear, gun) */
  materials:Map<Material,Material[]>;
  drive:number;clockS:number;lengthM:number;
}
/** The heat stand-ins' one program (every vehicle's and part's alike: only the uniforms differ). */
function installHeatProgram(m:MeshStandardMaterial,rec:HeatRecord,part:number,pieces?:PieceFrames):void {
  const partU={value:part};
  m.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{uHeatInv:rec.inv,uHeatEng0:rec.eng0,uHeatEng1:rec.eng1,uHeatK:rec.k,uHeatPart:partU});
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\n'+HEAT_VERTEX_PARS)
      .replace('#include <project_vertex>','#include <project_vertex>'+HEAT_VERTEX);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\n'+HEAT_FRAGMENT_PARS)
      .replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance = vec3( cotHeatEmission() ) * ( 0.62 + 0.38 * abs( normal.z ) );');
    // 2026-10-18 (the wheel-band lane, round 3): the heat stand-ins write the vehicle alpha (tagUnlitVehiclePixels),
    // or the aerial pass's ground occlusion took a hot hull's running gear under the belly line for ground and
    // cooled it below a straight edge at the belly + 2 cm
    tagUnlitVehiclePixels(shader);
    // (draw-batching-287) a merged hull draw: each piece in its owner's frame, with its own part's heat
    if(pieces){
      installPieceFrames(shader,pieces);
      shader.fragmentShader=shader.fragmentShader.replace('uniform float uHeatPart;','flat varying float vPieceHeat;').replaceAll('uHeatPart','vPieceHeat');
    }
  };
  // (pipelines-292) by the frame array's length too: a whole near hull draw's is longer than a far one's
  m.customProgramCacheKey=()=> pieces?`thermal-vehicle-v3|pieces${pieces.maxParts}`:'thermal-vehicle-v3';
}
const HEAT_PART_NAMES=['hull','running gear','gun'] as const;
/**
 * A heat stand-in for `source` (battle-spikes-253): a fresh standard material carrying only what the heat picture or the
 * silhouette reads — the surface's normal detail (normal and bump maps: the heat's `normal.z` shading), its displaced
 * shape, its cutouts and blending, its side, depth, stencil and clipping. The stand-in's diffuse is 0.035 grey under a
 * 2-4 emission, so the albedo, roughness, metalness, occlusion, light and environment maps, the vertex colours and a
 * physical material's extras changed nothing a heat lens shows — but a `source.clone()` kept them, and each combination
 * the fleet's materials make was its own program: 25 programs a 7 v 7 battle (16 hulls, 8 running gears, a gun), each a
 * link and, on its first-bind render, a GPU pipeline the GPU process built on its main thread in the battle's first
 * seconds (100-750 ms GPU stalls in cold battles). The stand-ins of sources that differ only in those share a program.
 */
export function heatStandIn(source:MeshStandardMaterial,part:number):MeshStandardMaterial{
  const own=new MeshStandardMaterial();
  own.name='Thermal vehicle '+HEAT_PART_NAMES[part];own.color.setRGB(.035,.035,.035);
  own.emissive.setRGB(1,1,1);own.emissiveIntensity=1;own.metalness=0;own.roughness=1;
  // the surface's normal detail and shape
  own.normalMap=source.normalMap;own.normalMapType=source.normalMapType;own.normalScale.copy(source.normalScale);
  own.bumpMap=source.bumpMap;own.bumpScale=source.bumpScale;
  own.displacementMap=source.displacementMap;own.displacementScale=source.displacementScale;own.displacementBias=source.displacementBias;
  own.flatShading=source.flatShading;own.wireframe=source.wireframe;own.fog=source.fog;
  // coverage: the cutouts, the blending, the faces drawn
  own.alphaMap=source.alphaMap;own.alphaTest=source.alphaTest;own.alphaHash=source.alphaHash;own.alphaToCoverage=source.alphaToCoverage;
  own.transparent=source.transparent;own.opacity=source.opacity;own.premultipliedAlpha=source.premultipliedAlpha;
  own.blending=source.blending;own.blendSrc=source.blendSrc;own.blendDst=source.blendDst;own.blendEquation=source.blendEquation;
  own.blendSrcAlpha=source.blendSrcAlpha;own.blendDstAlpha=source.blendDstAlpha;own.blendEquationAlpha=source.blendEquationAlpha;
  own.side=source.side;own.shadowSide=source.shadowSide;own.dithering=source.dithering;own.toneMapped=source.toneMapped;
  // depth, stencil, clipping: the stand-in occludes and is occluded as the hull is
  own.depthTest=source.depthTest;own.depthWrite=source.depthWrite;own.depthFunc=source.depthFunc;
  own.polygonOffset=source.polygonOffset;own.polygonOffsetFactor=source.polygonOffsetFactor;own.polygonOffsetUnits=source.polygonOffsetUnits;
  own.stencilWrite=source.stencilWrite;own.stencilWriteMask=source.stencilWriteMask;own.stencilFunc=source.stencilFunc;
  own.stencilRef=source.stencilRef;own.stencilFuncMask=source.stencilFuncMask;own.stencilFail=source.stencilFail;
  own.stencilZFail=source.stencilZFail;own.stencilZPass=source.stencilZPass;
  own.clippingPlanes=source.clippingPlanes;own.clipIntersection=source.clipIntersection;own.clipShadows=source.clipShadows;
  own.colorWrite=source.colorWrite;own.forceSinglePass=source.forceSinglePass;own.visible=source.visible;
  own.userData=JSON.parse(JSON.stringify(source.userData));
  return own;
}
/** Temporary render-only materials: preserve geometry, depth, alpha cutouts and
 * spotting visibility. Never change a shared fleet material or reveal an actor. */
export function createThermalVehicles(){
  const meshes=new WeakMap<Object3D,Mesh[]>();
  const revisions=new WeakMap<Object3D,number>();
  const parts=new WeakMap<Object3D,Uint8Array>();
  let warmed = new WeakSet<Object3D>();
  const records=new WeakMap<Object3D,HeatRecord>();
  /** (follow-up) the battle time each hull was first seen destroyed */
  const destroyedAt=new WeakMap<Object3D,number>();
  /** (fx-ir-hull-heat-229) each shooter's gun heat at its last shot and that shot's simulation time */
  const shots=new Map<string,{heat:number;atS:number}>();
  const changed:Mesh[]=[];const originals:Array<Material|Material[]>=[];
  function record(root:Object3D,actor:ThermalActor):HeatRecord {
    let rec=records.get(root);
    if(!rec){
      rec={inv:{value:new Matrix4()},eng0:{value:new Vector4()},eng1:{value:new Vector4()},k:{value:new Vector4(0,0,1,7)},
        materials:new Map(),drive:0,clockS:NaN,lengthM:7};
      const length=actor.spec?.dims?.hullLengthM;
      if(typeof length==='number'&&length>0)rec.lengthM=length;
      // the engine: the damage model's module box (hull frame: metres, +Z forward); without one, the rear third
      const engine=actor.spec?.armor?.modules?.find(m=>m.module==='engine');
      if(engine?.min&&engine.max){
        rec.eng0.value.set(engine.min[0]!,engine.min[1]!,engine.min[2]!,0);
        rec.eng1.value.set(engine.max[0]!,engine.max[1]!,engine.max[2]!,0);
      } else {const half=rec.lengthM/2;rec.eng0.value.set(-1,.5,-half,0);rec.eng1.value.set(1,1.5,-half/3,0);}
      records.set(root,rec);
    }
    return rec;
  }
  function variant(source:Material,rec:HeatRecord,part:number,mesh:Object3D):Material {
    if(!(source instanceof MeshStandardMaterial)||!source.colorWrite)return source;
    let set=rec.materials.get(source);
    if(!set){set=[];rec.materials.set(source,set);}
    let m=set[part];
    if(!m){
      const own=heatStandIn(source,part);
      installHeatProgram(own,rec,part,pieceFramesOf(mesh)); // each stand-in takes the heat program
      set[part]=m=own;
      source.addEventListener('dispose',()=>own.dispose());
    }
    return m;
  }
  function meshList(root:Object3D):Mesh[] {
    // (draw-batching-287) listed again when the vehicle gains meshes: a far LOD built after the first listing drew cold
    const revision=vehicleMeshRevision(root);
    let list=revisions.get(root)===revision?meshes.get(root):undefined;
    if(!list){
      revisions.set(root,revision);
      list=[];root.traverse(o=>{if(o instanceof Mesh)list!.push(o);});meshes.set(root,list);
      const kinds=new Uint8Array(list.length);
      for(let i=0;i<list.length;i++)kinds[i]=heatPartOf(list[i]!,root);
      parts.set(root,kinds);
    }
    return list;
  }
  /** every battle frame, lens or not: the drive heat by the hull's speed on the simulation clock (a new battle's clock,
   *  earlier than the last, or the first sight starts it cold) */
  function drive(rec:HeatRecord,actor:ThermalActor,destroyed:boolean,timeS:number):void {
    const dt=timeS-rec.clockS;
    rec.drive=dt>=0?driveHeatStep(rec.drive,destroyed?0:actor.state?.speed??0,dt):0;
    rec.clockS=timeS;
  }
  /** this frame's heat for a hull: its frame, gun heat and scale (side x wreck heat) beside its drive heat */
  function apply(root:Object3D,actor:ThermalActor,enemy:boolean,heat=1,timeS?:number,wreck=false):void {
    const rec=record(root,actor);
    rec.inv.value.copy(root.matrixWorld).invert();
    rec.eng1.value.w=wreck?1:0;
    const falloff=lightTune('THERMAL_ENGINE_R',HEAT_ENGINE_R);rec.eng0.value.w=falloff*falloff;
    const shot=typeof timeS==='number'&&actor.id?shots.get(actor.id):undefined;
    // the QA hook's THERMAL_HULL_MAP 0 lays no map (no span on the screen: the old flat white-hot) for a same-build A/B
    rec.k.value.set(rec.drive,shot?gunHeatAt(shot.heat,shot.atS,timeS!):0,(enemy?1:HEAT_FRIENDLY)*heat,
      lightTune('THERMAL_HULL_MAP',1)>0?rec.lengthM:0);
    const list=meshList(root),kinds=parts.get(root)!;
    for(let i=0;i<list.length;i++) {
      const mesh=list[i]!;
      if(Array.isArray(mesh.material))continue;
      const material=variant(mesh.material,rec,kinds[i]!,mesh);
      if(material===mesh.material)continue;
      changed.push(mesh);originals.push(mesh.material);mesh.material=material;
    }
  }
  function end():void {
    for(let i=0;i<changed.length;i++)changed[i]!.material=originals[i]!;
    changed.length=originals.length=0;
  }
  return {
    /** Compile and first-bind heat variants during loading/countdown. Every
     * checkpoint restores visible materials, even on cancellation or failure.
     * The supplied renderer must target a private offscreen buffer. */
    *warmSteps(actors:Iterable<ThermalActor>,team:string|undefined,
      prepare:(root:Object3D)=>Generator<object|void,object|void,void>):Generator<void> {
      for(const actor of actors) {
        const root=actor.visual?.root;
        if(!root || actor.combat?.destroyed || warmed.has(root))continue;
        const list=meshList(root);
        const culling=list.map(mesh=>mesh.frustumCulled);
        const steps=prepare(root);
        try {
          for(;;) {
            const visible=root.visible;
            let done=false;
            try {
              root.visible=true;
              for(const mesh of list)mesh.frustumCulled=false;
              apply(root,actor,actor.team!==team);
              done=!!steps.next().done;
            } finally {
              end();root.visible=visible;
              for(let i=0;i<list.length;i++)list[i]!.frustumCulled=culling[i]!;
            }
            if(done)break;
            yield;
          }
          warmed.add(root);
        } finally {steps.return(undefined);}
        yield;
      }
    },
    invalidateWarm(){warmed=new WeakSet<Object3D>();},
    /** (pipelines-292) The material `mesh` of `root` draws with in the heat lens, to link before its first draw; its own
     * while the vehicle has no record (`begin` makes it on the battle's clock) */
    standIn(root:Object3D,mesh:Mesh):Material {
      const rec=records.get(root),own=mesh.material as Material;
      return rec?variant(own,rec,heatPartOf(mesh,root),mesh):own;
    },
    /** (fx-ir-hull-heat-229) a shot (`shell:fired`): the shooter's gun heats by its calibre at the shot's simulation time */
    noteShot(shooterId:string|null|undefined,timeS:number,caliberMm:number){
      if(!shooterId||!Number.isFinite(timeS))return;
      let shot=shots.get(shooterId);
      if(!shot){shot={heat:0,atS:timeS};shots.set(shooterId,shot);}
      // a shot on an earlier clock than the last (a new battle) starts the gun cold
      const before=timeS>=shot.atS?gunHeatAt(shot.heat,shot.atS,timeS):0;
      shot.heat=Math.min(1,before+gunShotHeat(caliberMm));shot.atS=timeS;
    },
    /** `timeS`: the battle's simulation clock (wrecks cool by it; without it a wreck is cold, as before) */
    begin(actors:Iterable<ThermalActor>,active:boolean,team?:string,timeS?:number){
      const clocked=typeof timeS==='number'&&Number.isFinite(timeS);
      // nothing to light and no battle clock to note kills by (the garage, a menu): no walk at all, as before
      if(!actors||(!active&&!clocked))return;
      for(const actor of actors){
        const root=actor.visual?.root;
        if(!root)continue;
        const destroyed=!!actor.combat?.destroyed;
        // every frame, lens or not: the time a hull is first seen destroyed (its wreck cools from there); (240) and its
        // meshes listed again, at the kill and at a revival: the kill adds meshes the live hull never had (the turret
        // ring's plate and well, turretRingWell.ts), which drew in their own cold material, a black disc where the
        // turret sat on a hull the lens saw hot
        if(destroyed&&clocked&&!destroyedAt.has(root)){destroyedAt.set(root,timeS);meshes.delete(root);parts.delete(root);}
        else if(!destroyed&&destroyedAt.has(root)){destroyedAt.delete(root);meshes.delete(root);parts.delete(root);}
        if(clocked)drive(record(root,actor),actor,destroyed,timeS);
        if(!active||!root.visible||!root.parent||actor.networkVisible===false)continue;
        if(!destroyed){apply(root,actor,actor.team!==team,1,clocked?timeS:undefined);continue;}
        if(!clocked)continue;
        const heat=wreckHeatLevel(timeS-(destroyedAt.get(root)??timeS));
        if(heat>0)apply(root,actor,actor.team!==team,heat,timeS,true);
      }
    },
    end,
  };
}
