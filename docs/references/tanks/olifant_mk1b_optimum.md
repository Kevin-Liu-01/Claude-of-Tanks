# Olifant Mk 1B Optimum (`olifant_mk1b_optimum`) — reference packet

## Current status (release 285, 2026-12-14): a new South African Olifant

Kevin, 2026-12-14: "add the olifant mk 1b optimum ... the optimum has leopard 2a5 like front". LIW's late-1990s upgrade
prototype of the Olifant Mk 1B: one built, shown at the end of the decade and kept at the SA Armour Museum. Tier III in
the South Africa tree, the Mk 1B's other upgrade path beside the Mk 2. Built as the Centurion family's
`olifant_mk1b_optimum` mark (`profiles/centurionFamily.ts`): the Mk 1B's torsion-bar hull, armoured skirts and glacis
pack, and the Optimum's own turret package (`OLIFANT_OPTIMUM_PACKAGE`): a narrower, longer slab package with a flat front
carrying a spaced wedge either side of the gun, a wedge on the mantlet between them, the GT-8 105 mm, the commander's
panoramic sight, the gunner's sight in a roof doghouse, dischargers on the sides' rear modules and a bustle basket. Spec
`southAfricaSpecs.ts` (a clone of the Mk 2's record with the Mk 1B's turret radio, 950 hp, 60 t, the Mk 2's rounds and
fire control level; no armour figure is published, so the cheeks sit between the Mk 1B's and the TTD's). Fixture
`profiles/southAfrica.selftest.mjs`.

### Sources

| Key | Source |
|---|---|
| Kevin | the README and reference images in `~/cot-launch-state/notes/south-africa-285/` (the table row: "Mk.1B Optimum: prototype, 950 hp V-12, 105 mm GT-8, Leopard 2A5-like wedge turret armour") |
| Model | "Olifant MK1B Optimum (South Africa)" by 42manako, https://sketchfab.com/3d-models/olifant-mk1b-optimum-south-africa-d37e3969d14449dca3a534aaed9d91f5, licensed CC-BY-NC-4.0 (http://creativecommons.org/licenses/by-nc/4.0/). Kevin supplied it on 2026-12-14 as a measured reference ("use this as inspiration and a model to base off of using our tank generation procedures"). |
| TE | https://tanks-encyclopedia.com/coldwar/south_africa/olifant-mk1b-main-battle-tank/ (the Mk 1B the Optimum was built on) |

### How the model was used

The model was read as data with a glTF parser, its node matrices applied and then scaled to the vehicle's 3.43 m over the
skirts (units and axes unknown in the file). It was measured only: the six road-wheel stations 0.91 m apart with the idler
1.08 m ahead of the first, the turret 2.62 m wide and about 5.7 m long with its roof 0.90 m over the hull roof, the wedge's
top falling about 0.26 m over its last 0.4 m to a nose 1.2 m behind the hull's nose, the wedge running the turret's full
width with its outer corners cut in plan, three whips over the bustle. Every part of the build is the Centurion family's
own procedural geometry (`OLIFANT_OPTIMUM_PACKAGE`, `buildOlifantWedges`, `buildOptimumMantlet`, `buildOptimumRoof`,
`buildOptimumBustleBasket`). No mesh, texture or file of the model is in the repository or shipped, and none was converted.

### Gap table

| # | Reference read | Build |
|---|---|---|
| 1 | the Mk 1B's hull, skirts and glacis pack | the `olifant` kit's hull (`buildOlifantSkirts`, `buildOlifantRunningGear`, the glacis pack) |
| 2 | six road wheels evenly spaced on torsion bars | `OLIFANT_TORSION_ZS`, 0.90 m apart, shared with the Mk 1B and the Mk 2 |
| 3 | a long slab turret, its sides bevelled into the roof, the bustle overhanging the engine deck | the package 2.66 m wide from the bustle's cut rear plate (ring z -3.15) to the flat front (1.30), its floor rising over the deck |
| 4 | the Leopard 2A5-like spaced wedge on the front | a wedge either side of the slot, its top falling 0.25 m and its underside rising 0.20 m to the nose 0.78 m ahead of the flat front, full width to 0.40 m short of the nose, the outer corners cut 0.33 m in plan; a matching wedge on the mantlet that rides the gun |
| 5 | the GT-8 105 mm in a thermal sleeve | the `gt8` gun: the L7 chamber's 4.74 m in a sleeve, the fume extractor, two bands and the muzzle reference unit |
| 6 | the commander's panoramic sight, the gunner's roof sight | a stabilised head on its column ahead of the cupola; the gunner's sight in an armoured doghouse at the roof's front right |
| 7 | stowage | side bins along the bustle, a basket across its back with packs, two rolled camouflage nets and four jerrycans, a spare-link course on the left flank, the hull kit of the torsion-bar marks (tow cables in the rear guards, links on the nose plate, a stowage bin on the rear plate, bow flaps) |
| 8 | the SANDF's 1994 three colours | `paint_olifant_mk1b_optimum`: MRG Stone under large soft blotches of Buffalo Green and Military Dark Earth (the blotch painter), told from the Mk 1B's bands and the TTD's sand and greens |

## Turret ring half as tall (292)

Kevin, verbatim (2026-12-30), after the Mk 1B, the Optimum 2 and the GT-9: "lower the other two olifants to match". The
collar under the turret stood 0.20 m over the hull's roof and now stands 0.10 m. The whole turret comes down with it: the
drawing, the plates, the modules, the crew and the gun all read the drop from `src/vehicles/olifantTurretSeat.ts`, so the
turret roof stands at 2.53 m. The rear deck's louvres sit lower so the turret still clears them all round, and
the gun's stops by turret angle were measured again on the lower seat. Protection values, the gun and mobility are
unchanged.

The mantlet's underside rises toward its face, the gun's bellows are 18 mm slimmer and the driver's hatch sits 3 cm
deeper, so the gun still dips over the hull's roof.
Depression, in degrees: ahead 10 falling to 9.5 at 13 degrees off the bow; 6.3 over the front corners (it was 8.4); 4.1
astern (it was 6.0). What is lost there is the barrel itself, lower over the hull.
