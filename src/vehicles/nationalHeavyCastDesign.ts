// The heavy cast kit's datums (profiles/nationalHeavyCast.ts; polish-trio-281): the Polish Irbis, Szabla and Baszta keep
// the Bars-M, Bulat-M and Bastion-M rows as they stood until national-realism-280 (ea6f4bdba8 nationalRussiaDesign.ts),
// indexed by model (0 T-80U, 1 T-72B3M, 2 T-72B3). Data only: specs and release measurements never load a geometry pack.
export const NATIONAL_HEAVY_CAST_DESIGNS = [
 {heightM:3.25,roofY:.72,rws:[.54,.72,-.61],cupola:[-.56,.72,-.68],hullLength:6.84,width:4.47,turretRear:-1.47,
 description:'Irbis: a Polish heavy T-80U modernization concept: the turbine hull under a compact cast turret wrapped in a connected cheek, flank and rear housing faced with two courses of ERAWA-2 cassettes, round protection sensors, a broad rear cage and deep chamfered skirts returned round both track ends.'},
 {heightM:3.41,roofY:.78,rws:[.60,.78,-.63],cupola:[-.58,.78,-.66],hullLength:7.31,width:4.61,turretRear:-1.94,
 description:'Szabla: a Polish T-72B3M heavy modernization concept: a cast-core turret inside a continuous cheek-and-command-bustle armour enclosure, layered ERAWA-2 cassettes, thick wraparound side armour over soft lower packs, guarded panoramic sights and a 30 mm remote station.'},
 {heightM:3.08,roofY:.68,rws:[.49,.68,-.57],cupola:[-.51,.68,-.66],hullLength:6.92035,width:4.45,turretRear:-1.40,
 description:'Baszta: a Polish T-72B3 compact modernization concept: a rounded turret in a connected cheek-and-pannier armour frame with broad cheek banks, fine side cassettes, thick returned skirt modules, a short open basket, rectangular sight guards and a drum-fed 12.7 mm WKM-B station.'},
] as const;
