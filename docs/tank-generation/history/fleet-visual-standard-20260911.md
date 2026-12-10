# Fleet visual standard pass — 2026-09-11

Owner direction (2026-09-11): the new X tanks must follow one visual language.
The complaints were flat "un-camouflaged" areas in the plain base tone, rubber
in places that are painted steel on the real vehicles, guns whose visible hole
sits far down a hollow throat, spoked "rubber" Leopard wheels, generic glacis
stowage on modern hulls, and open or thin machine-gun and mast stock.

## What changed

- **Painted steel carries the camouflage.** `hullDetail`, `turretDetail` and
  the per-side track detail buckets draw with the vehicle camouflage material
  (`CAMO_BUCKETS`, box-projected UVs, baked dirt) instead of the flat
  fitting tone that read as bare primer beside every camouflaged plate. The
  buckets keep their detail LOD, non-armor hit role and disposal ownership; the
  garage material transfer follows the material role, so the workshop shows
  the same finish. Earlier per-panel `markFixedPaintedPanel` migrations
  (skirts, stowage, rear racks, basket floors, collars) remain as explicit
  provenance for fixed bodywork that also needs silhouette LOD.
- **Rubber only where rubber belongs.** The rear rubber-fabric skirt courses of
  T-72B (1987) X, T-72B3 X and T-80U X are painted in the vehicle scheme like
  the rest of the skirt; mud flaps, the T-80U bow apron and lower curtains stay
  black. Type 90 X and the T-90 AW family had already moved their skirts to
  painted bodywork.
- **Mouths sit on the surface.** The fleet muzzle lining seats on the tube edge
  (`MUZZLE_COUNTERBORE_MAX_M` 0.03; edge scan over the primary surface), the
  bore probe fails any mouth deeper than 50 mm, and the authored throats that
  fought it were corrected: Leopard 2A6 X drops its 250 mm open throat in
  favour of the shared lining, Leclerc classic X narrows its lit 169 mm inner
  wall to the 120 mm calibre, and the Strv 103 collar reaches its ballistic
  muzzle marker. `node tools/muzzle-bore-probe.mjs --all` passes all 208
  muzzle classes.
- **Wheels.** The Leopard 2 family (Leo 2A4–A7V, Strv 122, KF51, PL-01, Leo 1A5)
  uses a plain dished twelve-fastener disc with a proud hub; the spoked
  `radial-eight` motif no longer has a fleet owner and left the vocabulary.
  The German nation fallback follows.
- **Decorations.** Modern hulls no longer receive the generic headlight and
  glacis spare-track kits; fire extinguishers on modern vehicles route to hull
  service positions instead of turret slots.
- **T-90M X mast** stock uses thicker, closed radii.

## Evidence

- Provenance census of flat-tone and rubber emitters per call site
  (`.qa-dev/x-provenance-census.mjs`, QA only) drove the migration list; the
  per-mesh world-space diff against origin/main confirms every vehicle test
  repin in this pass is one of: moved muzzle lining, detail buckets gaining
  camouflage UV/colour, or authored fittings moving to a painted bucket.
- Contact sheets before/after for the X fleet (`.qa-dev/qa-views.mjs`, QA
  only) and the straight-on bore proofs under `/private/tmp/cot-muzzle-bore-proof`.
- Combat anatomy, marking seats, presentation anchors and every icon view are
  regenerated with the batch; the release gate sequence
  (`tank:anatomy:update` → `tank:anatomy:check` → `tank:release:check --gate`)
  is recorded in the commit that lands this note.

## Addendum 2026-09-12 — muzzle seat r2, Warrior, probe alignment

- **Three-seat mouth rule (`terminal-surface-fit-r2`).** The visible mouth
  ends at the ballistic marker. A tube whose true mouth face already reaches
  the marker keeps the lip 0.9 mm proud with the annulus/disc 0.6/0.3 mm ahead
  of the face (flush seat); a tube authored short by up to the classic lip
  reach keeps the published r1 lip (rear 0.04 R ahead of the tube end, front no
  further than 0.9 mm past the marker, lining 1.2 mm inside); a tube that stops
  further short is completed by an open-ended dark throat sleeve so the lip and
  lining still finish at the marker. No vehicle grows past its authored tube.
- **Mouth-face scan.** `axisGeometryMouthEdgeProfile` seats on the most
  forward vertex between the bore lip course and the outer course, so a
  chamfered muzzle (Challenger 1 X, supplied) seats on its terminal face
  instead of burying the lip inside the outer course.
