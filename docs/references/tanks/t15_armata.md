# T-15 Armata — run packet

## Current status

- Updated: 2026-12-14. Lane russia-ifv-285 (notes: ~/cot-lanes/russia-ifv-285-notes/PLAN.md).
- Owner requests, in order: "redesign the kurganets 25 and add the t15 armata"; on the r3 stills "the t15 looks so goofy
  rn make sure to use our actual correct generation procedures"; on r11 "it looks not good and we should take more
  inspiration from our existing ifvs"; "give t15 a better gun and turret"; "can we adjust the turret shape especially
  this rectangular bit that connects it to hull? needs a lot more detail and reshaped"; "make the turret side wider and
  have a better design". The owner approved the result on the k4 sheet: "Looks good, OK".
- ID and display name: t15_armata, "T-15 Armata" (short "T-15"); tier X, Russia, next-generation, IFV, prototype.
  True size (owner: "use true size for the t15"), no size factor.
- Tree: Russia's `bmp` line ("BMP, Kurganets and T-15"), after the Kurganets-25.
- Implementation: profiles/t15X.ts (hull, sides, stern, Afghanit, running gear), the Kinzhal module (profiles/kinzhal.ts
  and kinzhalDatums.ts, read by the T-15 only), the Afghanit parts (profiles/afghanitKit.ts); spec russiaIfvSpecs.ts.
  Receipt: profiles/russiaIfv.selftest.mjs.
- Publication: lane branch only; Main integrates. No deploy.

## Scope and preservation

