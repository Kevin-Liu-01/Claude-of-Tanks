// Owner-authorized Ukrainian concepts. These are authored design datums, not
// claimed measurements of historical vehicles. Native hull cores, fenders and
// running gear remain donor-owned; the packages are bolted onto that ancestry.
export const NATIONAL_UKRAINE_DESIGNS = [
  {
    // national-realism-280 (owner 2026-11-30: "... and zoria to look more realistic"): the fleet T-80U's own turret and
    // complete hull (nationalDonorTurrets.ts) with the Ukrainian kit (zoriaDonorKit.ts).
    heightM:3.229,roofY: .621, rws: [-.6265, .70, -.367], cupola: [-.6265, .70, -.367],
    hullLength:6.72, width:3.60, turretRear: -1.68,
    description: 'Ukrainian T-80U modernization: the T-80U\u2019s own cast turret and turbine hull with Nizh ERA as Ukraine fits it to the T-64BM, flat-topped boxes round the cheeks and flanks and chevron rows across the glacis, a row of bricks along each skirt\u2019s top, the T-80U\u2019s searchlight by the gun, a Bureviy 12.7 mm cradle on the commander\u2019s cupola and an overhead screen on posts under camouflage netting that carries a reconnaissance drone\u2019s dock.',
  },
  {
    // Owner 2026-10-15 (VEH-21): the T-72B3M (2016) turret itself (nationalDonorTurrets.ts); the station stands on its
    // commander's cupola (turret frame), the bustle screen reaches 2.1 m aft of the ring.
    heightM:3.33,roofY: .82, rws: [-.627, .808, -.359], cupola: [-.627, .808, -.359],
    hullLength:7.31, width:4.391, turretRear: -2.10,
    description: 'Ukrainian T-72B3M command modernization: the retained low native hull keeps its layered skirt assemblies, glacis cassettes and fitted shoulder panels, and carries the T-72B3M (2016) turret itself with its Relikt cheek fan and roof cassettes. The Ukrainian package clamps Nizh module housings with two courses of cassettes on the forward bustle boxes of both flanks, wraps the rear boxes in a slat screen, and adds anti-drone roof cage wings, a 30 mm remote cannon on the commander\u2019s cupola, paired guarded lamps, a sensor head, a roof radome, a command panorama, radio cases, aerials and a leafy field net.',
  },
  {
    // Owner 2026-10-15 (VEH-21): the T-72B3 turret itself (nationalDonorTurrets.ts); the station stands on its
    // cupola's raised hatch ring (turret frame), the bustle screen reaches 1.84 m aft of the ring.
    heightM:3.05,roofY: .82, rws: [-.614, .993, -.499], cupola: [-.614, .993, -.499],
    hullLength:6.8784, width:4.53417, turretRear: -1.84,
    description: 'Ukrainian T-72B3 field modernization: the original low glacis and folded fenders remain exposed above thick removable skirt modules on a permanent wraparound carrier, and the turret is the T-72B3\u2019s own with its Kontakt-5 cheeks and roof cassettes. Kontakt-style brick banks are clamped on both side stowage cases and on a housing built out from the bare commander-side flank, a slat screen wraps the rear cases, and anti-drone cage wings, a 30 mm remote cannon on the raised cupola ring, slit lamps, a sensor head, a spine sensor, a shovel and pry bar, utility cans, a tarpaulin roll and leafy camouflage complete the field fit.',
  },
] as const;
