# Olifant Optimum 2 (`olifant_optimum_2`) — packet

A first-party South African game concept on the Olifant Mk 1B Optimum, built by `centurionFamilySteps(P,
'olifant_optimum_2')` (profiles/centurionFamily.ts, mark `sa: 'optimum2'`); the hull, torsion-bar running gear, armoured
skirts and the turret's body are the Optimum's (registration, sections and stations in
[olifant_mk1b_optimum.md](olifant_mk1b_optimum.md)). Release 285, tier X, South Africa, after the Optimum on the Olifant
line. Owner-authored design record: `docs/references/concepts/olifant-optimum-2-20261215.json` (no source print; the
release gate reads it through `tools/first-party-concept-policy.mjs`).

Kevin, 2026-12-15: "keep the one that we have and then make a tier X version of the optimum wiht a proper wedge that
meets at a > instead of a flat with a ton more modern equipment and cages and armors around it". The name is his pick
("Olifant Optimum 2").

## The what-if

LIW built one Optimum in the late 1990s and the SANDF took the Olifant Mk 2 instead. The Optimum 2 is what the prototype
might have grown into had South Africa carried it into the 2020s: the 120 mm smoothbore the Mk 2 was built to take, a
heavier powerpack, the Leopard 2A5's swept wedges in place of the prototype's flat-fronted ones, and the protection and
sensors a modern tank carries. Nothing of it was built; every figure is the game's, at the tier X footing.

## What makes it its own tank

- The wedges: the Optimum's in plan (full width, the corners cut back to 1.00 m over the last 0.40 m), each a metre
  long from the front plate (z 1.30 in the ring frame) to the nose (z 2.30), the top falling 0.37 m and the underside
  rising 0.35 m until they meet in a horizontal edge level with the bore (Kevin: "IT SHOULD BE LIKE THE OPTIMUMS FRONT
  WEDGE JUST MEETING AT A LINE INSTEAD OF A RECTANGLE"). From the side each wedge is a '>', its nose a line where the
  Optimum's ends in a 0.28 m flat face. The mantlet's own wedge runs on to the same nose and closes to 0.19 m round the
  bore, just over the gun's bellows.
- The 120 mm smoothbore: 5.25 m from the trunnion, a thermal sleeve the full length, the fume extractor 40 % out, three
  sleeve bands and the muzzle reference unit.
- Armour: bolted composite modules 0.12 m deep over the turret's sides between the wedges' roots and the side bins; a
  second course of tiles over the upper glacis outboard of the Mk 1B's appliqué (four a side: three inboard and one
  outboard at the top; the track climbs over the bow below it); bolted modules over the skirts' front three modules.
- Cages: slat armour (posts, rails and flat bars 0.085 m apart on brackets) down both sides of the bustle outboard of
  the bins and across its back behind the basket, over the skirts' rear four modules, and across the rear plate.
- Roof: the commander's panoramic sight on a taller post, the gunner's doghouse over the wedge, a remote 12.7 mm station
  ahead of the loader's hatch, an active protection system (two launchers on turntables, four radar panels at the
  turret's corners), four laser-warning heads, a sensor mast with a 360-degree camera ring and the wind sensor, a
  jammer's whip cluster, the radios' three whips and two banks of six dischargers.
- Hull: the driver's thermal camera on the glacis, a rear camera over the rear plate's cage.
- Coat: MRG Stone under hard-edged Buffalo Green and black-brown blotches (`paint_olifant_optimum_2`), number 40.

## Game figures

64 t, 1,200 hp, 62 km/h; the 120 mm with the Strv 122's DM53 family (855 mm APFSDS); cheeks 720/1000 mm (KE/CE),
mantlet 480/700, glacis 480/760. The add-on armour is its own spaced layer, laid from the same boxes the builder draws
(`src/vehicles/profiles/olifantOptimum2Armor.ts`), over walls that keep the Optimum's: turret sides 200/320 and
300/560 through a module, hull sides 90/160 and 110/420 through a skirt module, the glacis 520/880 through a tile. The
slat cages are equipment and stop nothing (the fleet's open-lattice convention).

## Turret ring half as tall (292)

Kevin, verbatim (2026-12-30): "make south african optimum 2, gt-9 optimum, olifant mk 1b need turret rings half as tall".
The collar under the turret stood 0.20 m over the hull's roof and now stands 0.10 m. The whole turret comes down with it: the
drawing, the plates, the modules, the crew and the gun all read the drop from `src/vehicles/olifantTurretSeat.ts`. The rear
deck's louvres sit lower so the turret still clears them all round, and the gun's stops by turret angle were measured again
on the lower seat. Protection values, the gun and mobility are unchanged.

The lower mantlet first met the hull's roof 5.5 degrees down, so on this seat its underside rises toward the front and the
driver's hatch sits 3 cm deeper. The gun's bellows are 18 mm slimmer and the driver's camera sits 45 mm lower. Depression, in degrees: ahead 10 falling to 9.1 at 18 degrees off the bow; over the front corners
5.7 (it was 8.2); astern 3.8 (it was 5.7). What is lost there is the barrel itself, lower over the hull.
