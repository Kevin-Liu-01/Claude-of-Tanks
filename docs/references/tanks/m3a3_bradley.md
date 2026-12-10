# M3A3 Bradley CFV (`m3a3_bradley`) — GROUND-UP REBUILD packet (§5.248 IFV wave)

## Current revision — 2026-10-04

The [October 6 lower-gun follow-up](m3a3-lower-gun-20261006.md) supersedes the
raised mantlet position and records the current physical checks and pending
visual/release validation.

Owner explicitly requested a new M3A3 turret base alongside the separate M6
Linebacker concept. The chassis, Ukrainian Bradley and existing M3 equipment
are preserved; the compact scout shell now has clipped shoulders, separate
cheeks and an open M242 elevation bay. See [the active batch packet](m6_linebacker.md)
for fresh tests and remaining checks. The owner’s roof follow-up adds a closed,
sloping plate between the front shoulders and rear roof, ending behind the
complete gun-elevation sweep. Current verification is recorded in
[the roof/resize packet](bradley-roof-linebacker-resize-20261004.md). Historical
qualification below is not a pass for this new geometry.

On 2026-10-04 the owner authorized publishing this turret while retaining the
failed comparison status. The registered reference remains a disassembled parts
kit (fresh gate minimum 0). This exception does not waive physical, anatomy,
closure, weapon or integration checks.


**Exact vehicle modeled:** M3A3 Bradley Cavalry Fighting Vehicle — the A3
digitized hull in the two-man SCOUT configuration: family tub + flare
slabs + spine/roof + two-slope glacis + nose shelf + bow face plate,
NO troop firing-port band, cargo hump + rear roof box, full-height rear
RAMP with door inset, segmented skirts + flat-panel appliqué INSIDE the
3.28 base width datum, A3 turret with the big ISU hood right-front, the
CIV independent viewer left-rear (the A3 recognition tell), raised TOW
twin-box LEFT on its elevating bracket, right stowage wing, mesh bustle
rack, twin whips, M242 + coax M240, 'C-30'.

## OWNERSHIP / ROUND STATE (2026-08-17, §5.248 IFV wave)
GROUND-UP REBUILD — replaces the buildBradley(P)-donor composition under
the same id. The m2a2_bradley GRADUATE lineage is the family GRAMMAR
donor only (construction vocabulary + measured family envelope); every
solid is authored fresh. Spec: full row in src/vehicles/afvFamily.ts;
builder `buildM3A3` in src/vehicles/profiles/afvFamily.ts. m2a2_bradley
resident hash byte-held (a41410ac).

## ORACLE STATE — `m3a3_bradley` (INSTRUMENT DEFECT — rest pose scattered)
the `m3a3_bradley_sipriv` model (LOCAL-ONLY
quarantine). **The rigged print does NOT assemble under static GLTF
load**: its rest pose is a disassembled parts kit (browser gate reads the
ref as a 3.37 x 1.59 clump — receipts: gate refExt rows + the run-1
fidelity grid, shots/ifv-wave/m3a3_bradley_geo.png; the vertex extract's
bind-pose AABBs show the same scatter: track runs at x 1.29..1.58 AND
x -0.12..0.17, parts piled around origin). Its clean turret/gun BONES are
real, but posing them needs a §E ORCHESTRATOR REPAIR (bake a posed copy).
**Curve/station components are capped at 0 by the defective instrument**
— dims (proc-only, vs published data) and floaters (proc-only) are the
honest measurable components until the repair lands: **dims 100,
floaters 100** at round close.

### Width-guard receipt
Runs 1-5 authored the skirts/appliqué to 3.38 over the 3.28 spec width —
the harness silently shrank the whole build ×0.97 (hullLengthM read 6.31,
heightM 3.09 pre/post mixes). Clamped to the published 3.28 base datum
(packet two-datum law, appliqué inside the band): dims 100.

## Corroborated dimensions (published)
| Measure | Value | Notes |
|---|---|---|
| Hull length | 6.55 m | overall = hull |
| Width | 3.28 m | BASE datum (m2a2 packet law) |
| Height | 2.98 m | turret sight-cluster datum (ISU brow/CIV authored to it) |
| Weight | 34.4 t | |

