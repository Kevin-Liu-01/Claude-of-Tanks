// national-realism-280 (owner 2026-11-30: "redesign the bars m, bulat m, bastion m, and zoria to look more realistic"):
// the Russian concepts stand on their base vehicles' own turrets and complete hulls (nationalDonorTurrets.ts), so these
// rows carry only their combat dimensions, measured on the build: width over the fitted kit, hull length to its stern
// fittings, the turret roof (turret frame), and the description. Heights are the donor rows' (heightM).
export const NATIONAL_RUSSIA_DESIGNS = [
 {heightM:3.279,roofY:.621,hullLength:6.958,width:3.786,turretRear:-2.10,
 description:'Bars-M: a T-80U with the T-80BVM’s field kit: sloped Relikt boxes in its cheeks and down both turret flanks, a bar cage round the bustle, the Sosna-U sight, roof smoke clusters and a mast sensor, Relikt boxes on the armoured skirts, slat screens over their rear run and a slat cage past the stern, under a leafy net.'},
 {heightM:3.428,roofY:.82,hullLength:6.684,width:4.034,turretRear:-1.95,
 description:'Bulat-M: a T-72B3M (2016) as built, its Relikt cheeks, flank boxes, bustle slats and boxed skirts, under the 2022 field cope cage (a welded grille sloping to the brow on posts) with a 30 mm remote cannon on the commander’s cupola.'},
 {heightM:3.375,roofY:.82,hullLength:6.356,width:3.765,turretRear:-1.40,
 description:'Bastion-M: a T-72B3 as built, its Kontakt-5 cheeks and glacis and Sosna-U sight, under a field roof of tarpaulin on posts, with a drum-fed 12.7 mm station on the commander’s raised cupola and two fuel drums across the rear slope.'},
] as const;
