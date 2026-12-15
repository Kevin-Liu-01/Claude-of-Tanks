# AS21 Redback CT40 (`redback_uk_40`) — reference packet

## Current status (release 285, 2026-12-14): a UK variant on the Redback's hull

Kevin, 2026-12-14: "make an as21 variants that goes to a uk as well", with the reference sheet
`~/cot-launch-state/notes/redback-uk-285/ref-redback-30mm-vs-40mm-infographic.png` (the Australian AS21 with its 30 mm
beside the "2026 NATO-oriented configuration" of Hanwha Aerospace and Lockheed Martin UK). It is an industry offer, not a
vehicle in service, and has no British designation. Built on the Australian Redback's hull, running gear and hull fittings
(`buildRedbackHullSteps`, `src/vehicles/profiles/redback.ts`; the Redback's build stays byte-identical), with its own
turret (`src/vehicles/profiles/redbackUk40.ts`, `buildRedbackUk40`; datums `REDBACK_UK40`, `src/vehicles/redbackDatums.ts`).
Filed as the Ukrainian CV9040C is (a vehicle of one nation on another's build): its own spec pack
`src/vehicles/redbackUkSpecs.ts`, cloning the registered `redback`; the donor's builder chunk (fleetManifest `australia`,
`profiles/australia.ts` registering `buildRedbackUk40`); its own nation's garage order (fleetOrder `suppliedBritish`, after
the Ares APC). The builder is its own file over the shared hull steps, as the M163 VADS builds over `buildM113HullSteps`.
In the UK tree's "Warrior and Ajax" line at VI off the Ajax (Main 2026-12-14; the same-tier duels decide). Spec: the
Redback's hull armour, mobility and hard-kill fit; the turret envelope fitted to its own datums at the Redback's footing;
the Ajax's CT40 written out as literals; cannon-only (Main 2026-12-14: as Kevin's reference and the Ajax; adding Spike LR2
as the listed 5.5 km option is an open question for Kevin, not fitted).

### Sources

| Key | Source |
|---|---|
| JAN | https://www.janes.com/defence-intelligence-insights/defence-news/land/dvd-2026-lockheed-martin-integrates-wcsp-derived-turret-onto-redback-ifv (18 September 2026: the turret from the cancelled Warrior CSP, CTA International's 40 mm CTAS as specified for WCSP, 70 ready rounds reloaded under armour, -10/+45 degrees, a 25/30 mm Bushmaster option, SkyKeeper, 40 mm kinetic-energy airburst against UAVs) |
| CAL | https://www.calibredefence.co.uk/lockheed-and-hanwha-unveil-new-redback-ifv-with-turret-based-on-wcsp/ (18 September 2026: two-man, 5,000 kg at STANAG 5, 2.4 m wide without mission systems, 1.0 m to the sight hood, 360 degrees, the L94A1 7.62 mm chain gun with 800 rounds, the Safran PASEO panoramic sight in place of WCSP's fixed sight, SkyKeeper in the turret software; options: APS, a loitering munition cluster, uncrewed turret operation, "5.5 km-class" ATGMs; six dismounts; the Army's IFV requirement unclear) |
| DIE | https://defence-industry.eu/hanwha-aerospace-lockheed-martin-uk-configure-redback-ifv-with-40mm-turret-and-counter-drone-capability-for-nato-markets/ (16 September 2026: the configuration aimed at NATO markets; DVD 2026, Millbrook) |
| ARC | https://www.armyrecognition.com/news/army-news/2026/lockheed-martin-uk-and-south-korea-unveil-as21-redback-40-mm-ifv-with-counter-drone-capability (17 September 2026) |
| CTA | https://www.cta-international.com/ammunition (APFSDS-T over 1,500 m/s; GPR-PD-T and GPR-AB-T at 1,000 m/s; the airburst from 60 to 2,500 m) |
| ATN | https://www.army-technology.com/news/uk-disclosure-reveals-ajax-lacks-anti-drone-ammunition/ (5 September 2025: the UK bought APFSDS-T, GPR-PD-T and TP-T for Ajax, no airburst) |
| DES | https://des.mod.uk/british-armys-ajax-programme-fires-ahead (27 March 2025: the CT40's thermal sleeve rides the weapon barrel support and stays still while the barrel recoils inside it; the weapon system is the cannon and sleeve, gun mount, ammunition handling system, CTAS controller and gun aiming system) |
| WIK | https://en.wikipedia.org/wiki/40CT_cannon (a 2,800 mm barrel, 3,428 mm overall, 340 kg; recoil-operated with a rotating breech) |
| NDI | https://ndia.dtic.mil/wp-content/uploads/2011/gunmissile/Wednesday11725_Leslie.pdf (2011: a 70-calibre barrel with a muzzle brake) |
| REF | Kevin's reference sheet (above): the larger, taller turret; a larger next-generation remote weapon station; an enhanced counter-UAS sensor and effector suite; more equipment; the same hull, track, suspension and side armour |

