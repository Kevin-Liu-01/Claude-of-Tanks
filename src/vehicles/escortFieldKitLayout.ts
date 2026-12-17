// Shared authoring coordinates for visible cassettes and finite combat plates.
// Open cage bars deliberately do not acquire an invisible armor sheet.
import {PL01_GLACIS_FOLD,PL01_GLACIS_NOSE} from './pl01HullLine.ts';
export type EscortFieldKit = {inner:number;outer:number;rear:number;front:number;top:number;hem:number;panels:number;
  glacis?:readonly [rearZ:number,rearY:number,frontZ:number,frontY:number];cageNoseSetback?:number;
  /** false: no folded rear screen (a hull whose stern is a ramp); absent keeps it. */
  rearScreen?:false};
/** The Upiór's track run, ground run (y 0.05) to top run: Kevin 12-17 ("upior tracks need to be 1/4 less", "for upior i
 *  meant height") took it a quarter under the 1.20 m of 12-14, to 0.90 m; then "make it 5% taller" and "5% more" (12-17): 0.992 m. Its numbers here, in profiles/upiorHull.ts and
 *  profiles/upiorUpgrade.ts and in the spec are drawn on that 1.20 m run; everything the run carries (hull, sprocket,
 *  idler, return rollers, top run, turret ring, field kit, armour envelope) rides UPIOR_RIDE_DY off them, and the road
 *  wheels stay on the ground. A leaf value, so the spec and the builders read one number. */
export const UPIOR_TRACK_RUN_M = 0.992;
export const UPIOR_RIDE_DY = UPIOR_TRACK_RUN_M - 1.20;
/** A height drawn on the 1.20 m run, where it rides (to the millimetre, so spec rows read clean). */
export function upiorRide(y:number):number {return Math.round((y+UPIOR_RIDE_DY)*1000)/1000;}
export const ESCORT_FIELD_KITS = {
  pl01_105:{inner:1.87,outer:2.08,rear:-3.28,front:3.18,top:1.96,hem:1.11,panels:7,
    // the hull's own upper glacis (fold to nose), so the kit's top cut can never drift from the deck the skirts follow
    glacis:[...PL01_GLACIS_FOLD,...PL01_GLACIS_NOSE],cageNoseSetback:.65},
  // 284 (upior-hull-284): fitted to the redesigned sides (sponson face 1.30, upiorHull.ts); the ramp stern takes no rear
  // screen. Top and hem ride the track run with the sponsons (UPIOR_RIDE_DY, Kevin 12-17)
  upior:{inner:1.31,outer:1.53,rear:-2.98,front:2.45,top:upiorRide(1.54),hem:upiorRide(1.04),panels:7,rearScreen:false},
} satisfies Record<string,EscortFieldKit>;
export function escortKitTop(c:EscortFieldKit,z:number):number {
  if(!c.glacis)return c.top;
  const [z0,y0,z1,y1]=c.glacis;
  return Math.min(c.top,y0+(z-z0)*(y1-y0)/(z1-z0));
}
export function escortKitStations(c:EscortFieldKit,rear:number,front:number):number[] {
  if(!c.glacis)return [rear,front];
  const [z0,y0,z1,y1]=c.glacis,knee=z0+(c.top-y0)*(z1-z0)/(y1-y0);
  return knee>rear&&knee<front?[rear,knee,front]:[rear,front];
}
export function escortKitRing(c:EscortFieldKit,side:number,z=c.rear):[number,number][] {
  const top=escortKitTop(c,z);
  const ring:[number,number][]=[[c.inner,c.hem],[c.outer-.035,c.hem],[c.outer,c.hem+.085],
    [c.outer,top-.08],[c.outer-.055,top],[c.inner,top]];
  return side<0?ring.map(([x,y])=>[-x,y] as [number,number]).reverse():ring;
}
export function escortKitSections(c:EscortFieldKit,side:number,panel:number){
  const step=(c.front-c.rear)/c.panels,z=c.rear+(panel+.5)*step;
  return escortKitStations(c,z-step*.485,z+step*.485).map(z=>({z,ring:escortKitRing(c,side,z)}));
}