## Round history (§K flow)
- Family grammar from the m2a2 measured envelope; run-1 gate exposed the
  scattered ref (above) — photo-class discipline from there.
- Ladder: bow face plate (family bow-body anchor), width clamp, MG
  resize into the CIV z-band (p95 roof discipline), stern underside
  between-tracks correction.
- Honest residuals: all curve components await the §E posed-bake repair
  of the print; the build is delivered against published dims + family
  envelope + photos.

## Guards
m2a2_bradley GRADUATE geometry byte-held (hash a41410ac before/after);
no shared-file geometry edits — family-module rows only.

## CLOSE (×2 bit-identical, 2026-08-17)
  min 0 | curves/stations 0 (scattered-rig instrument cap) dims 100 floaters 100
Arc: dims 65.5 → 100 (width-guard clamp + bow face plate + MG p95
discipline); floaters 100 throughout. The curve floor is entirely the
defective instrument (rest-pose parts kit — receipts in the packet);
§E posed-bake repair is the unlock.
Geometry hash 17f88614 (60 meshes / 61359 verts).

## §E STOPPED — skinned-bounds hypothesis disproven; no framing defect
## exists (2026-08-17, §5.248 §E round; print PRISTINE sha a5a3a985…,
## reference-glb-loader UNTOUCHED)
The §5.269 instrument-finding-2 chain ("renders assembled; parts-kit read
was an AABB artifact; bounds ignore skinning; ref-side framing fix") fails
every fact-check against the real bytes:
1. The print has ZERO skins / zero SkinnedMeshes (231 plain mesh nodes
   under 65 bone-NAMED plain group nodes) — the claimed mechanism
   ("bounds ignore skinning") has nothing to act on.
2. Accessor min/max == real-vertex boxes EXACTLY (world box x 5.525 /
   y 3.781 / z 5.900) — no bounds lie of any kind.
3. The single animation ("M3a3 action", 5 channels) is articulation-only
   (turret yaw ~25°, gun/hatch pitches) and its frame-0 EQUALS the static
   TRS — no assembling pose exists anywhere in the file (1 scene, no
   exotic extensions).
4. The static scene is GENUINELY part-scattered: PCA spans 6.17 × 5.74 m
   (published 6.55 × 3.28), y to 3.72 (published 2.98), dual track runs
   (the packet's own receipt).
5. The gate frames it truthfully: refExt 3.412 × 1.591 == the width
   normalization of the scatter-wide box — instrument CORRECT on
   defective input.
VERDICT: there is no loader/gate framing fix to make (absent-param
byte-identity holds trivially — no code changed); a posed-bake cannot
source an assembled pose from these bytes. The curve-0 floor is the
PRINT's static parts-kit pose, now precisely characterized. The honest
row stands (min 0, dims 100, floaters 100). Any unlock requires a new
oracle drop or a hand-authored pose plan (owner/orchestrator ask).

## §5.269 FIX ROUND (critic 8.6, one fix from PASS, 2026-08-17)
ORDERED + DONE: the TOW launcher rebuilt at REAL DEPTH on the A3 elevating
bracket — wall root block, trunnion boss, cradle arm plate, full 0.42 ×
0.52 × 1.35 armored twin-tube box with side rib bands, proud muzzle faces
+ tube mouths, rear doors face (the round-1 thin-plate read is dead).
Instrument note per the coordinator: the print RENDERS ASSEMBLED — the
parts-kit verdict was an AABB artifact (bounds ignore skinning); the
ref-side framing fix stays with the coordinator; curve rows remain capped
until it lands. §B4 swept clean (lower bow between the lanes, skirt bins
outboard of the track pins, flaps outboard): track-clip 0/0/0 strict.
CLOSE (×2 bit-identical): min 0 (instrument cap) | dims 100 floaters 100 —
base-equal on every measurable component. Hash b0eb98a1.

## §5.306 OWNER ORDER — base reverted, wave equipment carried over (2026-08-17)
ORDER (verbatim): "revert our m3a3 bradley CFV except add the extra
equipment we added and detailing and armor".
DONE — HYBRID: the pre-§5.286 base returns from 2fc642fb^ (buildBradley
donor hull + the low welded A3 turret: buried ring collar, faceted shell,
gun-throat cheeks, twin crew stations, tapered left sight plinth, aft
bins + braces, spaced side armor course x1.73, smoke/radio, M3A3 decal;
in-builder seat (0.04, 1.895, -0.36) restored). The §5.286 wave's
additions were diff-enumerated and each seated at the old base's
stations:
- CARRIED (re-seated): TOW twin-box at real depth on the LEFT A3
  elevating bracket (root/trunnion boss/cradle arm/ribbed full-depth
  box/proud tube mouths/rear doors — the §5.269-fix item) — the whole
  cluster rides 0.14 inboard of its wave coordinates so the root buries
  at this shell's own 0.61..0.69 wall line; REPLACES the old right-hand
  pod + left electronics box (the wave corrected the TOW handedness).
- CARRIED: stowage wing RIGHT on the station the old TOW pod vacated.
  BUG FIXED in carry-over: the wave wrote the wing lid into the HULL
  bucket at turret coordinates (it landed buried inside the tub —
  latent); the lid now rides the turret it dresses (turretDark).
- CARRIED (re-seated): ISU hood + brow on the cheek/roof junction (base
  buried 0.15, wave reveal preserved; wave roof was 0.905 local, this
  shell's is ~0.556).
- CARRIED (station upgrade): CIV — the wave's rotating drum head replaces
  the old dual-aperture box on the base's tall left sight station; the
  tapered plinth stays, the pedestal grows (0.30x0.37x0.30) to hold the
  drum at the wave's own 2.99 world crown.
- CARRIED: deeper mesh bustle rack (w1.52 d0.50 h0.30 fill 0.80, wave
  seed 3610) + standoff plate, re-seated on the base bins; base braces
  keep returning the rails.
- CARRIED: coax M240 + muzzleBore + muzzle tip dot on the base gun plant
  (bore re-cut to the base's own len 2.42 / r 0.037).
- CARRIED (hull-side): A3 glacis appliqué panel + seam strips — seats on
  the donor's own upper glacis plane (same frustum line as the wave
  hull's).
- INHERITED, NOT DUPLICATED (donor already owns the station): cargo
  hatch hump, rear roof box, troop hatch seam, engine deck + grilles,
  driver hatch + periscopes, wire cutter, intake vent, stern light boxes
  on the bumperettes.
- NOT TRANSPLANTED (station conflict, documented): the wave's skirt-bin
  course + flat-panel armorTile rows (the base's spaced side armor +
  donor ODS skirts own the flank); the wave's ramp taillight/hinge-drum
  variants (donor stern furniture owns those stations).
SPEC: base-side dims block restored and TRUED to today's instrument
(silhouettes 6.71 / 6.70 / 3.61 / 3.05 — gate actuals on the hybrid;
the pre-wave declared 6.64/3.24 rows predate the §5.229 instrument);
published 6.55/3.61/3.73 restored. Armor mirror stays the wave's
m2a2-family datum (already the honest envelope for this donor hull;
turret band matches the restored turret's class).
GATE (×2 bit-identical, md5 3a1734ba6f1e01594596151c5a88b3f4): min 0 —
LAWFUL CAP (m3a3_bradley_sipriv print does not assemble: parts-kit pose,
§E posed-bake queued since §5.263; curves are ref-side capped) — live
rows: dims 100, floaters 100. HASH: b0eb98a1 (60/55389) -> 2c5ce78c (64
meshes / 83507 verts). GUARD m2a2_bradley byte-identical a41410ac —
family distinctness survives (donor hull shared, turret/kit distinct).
track-clip --exact: front 0 / rear 0. §B2 sweep: worst whole-view 1095px
= certified-donor class (untouched m2a2 guard: 1045px); turret-isolated
peaks are the mesh rack's own apertures (intended see-through lattice).
EVIDENCE: §5.254 pairs shots/m3a3-hybrid/before/ (at b0eb98a1) + after/
(at 2c5ce78c), probe-r1.

## SKIRT-SYMMETRY ROUND (OWNER ORDER, 2026-08-17 — uncommitted lane)
ORDER (verbatim): "make m3a3 bradley sideskirts symmetric and properly
attached to sides of tank" (rear-quarter garage screenshot: flanks
asymmetric, panels standing off the hull with daylight above).

BASELINE FACT (§5.254 BEFORE, shots/m3a3-skirts/before/): the donor base
is print-asymmetric BY LAW for the m2a2 guard — right flank = full-length
11-slab ODS course (face 1.6455, tops 1.10) under the 1.79 appliqué band;
left flank = ONE deep plate ending z +1.30 with the BOW THIRD showing
naked wheels/hull (proc_hero-frontleft), plus open daylight wedges between
skirt tops and the sponson flare (the detached read). The m2a2 lattice is
untouchable, so the fix is m3a3-LOCAL in buildM3A3 (the §5.316 hybrid's
documented unreconciled seam, now closed).

THE COURSE (both sides IDENTICAL, mirrored): 8 uniform panels per side
(cuts -2.97..+3.11 every 0.76, §C end caps), outer face +-1.652 (6.5 mm
proud of the donor ODS face — no coplanar fight), hem 0.62 = the donor's
own §B9 wheel line (wheels read under the hem, m2a2 parity), tops 1.42
stepping to 1.25 on the bow pair at the fender line (real A3 grammar);
dark hinge-line seams on every joint; raked MOUNTING APRON per side
closing the skirt-top-to-flare daylight (outer edge buried in the panel
tops at +-1.649, inner edge 1.50/1.565 landing on the right flare slope /
tucking under the left flare's 1.62 corner). Aprons split around each
flank's own tall gear, which closes its own band (right exhaust z
0.975..1.925; left stern bag box z -2.52..-1.98). CFV blank flanks hold —
no port holes either side (§5.286). All new content |x| >= 1.4425, clear
of the 1.395 shoe reach (§B4); the thin seams are killed by the widthM
plan filter and widthM stays turret-owned at 3.61.

RECEIPTS: hash 2c5ce78c -> 3aaa636d (64 meshes held, verts 83507 ->
89327 = the 30 new course pieces). Track-clip strict: front 123 / rear 0
band + shoe 0/19 — BYTE-IDENTICAL to pure HEAD in the clean-room worktree
(the 123 front offender is the §5.316 hybrid's pre-existing debt; the
skirt work adds ZERO offenders — all pieces outboard of the lanes).
Gate ×2 bit-identical: min 0 | hull 0 whole 0 turret 0 stations 0 dims
100 floaters 100 — the lawful cap and dims/floaters HOLD exactly at the
baseline row. CLEAN-ROOM GUARD PROOF (live tree carries foreign lanes'
WIP that drifts marder/bmp3/m2a2 hashes): worktree at HEAD da6bd042 +
ONLY this lane's two files reproduces EVERY briefed guard hash (marder1a3
59cb105c, bmp3 8d9d7aa3, m2a2_bradley a41410ac, bmpt_terminator2
1c7d8fbc, bmp3_rok 7456de28, upior_ifv 3f16cb9a, spz_puma 73ee54e0, bmp2
8da8b75a) — this lane moves only upior + m3a3.
EVIDENCE: §5.254 pairs shots/m3a3-skirts/before/ + after/ (9 views each).

### §5.349 LANDING ADDENDUM (2026-08-17, §5.355 closeout)
The skirt-symmetry course above was PROMOTED into the SHARED family
grammar (`bradleyFlankDressing`, modern3.ts — all three Bradley
playables) by the follow-up §5.349 owner order, gaining the §B2
donor-bow closure + hanger/bolt hardware at every joint, and LANDED at
**3635217c** (§5.354 absorb). m3a3-local §B2 fill landed with it: the
**ring-slit cap** (m3a3(a)) — the 3.4 cm x 0.60 m deck-to-cradle slit
over the engine raise ([y 2.041, z 0.77..1.37] world, opens at yaw),
closed by a hull-owned raise cap (1.98..2.035), 2 cm under the swept
gun-cradle floor. Receipts at HEAD 1c0ba018: sweep worst-view
y0-side-l **4216→3728** px (banked shots/bradley-b2/, reproduced
exactly); hash **3aaa636d → 9c545ac0** (65 meshes / 94181 verts — the
+1 mesh is the fleet-wide §5.354 equipment-split class); track-clip
strict front 123 / rear 0 + shoe 0/19 BYTE-IDENTICAL to the donor debt
(the 123-front class documented above). Gate row: still the LAWFUL CAP
(min 0 — the print does not assemble, §5.248/§5.306; dims/floaters 100
convention unchanged). Family §5.356 coupling: see the m2a2 packet —
the anatomy-pivot regression (fixed by the §5.361 landing, 394da5ed)
moved the family turrets, not this course.

## M2A2-FOUNDATION TURRET + BRAT ROUND (OWNER ORDER, 2026-08-17)

ORDER: significantly rebuild the M3A3 turret from the M2A2's stronger
two-man foundation, then add materially denser equipment, roof weapons,
side ERA and upper-glacis ERA without changing the Bradley suspension or
introducing a second track course.

PRIMARY FORM: the former narrow wedge hidden behind a 1.35 m TOW cabinet
is replaced by a broad ring, deep welded two-man shell, continuous faceted
cheeks, full-width roof foundation and backed bustle. The compacted
left-hand twin TOW pod retains its root, trunnion, cradle, two mouths and
rear door, but is now visibly carried by the turret wall. The right stowage
wing is supported by its own broad shoe. The M242 saddle is wider and fully
buried between the cheek continuations.

A3 IDENTITY / EQUIPMENT: retained and re-seated CIV drum and ISU hood;
two structural hatch/cupola stations; shielded commander M2 and loader
M240 on distinct forward arcs; four roof service bins; radio pair; four-
tube smoke banks; spare links; jerry cans; deep filled four-rail bustle
rack and diagonal bustle braces. Non-armor fittings use equipment/fitting
ownership and cannot expand the armor receipt. All upper equipment follows
the turret through the 90-degree yaw battery.

PROTECTION: real destructible ERA clusters now occupy two turret-cheek
rows, two turret-side rows, a three-course backed upper-glacis field and
two full-length side courses. The existing eight-panel spaced side armor
is the physical backing; skirts, hangers, wheels and smart course are
preserved. Mirrored front-fender bridge plates return the first cassette
bays into the roof and close the donor's narrow plan slots without entering
the animated track sweep.

VERIFICATION: 14-view yaw-0 visual battery plus yaw-90 hero/top ownership
checks; standard census `mg2+11d`; plan contiguity `0` enclosed cells;
duplicate course `1/1 PASS`; exact strict clipping `0/0 + 0/0` for M3A3
and the M2A2 guard. Combat anatomy is regenerated from the final geometry.
The absolute source-comparison row remains the packet's existing lawful
zero: its registered comparison GLB was removed from the runtime repository,
so forcing a fresh geometry gate returns the Vite HTML fallback to the model loader
and cannot produce a valid source score. That missing-oracle condition is
not treated as a procedural-geometry regression.

## 20-PERCENT TURRET HEIGHT CORRECTION (OWNER ORDER, 2026-08-17)

The complete M3A3 armored turret is shortened to `0.80` of its former height
about the unchanged ring datum. The welded shell, cheek continuations, roof,
cupolas, glazing, side beds and turret ERA scale as one structural assembly;
the M242 gun axis follows the same correction and remains buried in its
mantlet. Equipment keeps its authored proportions: TOW pod, CIV/ISU sights,
roof weapons, smoke banks, radios, service bins, bustle rack and stowage are
re-seated onto their corrected supports rather than vertically squashed.

## 268 — on the source-measured Bradley shell (2026-11-02)

The CFV keeps its A3 turret on the shared Bradley rebuilt to the owner's supplied model (m2a2_bradley.md, 268): the
measured hull, track and side armour; the A3 ring on the M2's datum (`profiles/bradleyScoutTurretShell.ts`
BRADLEY_SCOUT_TURRET_PIVOT, [−0.14, 2.06, −0.40], was [0.04, 1.895, −0.36]), its underside clear of the deck by 5.5 cm;
the TOW twin box on the turret's LEFT (+X) and the stowage wing on the right (they were mirrored); the M242 to the M2's
muzzle at world z 2.37 (2.42 → 1.99 m); the glacis ERA field re-seated on the measured glacis between the deck break and
the trim vane, inside the deck crown (`flush-glacis-carrier-and-era-r2`); the old engine-raise cap gone; a two-link
spare run on the nose shelf (the ERA field covers the shared course's glacis station). Spec fields: hw 1.64 → 1.70,
trkTop 0.95 → 1.16, roofY 1.90 → 2.06, turretPivot as above, barrelLenM 2.30 → 1.99. `fleetLauncherMuzzles.ts` m3a3
row x −0.91 → 0.91.

## 269 — the A3 turret redesigned (owner 2026-11-05: "redesign the m3a3 bradley turret")

The 268 turret was the scout shell squashed to 0.80 of its height: its roof stood 0.59 m over the ring and its M242
0.20 m under that roof, on a compact M3 shield; the blind A/B read the turret low and the 25 mm long. Both A3 sources and
the A2 source agree on a taller turret, so the A3 now stands on the family's measured A2 shell
(`profiles/bradleyA3Turret.ts` on `modern3.ts` `addBradleyTurretShell`, the turret structure the A3 kept):

| Measure | owner's low-poly M3A3 | Ukrainian M2A3 | built (A2 shell + A3 kit) |
|---|---|---|---|
| Roof over the deck | 0.69-0.76 m | 0.70 m | 0.77 m |
| Gun line under the roof | — | 0.31 m | 0.305 m |
| IBAS head (turret-local) | x 0.35..0.91, z 0.08..0.57, 0.26 m tall | x 0.29..0.77, z 0.03..0.47, 0.27 m | x 0.24..0.78, z 0.06..0.52, 0.34 m |
| CIV head | x −1.30..−0.71, z −1.40..−0.89, top 0.40 m over the roof | x −1.11..−0.72, z −0.94..−0.72, top 0.70 m | x −0.99..−0.57, z −1.13..−0.81, top 0.63 m |
| Gunner's hatch centre | 0.48, −0.31 | 0.45, −0.34 | 0.46, −0.34 |
| Bustle aft of the rear wall | — | 0.50 m | rack 0.46 m deep, 1.30 m wide |

Registration: each source scaled by its 6.55 m hull, front −Z and x mirrored into the game frame (+Z forward, +X the
vehicle's left), its turret-local frame taken about the shared ring (x −0.14, z −0.40). The low-poly print loads assembled
under three's the model loader in Node; its loose parts are spare TOW rounds and a launch tube modelled beside the hull. The
photographs in the research packet place the CIV on the right rear (behind the commander's hatch: rear three-quarter,
right side) and the IBAS with its two doors open at the left front (front-left three-quarter). The BRAT tiles hold the
spec's gameplay turret ERA zones (kept since §5.286); the 2004 Iraq head-on photograph shows boxes seated on the cheek
plates beside the gun, where the build seats them.

Built: the shared shell, M242 (A2 trunnion, gun line 2.525 m, muzzle at world z 2.37), stowed TOW launcher, right-wall
bin, smoke banks and commander's station; the A3's IBAS head (window under a brow, doors open), the CIV on a welded
plinth at the right rear corner (turntable, window body, armoured head whose brow overhangs the window), the gunner's
hatch beside the commander's, a deeper bustle rack, two whips. BRAT tiles: 2 x 2 on each cheek plate
(`m3a3_turret_cheek_R/L`), a column of two aft of the launcher on the left wall and two columns of two aft of the bin on
the right (`m3a3_turret_side_R/L`). The hull is unchanged (the M6's hull-gear preservation rows hold).

Spec (m3a3_bradley only; m6_linebacker's spec JSON is byte-identical): gunPivot [−0.06, 0.392, 0.78] → [−0.06, 0.465,
0.60]; barrelLenM 1.99 → 2.17 (same muzzle); tw 0.85 → 0.98, tFrontZ 1.00 → 1.15, tRearZ −1.10 → −1.20, tH 0.90 → 0.77;
gunPitchByYawDeg re-measured (tools/gun-depression-sweep.mjs: no mount conflict, full −9 to 158, the aft stop −7.4 to
−7.8 from 161, was −5 from 159 with front dips to −7.9); `fleetLauncherMuzzles.ts` takes the shared Bradley row. The 268
scout shell (`bradleyScoutTurretShell.ts`) and the compact M3 gun mount (`m3BradleyGunMount.ts` and its receipt) left
with that turret.

## 269, second order — the special M3A3 (owner 2026-11-05)

Owner (verbatim): "make the m3a3 special by having a munch of extra optics tech and a launcher aonn its other sdie and a
bunch of extra boxes". All on `profiles/bradleyA3Turret.ts`, turret-local:

- A second twin TOW launcher on the right wall: the family's launcher (`modern3.ts` `addBradleyTowLauncher(P, -1)`, a new
  `side` argument defaulting to the left) mirrored about the shell's centre plane (`BRADLEY_TOW_MIRROR_X`, x −0.07), so it
  stands 7 cm off the right wall as the left stands off the left; it replaces the right-wall stowage bin. It fires:
  `fleetLauncherMuzzles.ts` lists four mouths (the left pair, then (−1.245, 0.68/0.38, 0.60)), TOW `launcherTubes`
  2 → 4; the ten rounds carried are unchanged.
- Optics: a long-range scout sensor head (LRAS3 pattern) on a post and yoke over its electronics box behind the gunner's
  hatch (head x −0.08..0.38, z −1.06..−0.78, 0.33..0.55 m over the roof): thermal, TV and laser-rangefinder windows of
  armoured glass in dark bezels under 5 cm lens hoods, looking over the IBAS head. Four situational-awareness camera pods,
  each with a laser-warning receiver dome on its crown: on the cheeks' outer faces (z 0.72, 0.64 m, facing 60° out from
  ahead) and on posts at the rear roof corners (facing aft and out), the rear pair cabled along the roof into the
  sensor's box. The IBAS head, the viewer and their views are untouched.
- Boxes: a welded bustle box across the rear wall (x −0.66..0.52, 0.27..0.55 m, 0.47 m deep) with lid seams and latches,
  armoured electronics boxes with doors at its ends over the chine, the open rack on its lid (empty: the decor layer
  carries the crew's loose kit), and the electronics box under the sensor.
- BRAT: the right wall's tiles move aft of the new launcher, a column of two as on the left.

The traversing turret keeps 47 mm over the hull at its closest, as the M2A2's shell does (`.qa-dev` overhang probe:
every turret vertex beyond 0.95 m of the ring axis, 360 yaws).

## 270 — what the fidelity 48.6 and the gate's 0s measure (2026-11-06)

Main, 2026-11-06: "m3a3 fidelity 48.6: read what it's measured against." Verdict: a **broken registration**, not a
geometry gap. The 08-17 note above ("the rigged print does NOT assemble ... a disassembled parts kit") misread it: the
print (sha256 a5a3a985…, the owner's `low_poly_m3a3_bradley` model) loads assembled, turret `bone11_169` (73 meshes) and gun
`bone28_163` in place. Three loose subtrees lie on the ground beside the hull, two spare TOW rounds and a launch tube
(`bone52_278`, `bone63_296`, `bone61_298`, raw x 2.13..3.68 against the hull's −1.84..1.22). The loader registers every
uncertified print on the spec's published width over the WHOLE file (`tools/reference-glb-loader.ts` (deleted 2026-12-09)
`normalizeReferenceWidth`): 3.61 / 5.525 raw = ×0.653 where the vehicle alone gives ×1.179, so the gate compares the build
with a Bradley 3.91 m long and 1.75 m tall (its own record's `referenceDimensions` / `referenceBodyExtent`, run
2026-11-06 at 2c1c5f8198 + this lane's registry commit). Every curve is 0; fidelity 48.6 (H40 T38 G100 R63). The base
ledger's 0s (11-04, before the 269 turret redesign) are the same defect.

With those three subtrees set aside (lane experiment, nothing registered: the print re-exported untextured with its
hierarchy, `~/cot-lanes/abrams-bradley-268-evidence/r270/R/m3a3clean.mjs`, sha256 0f92442e…), the same page scores
**88.4 (H91 T77 G100 R84)**, the class of the M3A2 against its print (89.4, T78). Silhouette IoU (Node raster, the
loader's width fit; `r270/R/m3a3reg.mjs`): side 0.27 → 0.79, top 0.32 → 0.96, front 0.21 → 0.78. What remains: the
low-poly print's hull sits about 0.14 m lower with a shorter glacis than the family hull measured from the 42manako
print, and the turret carries the owner's 2026-11-05 additions the print does not (the right-hand TOW launcher, the
LRAS3-pattern head, the camera pods, the bustle box), with the 25 mm line about 0.15 m higher than the print's.

Main ruled the same day: "Register and pin the cleaned sipriv print (sha 0f92442e) through the oracle-repair route: a
BUILD-STANDARD section E excision ... Leave the shared loader as it is." Registered: the `m3a3_bradley_sipriv_excised` model
(sha256 0f92442e…, pinned in `tools/oracle-pins.mjs` (deleted 2026-12-09); built byte-idempotently by `tools/oracle-excision.mjs` (deleted 2026-12-09) from the
recipe `docs/references/oracle-excisions/m3a3_bradley_sipriv_excised.json` (deleted 2026-12-09), its provenance row: the pristine source's
hash, the three removed nodes and why). Same turret and gun nodes and yaw. Scores against it (2026-11-06):
procedural-fidelity 88.4 (H91 T77 G100 R84); geometry gate 0/90 — hull 55.3, whole 25.0, turret 11.9 (side 51.8, plan
11.9), stations 47.1, dims 0, floaters 100. Dims is the build against the spec's silhouette rows, not the print: the 269
turret stands 3.41 m to its body top against `silhouetteHeightM` 3.05 (11.8 % over). `tools/oracle-width-audit.mjs` (deleted 2026-12-09) is
the class detector (whole-file width against the body's, read-only); the pristine print reads 80.4 % wider than its body.

270, the same day: the gate's turret rows and the dims row.
- The 0.79 m in the turret plan row's `reg` is not a sideways turret offset. The plan view's columns run across x and its
  band along z, so the row's `dy` (−0.788) is fore-aft, and it is the HULL registration the turret rows are pinned to:
  the print stands 0.78 m forward of the build in world (its origin sits 0.66 raw behind its hull centre, ×1.179 after
  the yaw), and the hull curves' midpoints remove that (the side row's `dAlong` −0.807 is the same shift). Rebuilt in
  Node from the gate's own transforms (`r270/R/planoverlay.mjs`: plan registration 0.330 / 0.788 against the record's
  0.340 / −0.788, the sign the camera's), overlay `r270/R/m3a3-plan-overlay-gate.png`: after it the two turrets overlap;
  the build's ring stands 0.14 m to the right (the family ring, x −0.14) and its turret ends 0.37 m short of the print's
  rear rack, and the right-hand TOW launcher stands alone at x −1.3.
- `silhouetteHeightM` 3.05 → 3.41 (`afvFamily.ts`; Main: "The spec describes what we build"): the gate's heightM row
  measures the build from body top 3.4098 to roof-fittings top 3.4177, so 3.41 reads 0 %. Gate after it: min 11.9/90 —
  hull 55.3, whole 25.0, turret 11.9, stations 47.1, dims 78.4 (hull length 6.529 against 6.71, 2.7 %; overall 6.565
  against 6.70, 2.0 %), floaters 100; fidelity 88.4 unchanged.
- The rear rack (Main 2026-11-06: "first check M3A3 photos, with dated sources, for the rear rack's length ... If the photos
  show our length is right, leave it and name it"): left as built. In the two side-on photographs with the gun forward
  (Commons Defense.gov 041117-F-2034C-030 and -033, M3A3s of C/1-4 CAV, 2004-11-17) the turret's rear-most point stands
  1.77 m and 1.66-1.75 m from the hull's rear (pixel ratios against the 6.618 m hull extreme); the build's rear wall
  stands 1.75 m from it and its 269 bustle box and rack (0.465 m deep) end at 1.28 m. The print's wall stands at 1.44 m and
  its 0.40 m rack ends at 1.04 m: its turret sits about 0.3 m further aft on its hull than the photographed vehicles, so
  the 0.37 m in the gate's plan overlay is the print's turret placement (with the width fit's 6 % oversize), not a short
  rack. Named: the M3A3 print's turret placement, a policy red beside the ring (a) and the right TOW (c). Evidence:
  `~/cot-lanes/abrams-bradley-268-evidence/research/m3a3_bradley/` (notes.md, sources.md, photos-270/).

