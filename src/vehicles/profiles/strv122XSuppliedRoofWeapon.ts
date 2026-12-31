// Supplied-file roof unit, including its unusual paired tubes. This is an
// owner-selected shape study, not a claim about the real Strv122 armament.
import { KIT } from './kit.ts';
import { libraryStationGun } from './libraryRoofMg.ts';
import { armouredCase, bolts, ringPoints, serviceHatch, sideBracket, sideChute, trunnionArms } from './remoteGunStation.ts';
import { sourceMachineGun } from './sourceMachineGun.ts';
import { bevelled, cutPlate, turned, turnedY, type XY, type XYZ } from './stationHardware.ts';
import { bucketSink, stationSink } from './stationSlots.ts';
import { STRV122_SUPPLIED_DATUMS as D } from './strv122XSuppliedFrame.ts';
import type { TankBuilderPort } from '../tankFactoryCore.ts';

export function addStrv122XSuppliedRoofWeapon(P:TankBuilderPort):void {
  const weapon=sourceMachineGun(P,D.turretPivot,{name:'strv122RemoteRoofGun',caliberMm:7.62,
    yaw:[-.633,2.590,-.354],pivot:[-.633,2.80,-.370],muzzle:[-.473,2.865,.587366]},{merged:true});
  // roof-guns-292 (Kevin, 2026-12-30: "do the rest"): the study's paired tubes are two of the fleet's 7.62 mm guns on the
  // supplied file's two bores and tips, on a cut cradle between trunnion arms, with cased ammunition on the outlines of the
  // file's side boxes. Drawn round the pair's middle at the trunnion.
  const q=Boolean(P.q),X=-.6165,Y=2.80,Z=-.370;
  const yaw=bucketSink((bucket,g,x,y,z)=>weapon.add(bucket,g,x,y,z),X,Y,Z,q,true),add=stationSink(weapon,X,Y,Z,q);
  weapon.stage('yaw');
  yaw('paint',turnedY([[0,-.248],[.150,-.248],[.150,-.232],[.142,-.226],[.128,-.224],[.106,-.186],[0,-.186]],q?26:16),-.0165,0,.016);
  bolts(yaw,'steel',ringPoints(q?9:6,.138,.2).map(([a,b]):XYZ=>[-.0165+a,-.228,.016+b]),'y+',.008,.007);
  yaw('paint',bevelled(.437,.044,.511,.012,.010),-.0125,-.166,.016);
  yaw('paint',bevelled(.300,.016,.380,.004,.004),-.0125,-.140,.016);
  bolts(yaw,'steel',([[-.13,-.15],[.11,-.15],[-.13,.18],[.11,.18]]as const).map(([a,b]):XYZ=>[a,-.133,b]),'y+',.008,.007);
  trunnionArms(yaw,q,{arm:.216,t:.022,foot:-.150,low:[-.110,.080],boss:.036,cradle:.186,drive:-1});
  weapon.stage('pitch');
  for(const [x,muzzleZ,feed]of [[-.760,.533,'right'],[-.473,.587366,'left']]as const)
    libraryStationGun(weapon,{cls:'mag',x,boreY:2.8655,pivotZ:Z,muzzleZ,feed});
  // the cradle: a cross tube on the trunnions, a rail each side of each gun, the ribbed trays and the link between the guns
  add('steel',KIT.cylX(.020,.372,q?16:10));
  const rail:XY[]=[[-.225,-.012],[.215,-.012],[.215,.022],[.120,.034],[.050,.034],[.036,.016],[-.225,.016]];
  for(const u of [-.1435,.1435]){
    for(const s of [-1,1])add('paint',cutPlate(rail,.010,.002),u+s*.052,0,0);
    add('paint',bevelled(.108,.012,.420,.003,.003),u,-.010,-.005);
    for(const z of [-.150,-.020,.110])add('paint',KIT.box(.090,.012,.018),u,-.019,z);
    // the receiver's two saddles: it lies on them, 47 mm over the tray (it hung on the front clamp alone)
    for(const z of [-.160,-.050])add('paint',bevelled(.056,.054,.044,.004,.004),u,.021,z);
    // the barrel's front clamp on the tray's nose
    add('steel',turned([[.017,-.012],[.030,-.012],[.030,.012],[.017,.012],[.017,-.012]],q?14:9),u,.0655,.196);
    add('steel',bevelled(.018,.044,.020,.003,.003),u,.020,.196);
  }
  add('paint',bevelled(.196,.016,.110,.004,.004),0,.006,-.115);
  add('paint',bevelled(.196,.016,.070,.004,.004),0,.006,.150);
  bolts(add,'steel',[-.060,0,.060].flatMap((a)=>[-.115,.150].map((z):XYZ=>[a,.013,z])),'y+',.006,.006);
  // the two ammunition cases on their brackets, their hatches and chutes
  sideBracket(add,.196,.226,.010,[-.050,.080],.10);
  armouredCase(add,'paint',{x:.3405,y:.076,z:.021,w:.224,h:.162,d:.327},['z+','y+'],.012);
  serviceHatch(add,q,1,.4525,.068,.021,.086,.180);
  sideChute(add,q,1,.300,.158,.150,0,.030,.070,[.176,.100]);
  sideBracket(add,-.196,-.224,.010,[-.100,.080],.10);
  armouredCase(add,'paint',{x:-.2935,y:.078,z:.013,w:.130,h:.124,d:.480},['z+'],.010);
  serviceHatch(add,q,-1,.3585,.070,-.020,.070,.200);
  sideChute(add,q,-1,.270,.138,.142,0,.030,.070,[.176,.100]);
  // the aiming head over the link: its cased body, twin eyes and lid
  add('paint',cutPlate([[-.060,.010],[.060,.010],[.040,.128],[-.040,.128]],.020,.003),0,0,.040);
  add('paint',bevelled(.092,.074,.150,.008,.006),0,.160,.050);
  add('paint',bevelled(.106,.010,.172,.003,.003),0,.200,.058);
  for(const [x,r]of [[-.022,.017],[.024,.012]]as const){
    add('steel',turned([[0,.004],[r,.004],[r,.016],[r+.006,.016],[r+.007,0]],q?14:9),x,.160,.124);
  }
  weapon.finish();
}
