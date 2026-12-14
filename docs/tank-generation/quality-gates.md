# Quality gates and evidence

The bar is recognizable, measured, coherent procedural geometry at the
AbramsX, Challenger 2 and Leclerc exemplar level—not decoration count or a
flattering average. No outside 3D model is in the repository, and no check
scores a build against one (owner, 2026-11-12; the model files and the tools
that measured against them were removed on 2026-12-09). The
[build standard](../BUILD-STANDARD.md) owns the detailed laws; its §A lists
what holds a build now. Use the [tool map](tool-map.md) to check actual
current coverage.

## Acceptance matrix

Every row is checked against the build itself, its records and the game's
rules. `npm run tank:release:check -- --ids=<id>` composes the machine-checked
rows; the visual review is an independent reviewer's.

| Gate | Required evidence / failure condition |
| --- | --- |
| Scope and target | Exact IDs, the approved target (a concept design record, a photo packet, or the owner's stated configuration) and explicit ownership. A missing record is unavailable evidence, never a pass. |
| Gross proportions | Measured hull/turret/gun/gear datums plus front, both sides, rear and top. Wrong-family form or turret proportions fail before details. |
| Dimensions | The spec's published dimensions are the build's datum. Record any conflict between published sources instead of picking the flattering one. |
| Independent visual review | Same revision and official 14-view board; **≥9/10 on every required view**. Native materials and actual Gallery inspection, not silhouette-only or builder self-rating. |
| Structural closure and real air | Closed actual hull/turret volumes, no accidental inward/missing faces or floating plates; preserve real recesses, suspension air and open mechanisms. Approved openings only as listed in `tools/approved-openings.mjs`; retain raw continuity failures pending adjudication. |
| Articulation and attachment | Yaw 0/90/180 and gun elevation/depression, with actual bracket/surface contact, correctly moving instanced equipment and no stranded/dangling furniture. Parenting alone is insufficient. |
| Running gear | One suspension-owned wheel set and one smart-shoe course; both high/low checks; strict band and visible-shoe overlaps **0**. Correct wrap tangency and end-wheel positions, no static duplicate geometry. |
| Fleet style/mechanics | Actual bilateral return rollers; original-fleet-style track thickness with fresh envelope checks; closed lower chassis and connected shoulders/skirts; reusable quality-aware wheel/fitting primitives. Track per-ID coverage under the [urgent fleet pass](fleet-style-performance-priority.md). |
| Material roles | Camouflaged painted bodywork without accidental default surfaces; deliberate separate accessory, cloth, bag, glass, rubber and mechanism materials. Native high/low views, not bucket names alone. |
| Construction and switching cost | Frozen per-class/detail budgets; stored versus instanced/rendered triangle counts; build/draw/memory costs; actual cold, warm and rapid-switch latency/frame-gap evidence plus established resource/convergence gates. Node build time alone is not a browser pass. |
| Weapon assemblies | Mantlet seated, barrel/coax/receiver frames coherent, circular or vehicle-correct sections, real muzzle bore and correctly directed taper. Roof weapon is an actual weapon, not a marker-only census escape. |
| Damage and combat anatomy | Live/spent/reset ERA, permanent backing, fitted main and auxiliary armor, gun-owner armor, real plate-edge/gap shot tests, modules/crew and regenerated anatomy freshness. |
| Presentation and preservation | Exact lazy ID, no external mesh load, correct asset images/centering, markings/paint ownership, originals' high/low hashes and unrelated records unchanged. |
| Release | Composed release stages pass, plus typecheck, public build and attribution. Record all commands, exits, tree identity and artifacts; do not collapse partial runs into a clean full test claim. A lane-mode run (`--lane`) has NOT RUN `npm test` or the private build; the integrator mode runs both, and the release gate runs every receipt and `npm run build`. |

## Measure honestly

Each result records the exact tree and geometry fingerprint it measured, and a
repeated run measures the same inputs. Do not:

- Hide inconvenient geometry under a shadow/proxy name to remove it from a
  check.
- Add filler faces or marker-only weapons for a census rather than the actual
  vehicle.
- Hand-edit a generated ledger, relax a threshold, relabel an unrun check, or
  certify missing data as a vacuous pass.

Ordinary sampling/AA limits can be diagnosed. Report the raw result, location,
uncertainty and proposed correction. A tested measurement bug fix must
preserve unaffected controls and cannot be a one-ID favorable exception.

Matching a bounding box does not match a two-stage brow, a sight recess, a
wheel dish or a sloping underside. Angle claims cite measured segment deltas
and uncertainty; roundness claims cite radius/span/residual plus actual
visible faceting. DoubleSide masks may hide reversed slabs that disappear in
the player's FrontSide renderer. AABB parenting checks may miss merged or
instanced content. Projected island checks can miss a part that overlaps in
projection but floats in depth. Therefore silhouettes, normal-material views,
world/local probes, physical contact checks and pose sweeps are
complementary, not substitutes.

## Negative-space adjudication

For each flagged opening, record:

1. The exact view and bounded region.
2. Whether it is accidental missing armor, an inward face, a real optical
   recess with a back wall, or an open mechanism/channel.
3. A cross-section/ray and both-angle image proving its depth and ownership.
4. The raw tool output and the disposition, separately.

Close accidental openings with the vehicle's own metal geometry. Keep real
window mouths, baskets, slats, ring clearance and running-gear air. If the
contiguity check rejects real air, record **FAIL** with the evidence and seek
a reviewed checker or target decision. Never add a broad hidden belly slab to
appease the census.

An owner-approved opening is listed per id, by cell or bound, in
`tools/approved-openings.mjs` (the Warrior standoff gaps, the AFT-10 rear
ventilation slots, the Arietes' rear coupler and the Barak's rear bay); the
raw failures stay recorded apart from their disposition, and every unexpected
opening still fails. The listing does not waive silhouette, physical
attachment, material or performance checks. See the dated decision in
[BUILD-STANDARD](../BUILD-STANDARD.md#supplied-fleet-decisions-2026-09-18).

## Physical and gameplay adversarial checks

The track audit's 2 cm voxel overlap is conservative. In strict exact mode a
reported overlap may be classified as separated only with a complete generic
closed-solid proof: valid oriented manifold components, no candidate triangle
intersecting any conservatively expanded band-triangle box, and a vertex
outside the opposing component's bounds in both directions for every component
pair. The latter rejects either solid containing the other. Keep raw counts
and proof metadata; unsupported or ambiguous geometry retains the failure.
Do not shrink a correctly measured part merely to change voxel rounding.
Touching, intrusion, containment and malformed-stock negatives are mandatory
for this refinement. The moving-shoe check remains independent.

- Rotate equipment and turret through non-neutral poses. Check front/rear
  contact at the local roof height, not a global peak datum.
- Scroll the tracks and test wheel/suspension motion. End-wheel moves change
  tangent paths and shoe envelopes even when road wheels stay fixed.
- Spend every ERA cluster, not one convenient panel; verify underlying solids,
  shot faces and markings, then reset.
- Shoot finite rays at plate interiors, just outside edges and through true
  negative spaces. Test main **and auxiliary** protection, with correct owner
  transforms and no duplicate charge through nested copies of one layer.
- Verify generated marks on real permanent surfaces in both LODs. A geometry
  preservation test may isolate genuine generated markings, but may not skip
  arbitrary meshes by a broad name match.
- Include unaffected production controls. Helper changes need byte-identical
  defaults or a separately authorized, fully recertified affected set.

## Independent critic contract

The reviewer receives the target, the candidate revision, the full required
view list and known uncertainties—not an order to reach a desired score. They
inspect each image, mark missing views NOT RUN, report the weakest view and
identify exact failed features. Do not award a 9+ score because the model
looks more detailed than an earlier poor draft. Diagnostic crops are not
official evidence.

## Evidence record and invalidation

Each run records ID set, tree/geometry hash, command and arguments,
tool revision, config paths, start/end, exit code, output files, per-gate
status and unresolved issues. Retain concise durable summaries and regeneration
recipes; bulk local captures can stay ignored, but missing artifacts must be
reported when another agent resumes.

| Change after a pass | What must be reconsidered |
| --- | --- |
| Geometry/datum/scale | Geometry ledgers, visual review, contact/track/armor tests, anatomy, markings, assets and release |
| Materials/equipment parenting | Native visual review and relevant masks/framing; contact/ownership, markings, assets; camo rebucketing may alter pixels |
| Combat armor only | Shot/owner/ERA/module tests and anatomy/release; prove native geometry remains unchanged |
| Rebase/integration | Relevant fresh tests and generated freshness |

Do not use a chain of successful test prefixes as “npm test passed.” A stopped
composed release has passed earlier stages and NOT RUN later stages. Diagnose
the first failure, then rerun the required complete qualification after fixes.
Record interrupted runs as interrupted even if they contain useful successes.

## Qualification versus publication

`implemented`, `qualified`, and `published` are independent facts. A tank can be
implemented and published but unqualified. The 23-model batch at `099edfa49`
is the historical explicit-as-is example: seven retained strict failures,
not a new permissive standard. See [case studies](case-studies.md).

Default: do not publish failing or partially verified work. If the owner grants
an explicit scoped exception, record who approved which exact batch/failures,
what remains excluded, and the post-rebase compatibility checks. Preserve failed
statuses and raw receipts. Do not infer a waiver from “continue,” a past push,
or a broad quality request. Never transfer an exception to separate WIP.
