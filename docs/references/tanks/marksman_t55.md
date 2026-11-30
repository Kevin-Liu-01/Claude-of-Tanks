# Marksman (T-55): the Finnish ItPsv 90 (`marksman_t55`), run packet

## Current status

- IDs and display names: `marksman_t55`, "Marksman (T-55)" (`src/vehicles/tankLabels.ts`); fleet group `marksman`.
- Updated: 2026-11-30 (release 280: the T-80 family's rubber side skirts); first built 2026-11-03 (release 269, builder M over the
  registrar R0's registration).
- Owner request: "also add the Japanese type 87 SPAAG, UK Marksman, LVKV 9040 (swedish), K30 Bi Ho (korea), PZA Loara (poland)" (2026-11-03, with photographs of the Type 87, the Finnish T-55 Marksman, the Lvkv 9040 and the Loara), then the Leopard 2 Marksman ("produced in 2014 and 15 and started its service in 2016 under the designation ItPsv Leopard 2"); the coordinator settled six new playable ids, nothing existing changes, each built on its real
  base vehicle by composing on the fleet relative's own builders.
- Implementation status: MEASURED PHOTOGRAPHIC BUILD (builder M). The fleet's T-55A hull and running gear exactly as
  the T-55A builds them (`profiles/t54Family.ts` `buildT55AHull`, a new export: the T-55A and the Type 59 byte-identical)
  under the one Marksman turret (`profiles/marksmanTurret.ts`), every spatial datum the spec reads drawn from one frame
  (`profiles/marksmanFrame.ts`); the build section below has the numbers and the photographs they came from.
- Qualification status: native fixture `src/vehicles/profiles/marksman.selftest.mjs` (both Marksmen, both qualities);
  photographic qualification (a dated packet under `docs/references/photos/`, registered in
  `tools/photo-reference-policy.mjs`) is owed and is the coordinator's: the as-built envelope is 8.24 m with the guns
  forward x 3.44 m (the rubber skirts) x 3.71 m (the radar's top; whips out).
- Publication status: not published; worktree `~/cot-lanes/twin-aa-269`, branch `item/twin-aa-269` (from 2e24acea0c,
  the 268 round), uncommitted.
- Current next action (coordinator): register `marksman.selftest.mjs`, then the generated tables for this id: combat
  anatomy (`npm run tank:anatomy:update` and `check`; the spec's turret pivot is the T-55's drawn ring at 1.42 m, not the
  T-55A spec's donor pivot), marking seats, interior fill, presentation anchors, auxiliary inventory (the eight smoke
  tubes), tank assets; the photographic packet; a `nationalGunClearance.selftest.mjs` row for the curve below.

## Scope and preservation

- Mode: new photographic id (real vehicle, no 3D source), release 269, the second air-defence round.
- Owned files (builder M after the registrar): `src/vehicles/marksmanSpecs.ts`, `src/vehicles/profiles/marksman.ts` (and new files beside it: one Marksman turret module carried by both hulls), this packet.
- Shared tables the registrar wrote (the builders do not edit them): fleet manifest, factory loader, registration (and its
  frame-synchronisation hook, which hands the spec the base vehicle's final hull frame after every registration-time
  pass), eager procedurals, fleet order, taxonomy, facets, role profiles, labels, wheel sets, track patterns, marking
  anchors, roof-weapon policy, decorations, internal layouts, interior-fill policy, camo stock, the authored paint
  catalog, audio engine family, the tech tree and shown tiers, and the selftests that pin them.
- Protected: every existing id stays byte-identical (`.qa-dev/geodigest2.mjs` against the registrar's before-digest,
  `~/cot-lanes/twin-aa-269-evidence/R0/`).

## Configuration

Finland's ItPsv 90 (photo 01, Helsinki, "Ps465-22"): a T-55 hull (five road wheels, the T-55's deck, the long rear fuel
drums) under the Marconi Marksman turret, a wide faceted turret with the two 35 mm Oerlikon KDA in armoured side pods
(long barrels, slotted muzzle brakes), the tracking and search radar on a short mast with its dish at the roof rear-left,
the commander's sight; Finland's three-tone (green, black and grey). Photos 02-08 show the same turret on Finland's
Leopard 2 (the turret's detail), 09-10 the UK's Chieftain Marksman. Filed under the UK, the turret's maker; the game has no
Finland tree.

## Published numbers

| Datum | Value | Source |
| --- | --- | --- |
| Crew | 3 (driver, gunner, commander) + back-up crew | en.wikipedia "Marksman anti-aircraft system" |
| Mass | 41 t (the T-55AM 36 t) | en.wikipedia |
| Guns | two 35 mm Oerlikon KDA, 18 rounds a second together; 460 fragmentation + 40 anti-tank rounds (the infobox's 440 is not used) | en.wikipedia |
| Muzzle velocity / range | 1,175 m/s / 4,000 m | en.wikipedia |
| Gun arc | -10 to +85 degrees, 360 degrees | en.wikipedia |
| Radar | the Marconi 400 series on the rear roof, its column 0.76 m ahead of the rear face (0.86 m behind the ring) on the centre line: a base drum under a pleated black rubber boot 0.46 m across at the roof (0.9 of the dish; 18 pleats, 10 at low quality), a drum housing 0.32 m across on it, a 0.20 m column, the head with its electronics box on the right, the elevation axle, a 0.50 m dish 0.07 m deep facing forward canted up 15 degrees on a neck, its feed boss; from the axle's left end a straight 0.50 m boom up and outward to the electro-optical tracker's box; the dish's top 0.82 m and the box's 0.99 m over the roof | photos 02 (0.78 m from the rear face), 04 (the boot under the drum housing, the boom one dish across), 03, 07, 10; the boot 0.9 of the dish (02, 04, 10) |
| Protection | the turret proof against 14.5 mm and 155 mm air bursts | en.wikipedia |
| Engine | V-55 V12 diesel, 620 hp | en.wikipedia |
| Smoke | eight Wegmann 76 mm dischargers | en.wikipedia |
| Service | seven ordered by Finland in 1990, in service 1990, to war-time storage 2010 | en.wikipedia |
| Dimensions | not published for the T-55 version | |

## Registration numbers (combat rows are final-intent; spatial datums are builder M's)

| Field | Value | Basis |
| --- | --- | --- |
| Tier | V | coordinator's suggestion; the UK tree's new Marksman line (the T-55 first), off the Chieftain Mk 10 (the Marksman was trialled on the Chieftain) on lane 5 |
| Class / role / status / era | spaa / scout (recon) / service / modern | in service 1990, as the 2K22M of 268 |
| HP, engine, weight | 2,400 / 620 hp / 41 t | |
| Speed, reverse, traverse | 50 / 12 km/h (the T-55A's reverse) / 36 and 70 deg/s authored | the T-55's 50 km/h |
| Gun arc | -10 / +85 degrees, 50 deg/s; the T-55A's curve dropped: the full -10 degrees all round (round 5: with the bores 0.50 m over the drums' axis the barrels and muzzle frames clear the stern at every bearing) | en.wikipedia; measured (builder M, round 5) |
| 35 mm | APDS-T 146/131/117 mm, 61 dmg, 1,385 m/s, 40 rounds; HEI-T (HE channel) 56 dmg, 1,175 m/s, 460 rounds; 0.35 s | the Gepard 1A2's KDA rows, the same gun |
| Dimensions | hull 6.04 m (the T-55A's), overall 8.24 m with the guns forward (the muzzles 4.70 m ahead of the hull's centre, the drums 3.54 m behind it), width 3.44 m over the rubber skirts (3.27 m over the fenders; release 280: the run's kick held inside |x| 1.72; was 3.40 m over the flared feet of round 5's cloth flaps), height 3.71 m (the radar's top 2.29 m over the 1.42 m ring) | as built; valka.cz's 2,705 mm with the radar up is not the drawn radar's (fix round 1 lowered it to photo 02's proportions) |
| Fire axes | twin, x = +/-1.24 m, 0.50 m over the drums' axis (0.58 m over the ring and 0.16 m ahead of it), the bore mouths 4.615 m ahead of the axis; index 0 the right; the ring the T-55's (0, 1.42, -0.08) | `profiles/marksmanFrame.ts` |
| Turret | the measured Marksman turret: its body's fourteen planar faces as plates, 35 mm walls and a 30 mm roof (CE +5 mm); the optics under the sights, the guns' pods as the external gun module; the gunner (+x) and the commander side by side | en.wikipedia (14.5 mm proof); valka.cz (roof 30 mm) |
| Paint | spec coat and stock: `paint_cv90_mkiv`, the CV90 Mk IV's Swedish splinter woodland (green, black and a grey-green), the closest existing coat to Finland's three-tone | no new paint |
| Marking | hull left anchor, number "465-22" (photo 01, "Ps465-22") | |
| Wheels / track | the T-55A's (the period starfish while `T54_STARFISH_WHEELS` holds), its track by the same wheel | |
| Audio | `diesel_v12_soviet` (the V-55) | |
| View / camouflage | 445 m, 0.225 / 0.195 | |

## Build (builder M, 269): the one Marksman turret

Frame: turret-local metres (the ring's centre on the ring plane, +z forward, +x the vehicle's left); the guns gun-local
about the drums' axis. Every number is a constant in `src/vehicles/profiles/marksmanFrame.ts`, which the build
(`profiles/marksmanTurret.ts`, one module any hull seats through `buildMarksmanTurret(P, { adapter, ring, darkPods })`)
and both specs (`marksmanSpecs.ts`) read.

| Part | Numbers | From |
| --- | --- | --- |
| Ring and adapter | the turret on each hull's own ring (T-55A: 0, 1.42, -0.08; Leopard 2: 0, 1.64, 0.37), through an adapter ring (0.97 m in radius on the T-55's 1.816 m ring; 1.06 m over the Leopard 2's 1.02 m race), a collar 0.70 m in radius to the body's floor 0.14 m over the ring | Wikipedia ("installed by the use of an adapter ring"); photo 08 (the collar 0.17 m), photos 03, 10 (the collar about the floor's width) |
| Body | one welded solid of fourteen planar faces: 3.07 m long (the rear face 1.62 m behind the ring, the crease 1.45 m ahead), 1.84 m across its sides, 1.52 m across the roof, the roof 1.30 m over the ring; the roof-edge chamfers 0.16 m; the front an overhanging upper plate from the roof's front edge (1.10 m ahead) down and forward to a sharp horizontal crease 0.81 m over the floor, and under it a deep V: the lower front face falling back 0.25 m to the floor and narrowing to 0.72 m across it between two corner facets cut back 38 degrees from it, from the crease's ends to the flanks' foot 0.55 m behind; the flanks vertical down to a 0.16 m chamfer all along (the floor 1.65 m across behind the corner facets); a 6 cm chamfer across the rear roof edge | photos 02 (length 2.6 times the height), 08 (body 1.19 m, collar 0.17 m on the 2A4's wheel scale), 03, 10 (height to width 0.60-0.61), 07, 09, 10 (the overhanging plate, the crease, the V) |
| Elevation axis and drums | the axis 0.58 m over the ring and 0.16 m ahead of it; on each flank a bearing drum 0.40 m in radius from inside the body out to 0.97 m, a dark cover disc on it; the gun's hub (0.10 m) into the pod | photos 01, 02 (the drum's centre a third of the body's height over its floor) |
| Gun pods | turning with the guns (photos 01, 03, 05): 0.50 m wide (x 1.00-1.50 m), 0.62 m deep, its underside on the axis so half of each drum shows under it (round 5), from 0.42 m behind the axis to the nose's face 1.36 m ahead (1.52 m ahead of the ring): the tail cut back top and bottom, a 0.11 m chamfer along the top outer edge, 0.08 m along the bottom, the nose a pointed faceted pyramid rising over 0.52 m to a 0.24 m square face round the bore, a squared pyramid collar on it; with the guns level the noses stand 0.3-0.6 m proud of the body's receding lower front; a hinged door on the outer face; the ItPsv 90's in the turret's paint, the ItPsv Leopard 2's in the dark weapon finish | photos 02, 08 (the drum 1.25 times the housing's depth, its centre at the housing's bottom edge), 02, 07, 09 (the pointed noses); the tail's length the +85 degree sweep's |
| Bores | x +/-1.24 m, 0.50 m over the axis (1.08 m over the ring), 0.12 m under the housing's top, index 0 the right | photos 03, 10 (the barrels 2.1-2.5 m apart); 02, 08 (each barrel entering 15-20 % under the housing's top) |
| Barrels | 35 mm Oerlikon KDA, 3.06 m showing ahead of the pod: the collar (0.24 to 0.20 m square), a 0.19 m jacket (painted) to 2.10 m, a clamp, the tube tapering 0.150-0.136 m, a thin rod (32 mm) along its outer upper flank from the collar to the muzzle device with three clamp bands; the muzzle device an open frame 0.465 m long and 0.30 m across (2.2 times the tube): two square end plates, four corner bars, two ring coils inside; the bore mouth on the front plate, 4.615 m ahead of the axis | photos 02, 08 (about 3 m of barrel past the pod), 05 (the rod and its clamps), 05, 06 (the frame and the coils); the ItPsv Leopard 2's published 9.30 m with the guns forward |
| Radar | the Marconi 400 series on the rear roof, its column 0.76 m ahead of the rear face (0.86 m behind the ring) on the centre line: a base drum under a wide pleated black rubber skirt (0.72 m across at the roof, 18 pleats; 10 at low quality), a drum housing 0.42 m across on the skirt, a 0.24 m column, the head with its electronics box on the right, the elevation axle, a 0.50 m dish 0.07 m deep facing forward canted up 15 degrees on a neck, its feed boss; from the axle's left end a straight 0.50 m boom up and outward to the electro-optical tracker's box; the dish's top 0.82 m and the box's 0.99 m over the roof | photos 02 (0.78 m from the rear face), 04 (the skirt under the drum housing, the boom one dish across), 03, 07, 10; the dish 0.8 of a pod's height and 42 % of the body's (photo 02); the top about 0.8 of the turret's height over the roof (02, 04, 10) |
| Roof | the commander's (right) and gunner's (left) sight heads (0.15 x 0.26 x 0.21 m, 0.31 m over the roof: two thirds of the radar boot's width) at x +/-0.30 m mid-roof, windows forward under a hood; two hatches ahead of them; a brow block along the roof's front edge, its top 2 cm over the roof, jutting 0.20 m over the upper plate; four lift eyes; two whips (2.1 m, antenna seat role) at the rear | photos 02, 03, 07, 10 |
| Smoke | four 76 mm Wegmann tubes a side (eight: en.wikipedia) in a 2 x 2 block on a bracket at the rear roof corner, raised outboard and a little forward (round 4: never astern, tools/vehicle-controls-inventory.mjs) | photos 02, 07 |
| Grilles, rear | a framed louvre low on each flank's rear (0.56 x 0.54 m, a 3 x 4 lattice of diamonds; 3 x 2 at low quality); a bolted access plate and two grab handles on the rear face | photos 02, 07, 08 |

Not built: photo 08's flat antenna raised on a tripod mast over the ItPsv Leopard 2's roof (photos 02, 03 and 07 of the
same vehicle that day do not carry it; it is what the published 4.82 m measures); the Finnish roundel on the pods (no
`fi` insignia painter exists in `vehicleMarkings.ts`, a shared table); the radar turned or its dish tilted as photographed
(it faces forward, as photo 10's).

### This hull

The T-55A's hull and running gear as the T-55A builds them (`profiles/t54Family.ts` `buildT55AHull`): the 6.04 m
hull, five 0.81 m road wheels a side, the 1.42 m roof and ring plane, the fender tanks and boxes, the two drums across the
stern (photo 01: five road wheels, the T-55's deck, the drums), with the photograph's two hull options (fix round 1, both
off by default, the T-55A and the Type 59 byte-identical): `rubberSkirts` (release 280; it replaced round 5's
`flexibleSkirts` cloth flaps), the T-80 family's segmented rubber skirts, below; and `smoothMudguards`, the front scoops without their pressed
ribs. Its turret: the adapter `t55` (0.97 m), the pods in the turret's paint (photo 01). Triangles (geometry receipt,
HIGH): 24,665 (the T-55A 26,192).

### Side skirts (release 280)

The owner, 2026-11-30: "update the marksma t55 sideskirts too!", then "for the marksman, i t55, i wanted the skirts to look
like how we did the t80 skirts". The first fix (eda76aa13f) built Finland's own rigid skirt from photos 01, P2 and P3:
pale grey flat panels on a bolted rail, a front piece and a cutout. The owner's second call replaced it with the T-80
family's skirts: `profiles/rubberSkirt.ts` `rubberSkirtRun` (release 274, t80-skirts-274), the same builder the T-80B
marks, the T-80U X, the Oplot-M and the Object 292 hang. The builder is called as it is, with no copy and no Marksman
variant. `profiles/t54Family.ts` `addRubberSkirts` (option `rubberSkirts`, `profiles/marksman.ts` its one caller) hangs
it on the T-55's fender lip, per side:

- seven separate sheets of black rubber (`hullRubber`, `cot:hull-rubber`, its tile broken up by `COT_RUBBER_TILES`; the
  T-80B's look), about 0.79 m each over z -2.94 to 2.58, with open joints (2.5 cm or more) between them;
- each under its own clamp strip and bolt row on the lip's outer face (|x| 1.643, top y 1.10);
- alternate sheets at their own lean, each twisting along its length, the lower corners flared and curled, the hem
  uneven, a beaded foot;
- the foot at 0.65 m, so the sheets cover the track's top run and the wheels' top quarter, rising over the sprocket to
  0.80 m at the rear (as the T-80's rises over its own). The T-55's fender stands 0.21 m over the track, where the T-80's
  stands about 0.6 m over it. So a foot at the T-80's height (the wheel tops) would leave squat 0.26 m sheets, and the
  0.45 m drop keeps the T-80's sheet shape;
- the face leaning 4 cm out over the sheet's depth, the run's kick held inside |x| 1.72 (3.44 m over the skirts).

The bucket is one switch. The T-80U X's own run is the same builder painted (`hullFixedPaintedBodywork`), and the stills
show both beside this one. The builder gained one general option for this id, `part`. It tags each sheet
`${part}:sheet${i}`, its clamp `${part}:clamp` and its bolts `${part}:bolt` through `profiles/namedPart.ts` (the merged
mesh's `namedPartRanges`). Unset, the build is unchanged: the fleet geometry ledger holds every other caller
byte-identical. The pale grey tone of the first fix (`paleGrey`, bucket `hullPaleGrey`) is gone with its panels.

Not built: the T-80B's nose flaps over the front of the track (`t80Marks.ts` draws them, not the builder); the T-55's
front scoops stay bare (`smoothMudguards`).

Receipt: `src/vehicles/profiles/marksmanSkirts.selftest.mjs`. It casts horizontal rays from each side, reads the first
drawn hit, and identifies each piece by its tag. It checks:
- seven sheets in order along y 0.875, with open joints of at least 1.5 cm;
- each sheet's clamp strip at y 1.07 on the fender lip, the sheet under it at 1.02 and nothing of the skirt over the
  fender at 1.14;
- each sheet at y 0.70, and the road wheels showing under the foot at 0.58;
- the rear sheet's foot over the sprocket;
- at least 5 of the 7 feet at their own |x|;
- the run inside |x| 1.72, the sheets outboard of the track's edge (1.623), and at least 5 mm clear of every drawn gear
  point under them;
- the sheets drawn in `cot:hull-rubber` with `COT_RUBBER_TILES`.

It passes at HIGH and LOW. The sheets reach |x| 1.640-1.720, and the gear clearance is 7.7 mm on the right and 12.9 mm on
the left (the sprocket hub's hardware is nearest). A planted control retags the middle sheet and must break the count
(6 sheets a side). The same receipt on the first fix (eda76aa13f) fails every read.

Bounce: the movement sim was driven over trackGlitchSimulation's rough field (60 poses, wheel travel -210 to +275 mm),
checking every gear point outboard of |x| 1.60 against the sheet's inner face at its height. The least clearance was
7.7 mm, the sprocket's hub hardware, which is fixed to the hull. The wheels travel only vertically, inside the track's
width (`~/cot-lanes/marksman-t55-skirts-280-notes/bounce-probe.{mjs,log}`). `tools/track-clip-audit.mjs
--ids=marksman_t55 --exact` checks the bow and stern wraps at rest; it has no bounce mode.

Round 4 (2026-11-04; a blind A/B judge preferred r2, c42fa5565d, over r3, b22cba2b36, in all 14 pairs: the lengthened turret
was the wrong call): back to r2's proportions, the body 3.07 m long (r3 3.82 m), r2's elevation axis (0.16 m ahead of the
ring) and pod tail, the 9.30 m from the barrels again (3.06 m showing past the pod; photos 02, 08: about 3 m); kept from
r3: the T-55's flexible skirts and smooth front mudguards, the ribbed black rubber boot (now under a drum housing, photo
04), the rod and clamp bands on each barrel, the open muzzle frame round two rings (now 0.30 m across, 2.2 times the
tube), the thicker barrels, the smaller radar (its dish's top 0.82 m and the arm's 0.99 m over the roof, about 0.8 of the
turret's height), the smaller sight heads. Fixed on r2: the body 0.24 m wider (height to width 0.63; photos 03, 10: about
0.60); the front hard, an overhanging upper plate to a sharp horizontal crease over a deep V lower front (07, 09, 10);
the pod noses pointed and faceted and 0.38 m further forward, standing 0.3-0.6 m proud of the receding lower front with
the guns level, the bore in the pod's upper quarter (02, 07, 09, 10). Photo 08's A-frame antenna stays unbuilt (no other
photograph shows it).

Round 5 (2026-11-04; the blind A/B judge preferred r4, 0292fcf582, over r2 in all 14 pairs; worktree
`~/cot-lanes/aa269-mk`): the gun housings 0.22 m shallower, their underside on the drums' axis so half of each drum shows
under them (photos 02, 08: the drum about 1.25 times the housing's depth), the bore 0.12 m higher to enter 19 % under the
housing's top, the pointed nose kept; the radar's pleated boot 0.46 m across (0.9 of the dish; it was 1.45), its drum
housing and column slimmer; the sight heads 0.31 m tall, two thirds of the boot's width (02, 07); a brow block jutting
0.20 m at the top front of the body (07); on the T-55, seven thin hanging flaps a side on a hem strip, seams between
them, 3-5 cm of flare and their feet 0.50-0.54 m over the ground (about 60 % of each road wheel showing, photo 01), the
front mudguards bare sheet metal (the drape over them dropped). Kept: the chin, the tapered nose, the muzzle frames, the
barrel rods and the skirts' presence; photo 08's tripod stays out.

Receipts after round 5 (2026-11-04, worktree `~/cot-lanes/aa269-mk`, uncommitted over d24e227023): the fixture
`src/vehicles/profiles/marksman.selftest.mjs` PASS (both ids, both qualities: the frame's fourteen faces planar, convex and
closed; the rings, axis, bores and muzzle plane; the envelope; the guns 24 mm from the turret's stock through -10 to +85
degrees, the hubs excepted; 47 mm (ItPsv 90) and 27 mm (ItPsv Leopard 2) from the hull at every 5 degrees of yaw and pitch
from the published stops, re-measured per degree at the sweep's 26 mm with `~/cot-lanes/twin-aa-269-evidence/M/scripts/hullfloors-mk.mjs`
and fitted by `tools/gun-depression-sweep.mjs --envelope`: the ItPsv 90 keeps the full -10 degrees all round, the ItPsv
Leopard 2 rises at most 0.4 degrees at yaw 154-174); the accessory contact probe 0 floating / 0 clipping;
`tools/roof-pocket-census.mjs` none; `tools/gun-junction-census.mjs` CLOSED at rest, +85 and -10;
`tools/vehicle-controls-inventory.mjs --check --ids=marksman_t55,itpsv_leopard2` past its smoke-direction check (it stops on
`auxiliaryInventory.generated.ts`, which holds no Marksman rows on this branch yet: the coordinator's regeneration);
`internalPlacement.selftest.mjs` clean on both ids (the fleet run still fails on lvkv9040's own module overlaps); recoilRig and type59Overhaul PASS; the geometry digest of t55a, type59 and the
seven leopard2a4Family ids byte-identical to the first round's baseline
(`~/cot-lanes/twin-aa-269-evidence/M/digest-{before,r5}.json`); `npm run -s typecheck` clean (TypeScript 7, no unused
symbols, oxlint).
Renders: `~/cot-lanes/twin-aa-269-evidence/M/r1/` (first build), `r2/` (c42fa5565d), `r3/` (b22cba2b36), `r4/` (0292fcf582)
and `r5/` (round 5).



## Photographic references

Saved under `~/cot-lanes/twin-aa-269-evidence/photos/marksman/` (comparison only; never shipped). This id is photo 01; 02-10 are the turret's detail. P2 and P3 (release 280, Finland's own skirt, the first fix eda76aa13f; superseded by the owner's T-80 skirts) were read on Commons and not saved.

| # | Wikimedia Commons file | Author | Licence | Date |
| --- | --- | --- | --- | --- |
| 01 | [Marksman SPAAG.jpg](https://commons.wikimedia.org/wiki/File:Marksman_SPAAG.jpg) | MoRsE | CC BY-SA 3.0 | 2008-06-03 |
| 02 | [Kalustoesittely itsenäisyyspäivä 2015 19 Leopard 2 Marksman turret.JPG](https://commons.wikimedia.org/wiki/File:Kalustoesittely_itsen%C3%A4isyysp%C3%A4iv%C3%A4_2015_19_Leopard_2_Marksman_turret.JPG) | MKFI | Public domain | 2015-12-06 |
| 03 | [Kalustoesittely itsenäisyyspäivä 2015 20 Leopard 2 Marksman turret.JPG](https://commons.wikimedia.org/wiki/File:Kalustoesittely_itsen%C3%A4isyysp%C3%A4iv%C3%A4_2015_20_Leopard_2_Marksman_turret.JPG) | MKFI | Public domain | 2015-12-06 |
| 04 | [Kalustoesittely itsenäisyyspäivä 2015 22 Leopard 2 Marksman radar.JPG](https://commons.wikimedia.org/wiki/File:Kalustoesittely_itsen%C3%A4isyysp%C3%A4iv%C3%A4_2015_22_Leopard_2_Marksman_radar.JPG) | MKFI | Public domain | 2015-12-06 |
| 05 | [Kalustoesittely itsenäisyyspäivä 2015 23 Leopard 2 Marksman Oerlikon 35 mm.JPG](https://commons.wikimedia.org/wiki/File:Kalustoesittely_itsen%C3%A4isyysp%C3%A4iv%C3%A4_2015_23_Leopard_2_Marksman_Oerlikon_35_mm.JPG) | MKFI | Public domain | 2015-12-06 |
| 06 | [Kalustoesittely itsenäisyyspäivä 2015 24 Leopard 2 Marksman Oerlikon 35 mm.JPG](https://commons.wikimedia.org/wiki/File:Kalustoesittely_itsen%C3%A4isyysp%C3%A4iv%C3%A4_2015_24_Leopard_2_Marksman_Oerlikon_35_mm.JPG) | MKFI | Public domain | 2015-12-06 |
| 07 | [Kalustoesittely itsenäisyyspäivä 2015 12 Leopard 2 Marksman.JPG](https://commons.wikimedia.org/wiki/File:Kalustoesittely_itsen%C3%A4isyysp%C3%A4iv%C3%A4_2015_12_Leopard_2_Marksman.JPG) | MKFI | Public domain | 2015-12-06 |
| 08 | [Kalustoesittely itsenäisyyspäivä 2015 13 Leopard 2 Marksman.JPG](https://commons.wikimedia.org/wiki/File:Kalustoesittely_itsen%C3%A4isyysp%C3%A4iv%C3%A4_2015_13_Leopard_2_Marksman.JPG) | MKFI | Public domain | 2015-12-06 |
| 09 | [Markoni Marksman ‘03 EB 10’ (51294781146).jpg](https://commons.wikimedia.org/wiki/File:Markoni_Marksman_%E2%80%9803_EB_10%E2%80%99_(51294781146).jpg) | Alan Wilson from Peterborough, Cambs, UK | CC BY-SA 2.0 | 2021-05-23 |
| 10 | [Marksman Anti-Aircraft System (50497475972).jpg](https://commons.wikimedia.org/wiki/File:Marksman_Anti-Aircraft_System_(50497475972).jpg) | Airwolfhound from Hertfordshire, UK | CC BY-SA 2.0 | 2020-10-10 |
| P2 | [Parola Tank Museum 073 - T-55 (26793833929).jpg](https://commons.wikimedia.org/wiki/File:Parola_Tank_Museum_073_-_T-55_(26793833929).jpg) (a Finnish T-55M, left side: the skirts) | Richard Allen from Nottingham, UK | CC BY 2.0 | 2017-07-05 |
| P3 | [Parola Tank Museum 072 - T-55 (38538663142).jpg](https://commons.wikimedia.org/wiki/File:Parola_Tank_Museum_072_-_T-55_(38538663142).jpg) (the same T-55M, front-left quarter: the front piece) | Richard Allen from Nottingham, UK | CC BY 2.0 | 2017-07-05 |

## Remaining work (coordinator)

- Register `src/vehicles/profiles/marksman.selftest.mjs` in `npm test`.
- The generated tables for this id: combat anatomy (`npm run tank:anatomy:update` and `check`), marking seats, interior
  fill, presentation anchors, auxiliary inventory, tank assets; a `nationalGunClearance.selftest.mjs` row; the
  photographic packet registration.
- Owed outside builder M's files: a Finnish roundel painter (`vehicleMarkings.ts`) for the pods' roundels.