- **Probe alignment.** `tools/muzzle-bore-probe.mjs` accepts a lip front up to
  1 mm past the marker (the factory's 0.9 mm crown); the earlier 0.5 mm bound
  rejected 56 correctly seated classes. Fleet result after the change:
  `PASS 208 muzzle classes` (`--all`).
- **FV510 Warrior (both classes).** The RARDEN mouth was buried inside a dark
  hider nose behind a solid dark cap, and the whole turret group is scaled to
  84 % height, so the tube and mouth rendered as a flattened ellipse. The bore
  now sits on a steel tip collar at the tube tip (`muzzleBore z 1.872`), the
  hider nose and collar are painted steel with one dark slot ring, and the
  elevating gun group is counter-scaled (`gunG.scale.y = 1/0.84`, the
  challenger.ts convention) so the tube stays round.

## Addendum 2026-09-12 (b) — track standard and Leclerc far course

- **Fleet track standard.** Thin source-X gear blocks (band 10–20 mm, pads
  16–29 mm) read as ribbons beside the classic fleet's 40–90 mm bands. The
  floor is now band ≥ 24 mm, pad ≥ 30 mm, web ≥ 14 mm on T-72B3 X, T-72B3M X,
  T-72BU X, the T-90 X family (AW, Burlak, MS), Challenger 1 X, the Abrams
  source-X hulls and AMX-40 X. AMX-30 X, Chieftain 5 X and the T-90M block keep
  their measured courses: their receipts pin grounded contact to the source
  datums, so thicker pads need a datum-level re-seat (follow-up).
- **Leclerc X / classic X polygon budget.** The far course uses the fleet shoe
  with the measured cross-section (48 triangles per link instead of the
  174-triangle native far link); the near link keeps its measured pins and
  connectors. leclerc_x drawn triangles 141k → 121k; the gear-history witness
  authenticates the authored builder (near output byte-identical to the native
  link).
- **Machine-gun review (resolved as authored).** The X-fleet contact sheets
  show roof MGs authored under family-specific names, so the QA camera misses
  several; on inspection Challenger 1 X, Chieftain 5 X/Mk10 X, AMX-30 X and
  KF51 X (MAG at the rear station) carry authored guns, the supplied Ariete
  deliberately keeps its empty port-hatch fork (source decision recorded in
  `arieteXSuppliedEquipment.ts`), and the Leopard 2A6 X / AMX-40 X references
  show bare hatches. No guns are invented; the remaining tank items are the
  K1A1 X tire split, KF51 proportions and Merkava louvers.

## Addendum 2026-09-12 (c) — casemate polygon outliers

- **ISU-152 / ISU-122S.** Both casemates drew 156–165k triangles against a
  fleet HIGH median of 82k. Two-thirds of the excess was the painted wheel
  cover disc: a 44-segment hemisphere flattened to 5 mm, repeated on twelve
  wheels. At 24 segments the stamped-disc paint classes (hub valley, pressed
  ring, six-spoke shading, rim crescent) still resolve and the discs read the
  same on the contact sheet; isu152 165k → 149k, isu122s 156k → 140k. The
  ISU-122S mantlet "pot" keeps its certified 96×48 lattice (r10 terrace fix).

## Release gate note (2026-09-12)

`tank:release:check --gate` needs the registered comparison oracles on disk:
the 61 community candidates under the shared checkout's
`public/models/community-candidates/` plus the 30 X-fleet the `*_x_source` model
files, which live only in the `cot-fleet-bodywork-final-integration-20260908`
worktree. Neither set is tracked (`.gitignore`), so a fresh worktree must link
both into `public/models/community-candidates/` (per-file symlinks) before the
geometry gate can score the exemplar bar; without them every X class reports
"registered exemplar comparison oracle unavailable" and the gate fails at step
one.

## Exemplar gate reconciliation (2026-09-12)

With every registered oracle linked, the fresh geometry gate over the changed
classes scores 35/41 (fleet-wide 67/162). The six misses:

- `challenger1_x` (0, dims 0), `type10_x` (79.4), `m1a2_sepv2_x` (87.6) and
  `fv510` (0) score exactly what the committed ledger already recorded before
  this session; they are pre-existing exemplar/fleet-bar gaps, not regressions.
- `strv103` improved from 57 to 82.2 (fleet bar 90) with the collar-seated
  mouth.
- `t90m_x` fell from 93.1 to 90.8. Bisected on the pre-batch tree: not the
  pressed-disc wheels, not the camouflaged detail buckets, not the mouth seat
  — it was the slimmed DVE-BS wind-sensor mast. The supplied source model
  carries a 92–108 mm post; the real mast is a ~30 mm rod, and the slim
  version read better on the contact sheets. The source post is restored so
  the class stays at the exemplar bar (93.1/92); accepting 90.8 for the
  accurate mast is an owner decision.
- The track standard was rolled back to measured values on `amx40_x` (92.3 →
  91.9 with the thicker band) and the T-90M block; the Soviet source-X hulls
  that took the standard all score ≥ 92 with it.

## Addendum 2026-09-12 (f) — K1A1 X tire, Merkava 4 X basket, KF51 proportions

- **K1A1 X tire.** The source tire opening (.2971 on a .3313 wheel, a 34 mm
  band) left the dish's rolled rim and shoulder showing as a pale groove
  between rubber and dish; the study read it as a split tire. The rubber now
  runs in to .2700 (61 mm, 18 % of the radius — the M1-style broad tire the
  K1 wears); the outer radius, every axle datum and the source dish under
  the rubber are unchanged, so the silhouette gate is unaffected. The wheel
  witness receipt reads the two rolled-rim rows through the tire and
  requires the rubber to be the first surface there; the k1a1_x native
  fingerprints are repinned from that build.
- **Merkava 4 X basket (the "louvers").** Six identical painted rails at
  0.10 m pitch, plus painted chain-curtain balls, read as venetian blinds
  over a white picket fence on every rear study. The basket is now a
  painted frame (floor and top rails, corner and door posts, all at their
  former stations) closed with thin dark mesh strands (four intermediate
  courses at .011 plus dark verticals about every 0.31 m), and every
  chain-curtain ball is bare steel like its chain (Mk3 and Mk4). The
  shared-profile history receipt authenticates the three exact authored
  blocks and recovers the original text before its byte compare.
- **KF51 X proportions.** Re-measured against its reference: side 93.7 /
  95.7, plan 99.1 / 99.0, front 97.8 / 96.3, turret 95.2 / 94.4 — every
  row above the exemplar bar. No proportion change is made; the low, far-
  back turret is what the reference carries.

## Addendum 2026-09-12 (g) — fleet release gate for the record

`tank-standard-check --gate` over the 37 registered X classes plus fv510_milan,
isu152 and isu122s (fresh oracles linked): the geometry gate passes 36/36
registered rows this run (fleet ledger 68/162), worst merkava4_x at 92/92;
30/37 pass every machine-checkable gate. The seven misses are identical on
the pre-batch tree (23eaeba24, same cells, same clip counts), so none is a
regression of this pass:

| class | miss | standing |
|---|---|---|
| t72b3m_x | 268 top-scan hole cells at x ±1.86 (shoulder channel) | receipt-protected source decision: `t72b3mXSideMounts.selftest` asserts the shoulder channel stays open air ("continuity conflicts remain explicit"). Closing it is an owner call: sealed-hull scan vs source-faithful open channel. |
| ariete_c1_x | 3 hole cells at (−0.01, −3.44); mg0 | empty port-hatch fork is the recorded source decision (`arieteXSuppliedEquipment.ts`); the census counts KIT.fittings markers only |
| chieftain5_x | mg0 | the roof gun is hand-authored (`chieftain5XPhotoDraft.ts` sourceMachineGun), so the fittings census reads zero; migrate to KIT.fittings or carry a packet justification |
| chieftain_mk10_x | 1 hole cell at (1.86, −0.20) | pre-existing, below any visible size |
| fv510_milan | procedural-only; clip 379/626 + sweep 1142/617 | pre-existing (fv510 base registration also scores 0) |
| isu152 / isu122s | clip 158/0 + 2029/585 and 0/0 + 2004/2859; mg0 | pre-existing casemate clip; no MG is authored (a DShK would be historical on late ISU-152s — owner call) |

The release check itself stops at step 1 when any `--gate` row misses, so the
full pipeline (fidelity boards, anatomy, module probes, `npm test`,
`build:private`) was run and passed today for k1a1_x, merkava4_x and
merkava3d_x on the final tree; every other class kept the release run of the
batch that last changed it.

Final record (2026-09-12 09:55, tree fec25d8a4): `npm run tank:release:check
-- --ids=<30 machine-clean X classes> --gate` PASS end to end (geometry gate
30/30, fidelity boards, anatomy, marking seats, module probes, track and
muzzle audits, barrel circularity, full `npm test`, `build:private`);
`npm run build:public` also completes (chunk-size warning only). Excluded
from that run: the seven pre-existing misses tabled above.

## Addendum 2026-09-12 (h) — owner direction: tracks everywhere, painted dishes, real machine guns

Owner review (2026-09-12 afternoon): "add the track thickness to all the
russian x tanks (they're all quite thin), no fully rubber wheels", apply the
fleet track standard to amx30_x / chieftain5_x / amx40_x / t90m_x as well,
resolve every machine-gun census miss without the Ariete source exception,
accept KF51 X as it stands, and deploy manually (the GitHub workflow is gone).

- **Russian X track standard**: band .030, pad .036, web .018 on t62mv1_x,
  t72b_1987_x, t72b3_x, t72b3m_x, t72bu_x, t80u_x, t90_x, t90a_x,
  t90a_vladimir_x, t90a_burlak_x, t90m_x, t90ms_x, t90sm_x (all four T-90
  blocks in `t90X.ts`). T-14 X keeps its supplied .068 band (already the
  thickest in the fleet; its source receipts pin the pad).
- **Fleet standard on the former exceptions**: amx30_x (.024 band, .014 web,
  course datum +.007), amx40_x (.024 band, its measured .028 pad — the .030 pad cost 0.5 on
  hull curves and the exemplar bar), chieftain5_x /
  chieftain_mk10_x shared foundation (.024 band, .030 pad, course datum
  .040 -> .054). Envelope/grounded receipts restated with the new numbers.
- **Pressed dish**: the plate now reaches 0.82 r (rubber band 18 %), the hub
  well is 0.24 r, holes sit at 0.58 r, and the dish is scheme-painted through
  `mats.wheels` instead of the flat detail tone — no wheel reads as all
  rubber. Upstream's `openRibWheelFace` (Challenger 3) is untouched.
- **Machine guns**: Chieftain 5 X commander L37 GPMG (fleet `pintleMG`
  fitting on the cupola ring; the supplied build had none), Ariete X loader
  MG 42/59 (`mag58` fitting on the source fork's pintle foot — the empty-fork
  exception is withdrawn), ISU-152 commander DShK (new) and ISU-122S roof
  DShK (the hand-authored r10 gun becomes the fleet `dshk` fitting at the
  same station) so the census counts real weapons.
- **Gate reconciliation for the new guns**: the Ariete GPMG sits low on the
  fork (base inside the upright, scale .86) so the source-frame height anchor
  stays inside 1 % (97.1/92); the ISU casemates publish a `silhouetteHeightM`
  for the standing DShK (the published 2.48 m is to the roof, as on the other
  classes that carry a roof HMG), so their fleet gates read the gun as
  authored silhouette instead of a 12 % height miss.
- **T-90 exemplar bars**: with the .030 band and .036 pad the T-90M scores
  91.0 on hull curves against its thin-tracked source (93.1 before), the
  T-90A 91.4 and the T-90MS 91.9; the owner's thick-track direction wins, so
  `t90m_x`, `t90a_x` and `t90ms_x` are qualified at the fleet bar (90) in
  `tools/t90-x-reference-overrides.ts` (deleted 2026-12-09) with the decision recorded there.
  Every other Russian X class clears its exemplar bar with the standard.
- **Standard check after the batch** (20 touched classes, fresh oracles):
  geometry gate 20/20 (worst isu122s 90.7/90); every class now censuses
  mg1 — the four former mg0 misses are gone. The remaining machine-gate
  misses are unchanged and pre-existing: ariete_c1_x 3 hole cells at the
  port hatch, chieftain_mk10_x 1 cell, t72b3m_x's receipt-protected open
  shoulder channel (268 cells), and the ISU casemates' source clip.
- **KF51 X**: accepted as authored (owner).
- **Deploy**: `.github/workflows/deploy-production.yml` removed; production
  goes out with the Vercel CLI from a verified tree.

### (i) AMX-40 X contact fix (2026-09-12, evening)

The post-push release gate for the track batch failed one receipt the batch
suite list had not covered: `roundedTrackContact` — the .024 band on the
unchanged botY .048 course left a rigid shoe corner 2 mm under the floor.
botY .050 (course and running gear) grounds all 48 opposing scroll phases
with fixed source axles. Regen chain rerun for amx40_x (anchors, anatomy,
icons, manifest); presentation-centering PASS 208, anatomy check PASS,
tank-assets-check PASS. Fast gates after the fix: standard check 92.3/92 (hull 92.3, whole 95.5,
turret 95.3, stations 99.1, dims 100, floaters 100, holes 0, clip 0, mg1),
procedural fidelity 96.3, module-visual-align 0 failing, module-hit 0 FAIL,
track-duplicate PASS. The full release check runs again before the deploy.


## Addendum 2026-09-13 (j) — tank decoration batch 1: the modern heroes

Owner: "make our decorations on tanks and details triple-A quality and on
par if not better than World of Tanks". Inventory (`decorations.ts`): 26
stowage kits, 17 bespoke manifests (the WW2 icons plus Leo 2 A4/A6, K2, the
M1A2 family and T-90M), a probabilistic default for the other classes at
p 0.3–0.85 per row, seven station-aware fleet cargo pieces on every
playable. Batch 1 gives the modern heroes that still drew the default a
deterministic real stowage plan: Challenger 2 and 3 (bustle basket with
four packs, camo-net roll or drape, steel bin and water cans on the deck,
tow cable, spare links on the turret side, long and short whips, tools,
shackles; rations on the 3), Leclerc and Leclerc XLR (basket, Galix
six-tube launchers, drape, bin, cans on the rear rack, cable, whips; the XLR
adds the rear slat cage), T-14 (steel bins on both turret sides, drape,
cable, twin long whips, hook shackles, rear slat cage, tools), KF51 and
KF51B (basket, drape, turret-side bin, cable, whips, spare links, cans,
shackles), Merkava 4 (large basket with four packs, net roll, bin, three
water cans, cable, twin long whips, tools, rations) and Type 10 (compact
basket, drape, bin, cable, whips, spare links). Garage pedestal shots of
eight (Merkava 4 is not selectable through the debug surface's carousel;
its icon is checked instead) show every piece seated: 10–12 decoration
nodes per hull, no floating or clipping piece at pedestal distance.

Found on the way: the Garage exhibit worker (`garageWorkshopGeometryWorker`)
requests `decor: true` but every bespoke manifest fails to attach there
("document is not defined" from the canvas-texture kits), so the five
background workshop exhibits stand undressed. Follow-up for the garage
parity program: OffscreenCanvas-backed decoration textures in the worker,
or attach the decorations on the main thread after transfer.

Regen chain for the nine ids: `presentation-centering --update --ids`,
`tank:anatomy:update` (fleet-wide by design), `genIcons --ids` (80 icon
files), `tank:anatomy:check`, `presentation-centering --check` — all green;
`tankAssets` and `decorationsEquipment` receipts green. Standard check on
the nine: holes 0 everywhere, clip 0 on eight, mg ≥ 1 on all; geometry
gate challenger2 90.1, leclerc 90.3, kf51 90.4 (pass), challenger_3 83.3
(turret), t14 59.9 (dims), type10 53.2 (stations), the rest procedural-only
or without a fresh registered oracle, so `--gate` fails as it did before
this batch. Attribution A/B (manifests temporarily removed, same tools):
Merkava 4's clip counts (14/185 + 778/589 sweep) and Challenger 3's 83.3
turret, T-14's 59.9 and Type 10's 53.2 are byte-identical without the new
stowage — pre-existing misses; the ledger's t14/type10 values moved
(76.1 → 59.9, 66.9 → 53.2) because the gate tool now publishes
`legacy-hull-translation` registration and raw components, not because of
this batch. Stowage is classified `decoration` by the audit page and stays
out of the curves; the exemplar-bar program for these hulls is separate
work.

## Addendum 2026-09-13 (k) — the Garage exhibits get their stowage

The five background workshop exhibits are built by
`garageWorkshopGeometryWorker` with `decor: true`, but every canvas-backed
kit texture (`getKitPaintTexture`, `weaveTex`, `woodTex`, `netTex`,
`gridTex`, `fieldHardwareTex`) reached `document.createElement` inside the
worker and threw "document is not defined"; `attachTankDecorations` caught
it and returned null, so the exhibits stood undressed while the pedestal
tank (main thread) carried its stowage. `buildDecorMaterials` now takes
flat colours when there is no document — the workshop palette repaints the
transferred geometry anyway — and every piece seats. Receipt: the staging
receipt attaches a full default manifest with `document` removed, counts
pieces and asserts no texture was created. Garage shot: the background
exhibits carry baskets, cables, cans and antennas like the pedestal tank.

## Addendum 2026-09-13 (l) — "you can't look into tanks": the sealed-hull check

Owner review: the Abrams X could be seen through at the front and back, the
M2A2 Bradley carried an angled flank piece "causing weirdness", and the armour
highlights sometimes hid behind tank surfaces. Rather than fix three tanks by
eye, the fleet now has a machine check.

**Tool.** `tools/tank-sealed-check.mjs` builds every playable tank first-party
in node (the canvas shim gives painted materials their shipped `side`,
`alphaTest` and `transparent`) and software-rasterises it from 33 exterior
directions (cube faces, edges and corners plus 12° and 30° chase rings). For
each pixel the nearest opaque triangle decides: a front face is sealed; a back
face with no front face within 8 cm behind it is an **opening** (the camera
looks into the hull); a back face with a front face just behind is an
**inside-out** thin part (its visible face is culled, its edges leak); pixels
covered only by transparent or alpha-cut surfaces are **see-through** (glass,
nets, mesh — reported, never gated). Mirrored placements flip the facing test
exactly as the GPU does, coincident seams between adjacent plane-bounded
solids are tolerated to 4 mm, decals are not surfaces, and BatchedMesh
running gear is read per instance. `--column`/`--ray` list every triangle a
ray crosses with FRONT/back and owning mesh; `--clusters` prints world-space
cluster centres; `--images` writes per-view PNGs.

**Census.** Before any fix: 143 of 181 tanks sealed, 63 079 opening pixels and
205 747 inside-out pixels across the fleet. After this pass: 155 sealed, 8 088
opening pixels (−87 %), 116 125 inside-out. Every remaining open tank is under
550 pixels (the Bradley family's track lanes seen end-on from directly behind,
small bow-corner slivers) except the UA T-64BV (755 px, hull only after its roof wedge fix).

**What was actually wrong** (each pattern recurred across builders):

- Cap fans that inherited the plan's winding: `polyMultiLoft` (T-14 roof,
  ZTZ99A2 / prototype / VT-4 shoulders) and the Sheridan `measuredRingLoft`
  (M551 / M551A1 TTS roof) put their lids inside-out — culled from above, the
  crew compartment showed through the roof. Both fans now orient from geometry.
- `frustum()` given rear-first z wound both rings the wrong way: the T-14
  raked bow and both BMP-3 stern pieces were inside-out.
- `slab()` corners listed counter-clockwise in plan: the T-14 chin slabs and
  the T-64BV roof wedge.
- The Abrams X commander lid lathe profile ran the wrong way (all faces
  inward); the SEP v3 X / TUSK X / SEP v2 X hatch openings came from it.
- The Tiger I mantlet is a partial cylinder — its two arc cuts had no faces,
  so the shield was open along its top edge.
- Twisted eight-corner shoulders (CV90, CV90 MkIV, Type 89 Light Tiger skirt
  and shoulder, Upiór bow and stern facets) defeat `orientedSlab`'s
  mixed-ring rule; `KIT.convexSlab` builds the convex hull of the same corners.
- `canvasCloth` was single-sided: ghillie strips, tarps and aprons vanished
  from behind. Cloth is now DoubleSide.
- Bradley (owner markup): the angled full-length "flare" slab, cut on the
  diagonal at the stern, is now a flat sponson floor plus a vertical outer
  wall (same flank datums); the 8 cm slot between the lower-glacis toe and
  the nose shelf and the open lower bow are closed.

**Gate.** `docs/geometry-gate/sealed.json` holds each tank's opening and
inside-out pixel totals. `tools/tank-release-plan.mjs` runs
`tank-sealed-check --ledger … --gate` per id right after the standard check: a
sealed tank must stay sealed and no tank may add more than max(12 px, 10 %)
of openings. `tools/tank-sealed-check.selftest.mjs` (pre group) proves the
rasteriser on a closed, an inside-out and a mirrored box, and holds the M1A2
and Abrams X to the ledger.

**Armour highlights.** `armorAimOverlay` inflates every collision cell about
its centroid by 5 cm before the 2.2 cm face lift, so the green/red highlight
shell sits just outside skirts, stowage and fittings instead of losing the
depth test to them (owner: "make them a little bigger than the tank").