### Known and assumed

Known (JAN, CAL): the turret's lineage, crew, weight, width, height to the sight hood, elevation limits, the CT40 with 70
ready rounds, the L94A1 coaxial gun, the PASEO sight, SkyKeeper, and 40 mm airburst as the counter-drone kill. The hull is
the AS21's.

Assumed (each drawn from REF, which the press does not confirm). Every assumed or optional fitting below is drawn as a
non-armour accessory (`addEquipment`): it adds no armour plate and no module, so it changes no hit resolution beyond the
fleet's accessory rule:
- the remote weapon station (12.7 mm, sight head, tracker dome, ammunition box) on the roof's centre. No report names one,
  and CAL lists none.
- the counter-UAS suite: four radar panels on the turret's quarters, the jammer array on its mast at the right rear. CAL
  says no radar is fitted (a Saab Giraffe 1X fed SkyKeeper in an Army experiment only).
- the hard-kill launchers at the rear corners and the loitering-munition pack on the left wall: options in CAL's table. The
  spec keeps the Redback's `protectionSuite.hardKillAps` (the hull's fit carried over).
- the British green and black disruptive and the roundel.
- the gun's balance figures: the Ajax's CT40 (0.44 s, 115 damage, 210 mm at 100 m). The third channel is GPR-AB-T
  airburst, which the UK has not bought.
- the gunner's sight head: not published.

Left out: the "5.5 km-class" missile (an option, not fitted, and absent from REF), the six-dismount figure (the hull's crew
model is unchanged).

### Gap table (against the Australian Redback, `redback`)

| # | Reference | Redback (30 mm) | Build |
|---|---|---|---|
| 1 | the same hull, track, suspension and side armour (REF) | the AS21 hull | `buildRedbackHullSteps`, shared: the Redback's build digest unchanged (high `c835b6689a319cf8`, low `28183038fe300e0e`) |
| 2 | a larger, taller turret, 2.4 m wide, 1.0 m to the sight hood (CAL, REF) | the T2000, 2.14 m over the walls, roof 0.70 m and the left block 0.90 m | a boxy WCSP-style turret: 2.4 m over the walls, roof 0.86 m, the PASEO hood at 1.0 m; cheeks raked to a blunt nose either side of the mantlet; add-on armour boxes on the walls; a bustle |
| 3 | the CT40 (JAN) | the Mk44S in its vented housing | the CT40 on the centre line (DES, WIK, NDI; Kevin 2026-12-14: "a proper much more detailed gun assembly"): the deep mantlet block under a bolted face plate with an armoured gun-port ring and two lifting eyes; the static barrel support collar, its bolt ring and barrel-lock lugs; the rubber boot; a three-segment thermal sleeve under four clamp bands (bolt block and hinge each), its seam and end cap; the bare tube to an open-sided muzzle brake with its baffle; the L94A1 in an armoured sleeve on the gun's left with its slotted jacket. Muzzle at hull z 3.77. The rotating-chamber breech is inside the turret and not drawn |
| 4 | the PASEO panoramic sight (CAL) | the commander's sight on the right half | the PASEO dome on the right, forward of the commander's hatch; the gunner's armoured sight head on the left |
| 5 | a larger next-generation RWS (REF) | the EOS R400 on the left block | a larger station on the roof's centre: base, cradle and 12.7 mm, sight head and tracker dome, ammunition box |
| 6 | an enhanced counter-UAS sensor and effector suite (REF) | none of its own | four radar panels on the quarters, the jammer array on its mast, the loitering-munition pack |
| 7 | more equipment (REF) | Iron Fist, smoke, Spike box | hard-kill launchers at the rear corners, four-tube smoke banks on both cheeks, the bustle basket with its load, jerrycans, the rolled cam net, a tarp and bins on the right wall, Bowman whips |
