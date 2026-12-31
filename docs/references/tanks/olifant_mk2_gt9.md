# Olifant Mk 2 GT-9 (`olifant_mk2_gt9`): reference packet

## Status (south-africa-gt9-285, 2026-12-15)

Kevin asked for "3 more modern level tanks for south africa" (2026-12-14). He picked "TTD 120 + TTD 140 + Mk 2 GT-9
(Recommended)". The two TTD marks are on `south-africa-modern-285`; this one is built on the Olifant lane's tip, so it
carries that lane's Mk 2. The fleet stays tracked only.

The GT-9 is **a documented gun option for the Olifant Mk 2. No fitted tank is known.** LIW (later Denel Land Systems)
built a 120 mm smoothbore, the GT-9, for tanks of the 40-80 t class, with a bore evacuator and a thermal sleeve. Three
prototypes existed by 1999 and none went into production. The Mk 2's turret was laid out to take either a 105 mm gun or
a 120 mm smoothbore, and the SANDF's 26 Mk 2s were fielded with the 105 mm GT-3B.

The model is the Olifant Mk 2's own build (`profiles/centurionFamily.ts` mark `'olifant_mk2_gt9'`). It changes three
things:

- the GT-9 on the Mk 2's trunnion, drawn with the large-bore builder (`profiles/loggimLargeBore.ts`), under the Mk 2's
  mantlet
- its own small turret kit: two packing tubes for 120 mm rounds and a boresight case
- its own coat

The Mk 2 itself (`olifant_mk2`) is unchanged. Its build, armour and anatomy are proved byte-identical in the lane's
receipts.

## Sources

| Key | Source | What it gives |
|---|---|---|
| AG | Army Guide, GT9 (http://www.army-guide.com/eng/product3618.html) | LIW's 120 mm smoothbore for 40-80 t MBTs; **L/52**, bore evacuator, thermal shield; three prototypes by 1999, no known production application |
| MF | Military Factory, Olifant (https://www.militaryfactory.com/armor/detail.php?armor_id=267) | the Mk 2 turret designed to take a 105 mm rifled gun or a 120 mm smoothbore; the 120 mm option since dropped |
| GS | GlobalSecurity, Olifant (https://www.globalsecurity.org/military/world/rsa/olifant-2.htm) | the Mk 2's turret armed with LIW's GT8 105 mm or an LIW 120 mm smoothbore |
| W-DLS | Wikipedia, Denel Land Systems | lists the GT9 as a 120 mm gun for light turrets (it conflicts with AG; AG is followed) |
| forum | saairforce.co.za "Olifant 120mm gun"; secretprojects.co.uk South African prototypes | an unconfirmed account of a 120 mm trial on an Olifant Mk 2 and on the Rooikat 105's turret; not relied on |
| Mk 2 | `olifant_mk2.md` and Kevin's `ref-olifant-mk2-*` photographs | the hull, the Loggim turret, the record and the SANDF three-colour |

## What is sourced and what is assumed

| Item | Value | Basis |
|---|---|---|
| Hull, turret, running gear, kit | the Mk 2's, unchanged | the Olifant lane's Mk 2 (`olifant_mk2.md`) |
| Engine, armour, fire control | the Mk 2's record | `olifantMk2Specs.ts` |
| Main gun | 120 mm GT-9 smoothbore, L/52 (6.24 m) | AG |
| Bore evacuator, thermal sleeve | drawn | AG |
| Muzzle | 5.40 m ahead of the trunnion (0.66 m past the GT-3B's) | **assumed**: L/52 less the breech behind the trunnion |
| Muzzle reference unit, clamp bands | drawn | **assumed**, after contemporary 120 mm guns |
| Weight | 61 t | **assumed**: the Mk 2's 60 t plus the heavier gun and rounds |
| Rounds | APFSDS 700/640/580 mm, 500 dmg; HEAT-MP; HE | **assumed** at the fleet's 120 mm footing for tier IV (no GT-9 round is published) |
| Reload, aim | 7.2 s manual; aim 1.85 s | **assumed**: the Mk 2's loader with heavier rounds; the longer tube settles a little slower |
| Round packing tubes, boresight case | drawn on the turret | **assumed**: a trials tank's kit; no fitted example was photographed |
| Paint | SANDF woodland on a pale stone base, number 29 | **assumed**: the Mk 2's three colours, told apart from it |

## Placement

The tree (`src/techTree/nations/south_africa.ts`) puts it at IV on the Olifant line after the Mk 2 (lane 2). When the
285 integration merges `south-africa-modern-285`, the TTD 120's parent moves from the Mk 2 to the GT-9, so the run is
Mk 2 → GT-9 → TTD 120 → TTD 140, the 120 mm lineage. Its tier is set by its same-tier duels, recorded in the tree's
comment and in `balanceScenarios.ts`.

## Turret ring half as tall (292)

Kevin, verbatim (2026-12-30): "make south african optimum 2, gt-9 optimum, olifant mk 1b need turret rings half as tall".
The collar under the turret stood 0.20 m over the hull's roof and now stands 0.10 m. The whole turret comes down with it: the
drawing, the plates, the modules, the crew and the gun all read the drop from `src/vehicles/olifantTurretSeat.ts`. The rear
deck's louvres sit lower so the turret still clears them all round, and the gun's stops by turret angle were measured again
on the lower seat. Protection values, the gun and mobility are unchanged.

The lower mantlet first met the hull's roof 5.5 degrees down, so on this seat its underside rises toward the front and the
driver's hatch sits 3 cm deeper. Depression, in degrees: ahead 10; over the front corners
6.0 (it was 8.1); astern 4.7 (it was 6.5). What is lost there is the barrel itself, lower over the hull.