- Mode: new vehicle with its own hull and module. No T-14 file is imported or edited; the running gear is the fleet's
  eastern IFV track (the Kurganets-25's shoe and rollers) at the Armata's seven road wheel stations.
- Protected IDs: t14_armata, t14_152, object148_proto and object195 byte-identical (HIGH and LOW build digests, armour and
  whole-spec hashes against the base, with a control).
- The Kurganets-25 keeps its Epokha build and its spec byte-identical to the base (whole-spec hash, nudge control); no
  Kurganets path reads the Kinzhal datums.
- The 2015 parade module (the 30 mm Bumerang-BM) was built first and replaced by the Kinzhal at the owner's request; its
  files were deleted.

## Sources

- Photo route (docs/tank-generation): packet docs/references/photos/t15-armata-20261214.json, registered in
  tools/photo-reference-policy.mjs. Hull, Wikimedia Commons: the 4 May 2015 rehearsal side photograph
  (`4mayrehearsal_03.jpg`, near-orthographic, scaled at 126.6 px/m off the seven road wheels at the 0.82 m pitch) and
  quarter view (`4mayrehearsal_02.jpg`), the 9 May 2015 parade (`9may2015Moscow-09.jpg`), the two Alabino views
  (`T-15_in_Alabino_frontview.jpg` and the side view).
- Module: the Army-2018 photographs on Wikimedia Commons ("ТБМП Т-15 (1)" to "(7)", Alexey Vasilenko, CC BY-SA 4.0).
- Figures: ru-wiki "Т-15 (БМП)" for about 9.5-9.65 m long, 3.75-3.80 m wide, 3.4-3.5 m over the module.
- No source mesh for the T-15 itself; no rear or top photograph (the independent critic capped those views at 85 and 90).

## Construction

- Envelope (Box3, both qualities): 3.80 m wide over the front flaps, 9.73 m from the stern fittings (z -4.91) to the
  nose (z 4.82) on a 9.60 m hull, 4.64 m to the tallest whip; the module's box roof at 3.46 m, the commander's sight at
  about 3.76 m (the spec's height).
- Hull (metres, hull frame): a flat roof at 2.27 m from the stern to z 0.85; a 0.1 m step to the engine deck (2.17 m at
  z 1.05) falling to the beak's edge (1.78 m at z 4.10) and the nose at 1.34 m. The lower front is one plate from the
  nose edge to (3.90, 0.85) over a flat underside back to z 3.55, so the front sprocket shows. Behind the last road wheel
  the lower edge rises to 0.86 m so the idler shows. The middle section's upper wall stands 0.20 m in from the side
  panels' top (z -1.61 to 0.78): the ledge.
- Sides: at the rear two tiers of four bolted panels up to 2.12 m; at the middle one tier of four to 1.94 m; at the front
  seven outward-tilted flaps over a flush vertical band, closing into the beak; under all of them a recessed strip from
  0.63 m. Joints 24 mm.
- Deck and roof: raised weld seams, two access plates, the exhaust on the right, the tow cable along the left edge;
  three crew hatches ahead of the module, two troop hatches behind it.
- Module, the Kinzhal (turret frame, ring at (0, 2.46, -2.38); kinzhalDatums.ts):
  - a bolted octagonal ring guard on the hull roof and a recessed, ribbed octagonal neck in its shadow (no slab: the
    photographs show the box overhanging its ring);
  - the armour box, 2.48 m over its flanks, its underside chamfered in toward the neck, its rear corners chamfered with
    a kit box on each, its front corners cut back into cheeks carrying a bank of three smoke dischargers, its front face
    leaning back; a bolted two-plate armour cassette 7 cm proud of each flat flank; a stowage bin across the rear;
  - the 57 mm gun's trunnion at (0, 0.55, 0.30) in a cradle block on the centreline, the faceted jacket to 1.50 m, the
    barrel to the muzzle brake at 4.10 m (world z 2.02), the PKTM on its right;
  - one twin 9M120 Ataka launcher on the gun's left, its two containers stacked at x 0.96 (two exits,
    fleetLauncherMuzzles.ts);
  - the gunner's sight with two round windows on the gun's right, the commander's panoramic sight on the roof's right
    front, laser-warning heads on the four roof corners, two whips and the weather mast at the rear.
- Afghanit: radar panels on the roof's four corners; hard-kill tubes lying level one behind another, three on the ledge
  and two on the front flaps' shelf (the four banks the receipt rays); four soft-kill launchers.
- Stern: the powered ramp with its door, armoured stowage either side out to the ramp's edge, tail lights, towing eyes.
- Running gear: seven road wheels (r 0.3385) at the Armata stations, the sprocket at the FRONT (z 3.30), the idler at the
  rear, the fleet's eastern IFV track and four return rollers a side.
- Independent critic (handbook stage 6) on the hull against the 2015 photographs, scores side / front quarter / rear
  quarter / top / front: r5 72/52/50/66/55, r6 80/72/68/77/74, r7 84/78/73/80/77, r8 88/84/79/83/80,
  r9 89/86/81/85/82, r10 90/88/84/86/86 (rear capped 85, top 90: no photograph).
- Paint: the fleet's stock Russian camouflage (service_t90m), as the Kurganets-25 and T-14; the plain parade olive stays
  available as paint_t15_armata. Number "15".

## Weapons and balance

- Gun: 57 mm, reload 0.75 s, the fleet's 50 mm report (xm913-50). Slots: 57 mm APFSDS-T (pen 300/276/252, damage 165,
  1450 m/s, 160 rounds); 9M120-1 Ataka-T (the BMPT Terminator's settled row: damage 520, 357.5 m/s, reload 2.55 s; 4
  rounds in the twin launcher's 2 tubes); 57 mm HE-FRAG-T (pen 34, damage 185, 1000 m/s, 160 rounds). Traverse and
  pitch are the Kurganets-25's.
- Range (docs/balance/deterministic-matchups.json, t15-tier10-ifv-peer, against the Type 100, 12 duels): slot 1 (Ataka)
  0.50, all 12 drawn at the 90 s limit (about one hit in three duels); slot 0 (57 mm APFSDS) 1.00, 12 wins. Pinned at
  0.50 as measured, provisional until the owner rules on how IFVs are judged.
