# Project and Asset Attribution

## Project authorship

**Claude of Tanks was created, designed, and directed by Kevin B. Liu.**
Claude and Codex were development tools, not co-authors or copyright holders.
Unless a row below, an embedded notice, or a license record identifies another
author, every original repository file and asset is Copyright © 2026 Kevin B.
Liu. First-party material is covered by the root MIT License unless
[`LICENSE-POLICY.md`](../LICENSE-POLICY.md) identifies it as proprietary
Reserved Content. Reserved Content includes procedural vehicle and battlefield
source, fleet and map data, generated game assets, capture recipes, authored
media, and first-party branding.

Every selectable runtime vehicle model is original procedural geometry created
by Kevin B. Liu. Downloaded vehicle models are quarantined comparison/research
inputs, never playable geometry, and retain the attribution recorded below.

Third-party exceptions take precedence over the repository-wide Kevin B. Liu
notice. Neither project license relicenses third-party fonts, marks, shader
code, reference models, props, or other sourced work. See [`NOTICE.md`](../NOTICE.md)
for the concise repository coverage rule.

Every downloaded asset committed to this repo is recorded here (name, author,
source, license, file path). Runtime stays fully self-contained: all files are
served locally from `public/`, no CDN or network fetches in game code.

| Asset | Author | Source | License | Files |
|---|---|---|---|---|
| Chakra Petch Medium / SemiBold / Bold (500/600/700), the DISPLAY face (the UI type package, release 230; owner UI rules 2026-10-17). Google Fonts' own latin-subset WOFF2 files of google/fonts `ofl/chakrapetch` v1.000 (fonts.gstatic.com/s/chakrapetch/v13), byte for byte; only the file names were changed. No Reserved Font Name. | Cadson Demak (The Chakra Petch Project Authors, https://github.com/m4rc1e/Chakra-Petch) | https://fonts.google.com/specimen/Chakra+Petch / https://github.com/google/fonts/tree/main/ofl/chakrapetch | SIL Open Font License 1.1 (`public/fonts/chakra-petch/OFL.txt`, from google/fonts) | `public/fonts/chakra-petch/ChakraPetch-{Medium,SemiBold,Bold}-Latin.woff2` (sha-256 pinned in `src/ui/typeFaces.ts`) |
| IBM Plex Sans Regular / Medium / SemiBold (400/500/600), the BODY face (the UI type package, release 230; owner ruling 2026-10-17). The split Latin1 WOFF2 files of the IBM/plex release `@ibm/plex-sans@1.1.0` (`fonts/split/woff2`), byte for byte and under IBM's own file names: Plex carries the Reserved Font Name "Plex", so the files are never re-subset or modified here. | IBM Corp. (Mike Abbink with Bold Monday) | https://github.com/IBM/plex/releases/tag/%40ibm%2Fplex-sans%401.1.0 | SIL Open Font License 1.1, Reserved Font Name "Plex" (`public/fonts/ibm-plex-sans/OFL.txt`, the release's LICENSE.txt) | `public/fonts/ibm-plex-sans/IBMPlexSans-{Regular,Medium,SemiBold}-Latin1.woff2` (sha-256 pinned in `src/ui/typeFaces.ts`) |
| IBM Plex Mono Regular / Medium (400/500), the DATA face for readouts (the `.num` class; the UI type package, release 230; owner ruling 2026-10-17). The split Latin1 WOFF2 files of the IBM/plex release `@ibm/plex-mono@2.5.0` (`fonts/split/woff2`), byte for byte and under IBM's own file names (Reserved Font Name "Plex"; never modified here). | IBM Corp. (Mike Abbink with Bold Monday) | https://github.com/IBM/plex/releases/tag/%40ibm%2Fplex-mono%402.5.0 | SIL Open Font License 1.1, Reserved Font Name "Plex" (`public/fonts/ibm-plex-mono/OFL.txt`, the release's LICENSE.txt) | `public/fonts/ibm-plex-mono/IBMPlexMono-{Regular,Medium}-Latin1.woff2` (sha-256 pinned in `src/ui/typeFaces.ts`) |
| Cot Symbols Medium / Bold, the MARKS face (the UI type package, release 230): ← ↑ → ↓ ≤ ≥ ∞, the arrows and math marks the Latin subsets above lack, so the shell's key chips, hints and HUD marks never fall to Arial. A derivative of Chakra Petch (OFL 1.1, no Reserved Font Name), drawn from the shipped Chakra Petch Medium and Bold outlines by `tools/type/cot-symbols.py` (fontTools; rebuilds byte for byte): Chakra Petch's own arrowup/arrowdown, the horizontal pair turned from them, ≤ ≥ in its '<' build over its bar, ∞ as two of its 'o' rings fused; and (release 265) Chakra Petch's own Ł ł Ż ż for the display voice's Polish names (PT-84 Orzeł, Żbik, Sokół), which its Latin subsets can neither carry nor compose: ł and Ł its outlines, ż and Ż the shipped z and Z with its uni0307 at its own offsets, recorded from the full Chakra Petch v1.000 (Google Fonts' ofl/chakrapetch, whose l L z Z equal the shipped subsets') in `tools/type/chakra-latin-ext.json`. Its own family name; unicode-range limits its download to pages that print a mark or one of those letters. | Kevin B. Liu (modifications) over Cadson Demak (The Chakra Petch Project Authors) | first-party, derived from `public/fonts/chakra-petch/` (see the Chakra Petch row) | SIL Open Font License 1.1 (`public/fonts/cot-symbols/OFL.txt`, carrying both copyright lines) | `public/fonts/cot-symbols/CotSymbols-{Medium,Bold}.woff2` (sha-256 pinned in `src/ui/typeFaces.ts`) |
| Cot Accents Regular / Medium / SemiBold, the ACCENTS face (the UI type package, release 230): ā ē ī ō ū, ć ń ś ź and their capitals, the accented letters the IBM Plex Sans Latin1 subsets lack, so tank names such as Type 90 Kyū-maru, Raijū, Type 96-80 Fēng and T-72 Ryś never fall to Arial inside Plex text. An OFL 1.1 Modified Version of IBM Plex Sans under its own family name (it does not use the Reserved Font Name "Plex"), assembled from the shipped IBM Plex Sans Regular, Medium and SemiBold base letters and spacing accents by `tools/type/cot-accents.py` (fontTools; rebuilds byte for byte), each accent at the offset Plex's own Latin1 composites use. Release 265 adds ł Ł ż Ż (PT-84 Orzeł, Żbik, Sokół): the Latin1 subsets carry no lslash and no dotaccent, so ł and Ł are the full IBM Plex Sans 3.201's own outlines and ż and Ż the shipped z and Z with its dotaccent / dotaccent.case at its own composite offsets (the full font's l L z Z share the shipped subsets' outline boxes), recorded in `tools/type/plex-latin-ext.json`. Its unicode-range limits its download to pages that print one of those letters. | Kevin B. Liu (modifications) over IBM Corp. (Mike Abbink, Bold Monday) | first-party, derived from `public/fonts/ibm-plex-sans/` (see the IBM Plex Sans row) | SIL Open Font License 1.1 (`public/fonts/cot-accents/OFL.txt`, carrying IBM's copyright line with the Reserved Font Name and the modifications line) | `public/fonts/cot-accents/CotAccents-{Regular,Medium,SemiBold}.woff2` (sha-256 pinned in `src/ui/typeFaces.ts`) |
| Glacis 1.100 (Bold), unmodified: the `glacis.js` outline module, the font's outlines as JavaScript (Princeton-Powerlifting commit 64cd265103, `pnpm font`; module sha256 `f1e65de08e42aba0ba4e6593cb15a170b927c21e4b64c30708877b5ae3fed140`). The markings baked onto the tanks: hull numbers, serials, tactical numbers, stencils, plates and bridge-class discs, in its stylistic set 1 (a closed 4 and a pointed A) (DECISIONS 2026-11-03; owner 2026-11-04: Glacis is for the tanks only, never the HUD, so no font file ships). | Kevin Liu | https://powerlifting.kevinliu.studio/brand | SIL Open Font License 1.1 (`public/fonts/glacis/OFL.txt`) | `src/ui/glacis.js`, `public/fonts/glacis/OFL.txt` |
| ABC Monument Grotesk (Regular/Medium/Bold) — RETIRED for release 230 (the UI type package; owner ruling 2026-10-17). The UI face of fonts r4 (2026-08-04) until the owner replaced it with Chakra Petch and IBM Plex: the shipped files name themselves Dinamo's "Unlicensed Trial" builds (version "2.000;Unlicensed Trial"). They are no longer in this repository's tree: nothing in the product loads them, and the media-r5 films cut with them re-render only from a local archive named by `COT_RETIRED_FONTS_DIR` (`tools/media-r5/films/restore.mjs`). Earlier commits still contain them; never copy them into new work. | Dinamo Typefaces | https://abcdinamo.com/typefaces/monument-grotesk | Commercial (Dinamo EULA); all rights reserved by Dinamo; not covered by the licenses in this file. | none (removed from the tree) |
| Inter variable font v4.1 — RETIRED from the live UI (fonts r4 swap to ABC Monument Grotesk, 2026-08-04, itself retired for Chakra Petch and IBM Plex on 2026-10-17; previously the UI face per the r3 owner-directed swap from Archivo, which had replaced the unobtainable Klim "Die Grotesk"). InterVariable.woff2 itself is removed from public/; Inter survives ONLY as the two ~1.5 KB wordmark subsets embedded in the brand lockups (see the brand row below), so the OFL license file stays committed. | Rasmus Andersson (The Inter Project Authors) | https://rsms.me/inter/ (release: https://github.com/rsms/inter/releases/tag/v4.1) | SIL Open Font License 1.1 | license: `public/fonts/inter/OFL.txt` (font file removed from `public/`; subsets embedded in `public/brand/logo-full.svg` + `logo-full-metal.svg`; garage r9 restored the unmodified v4.1 file as a build-time input at `tools/fonts/InterVariable.woff2`, used only by `tools/generate-garage-display-atlas.mjs` to set the Garage nameboards, numerals, plates and stencils, never served) |

## Embedded open-source shader code

| Software | Author | Source | License | Files |
|---|---|---|---|---|
| FidelityFX Super Resolution 1 spatial upscaler (EASU + RCAS), adapted to Three.js `ShaderMaterial`/`EffectComposer` conventions. | Advanced Micro Devices, Inc. | https://github.com/GPUOpen-Effects/FidelityFX-FSR | MIT | `src/engine/post.ts` (copyright and MIT notice retained inline) |

## Generated runtime declarations

| Software | Author | Source | License | Files |
|---|---|---|---|---|
| Cloudflare Workers runtime declarations, generated locally by `wrangler types` inside each Worker's `typecheck` and `test` scripts and gitignored since 2026-10-01 (no copy is tracked; the signaling Worker left the tree on 2026-09-29). Embedded upstream notices stay in each generated file. | Cloudflare and Microsoft Corporation | https://github.com/cloudflare/workerd/tree/main/types / https://developers.cloudflare.com/workers/wrangler/commands/#types | Apache License 2.0; copy at `LICENSES/Apache-2.0.txt` | `cloudflare/rooms/worker-configuration.d.ts`, `cloudflare/telemetry/worker-configuration.d.ts` (generated, untracked) |

This third-party license applies to the generated declarations, not to the
project's first-party code or Reserved Content.

## Open-source UI assets

| Asset | Author | Source | License | Files |
|---|---|---|---|---|
| National and territory flags (selective 4x3 SVG imports; the build includes only roster nations rather than the complete catalog). | Panayiotis Lipiridis and flag-icons contributors | https://flagicons.lipis.dev/ / https://github.com/lipis/flag-icons | MIT | npm package `flag-icons`; mapping/render adapter in `src/ui/{flagCodes,flags}.js`; the tank hero cards' waving-cloth flag layers `public/icons/hero/flag-<code>-{480,960}.avif` and `flag-<code>-480.webp` are derived renders of these SVGs (cloth shading by `tools/hero-cards-compose.mjs`), under the same MIT notice |
| Three.js logo mark (official icon geometry, presented in the landing-page engine credit through a CSS color mask). | three.js authors | https://github.com/mrdoob/three.js/blob/072dcccba979a47a44a44769c051793ebe800d67/files/icon.svg | MIT | `public/brand/threejs-mark.svg` |
| General Translation symbol (owner-supplied 487-unit SVG, 12 November 2026; drawn inline in currentColor in the Garage language credit and the public footer credit, and painted by the optional GT camo). | General Translation, Inc. | Supplied by the owner (`Symbol.svg`); retained byte for byte as `docs/references/brand-assets/gt-symbol.svg`, SHA-256 `855a421a9a5288d7e2b4275ebafcb57fb5d25a8b59b69cb6ef57d4409941b665`. | General Translation trademark/branding; not covered by the project license. | `src/ui/gtSymbol.ts`, `src/vehicles/brandCamoMarks.ts` (`GT_BRAND_PATH`) |

## Brand / logo set (public/brand/) — added 2026-07-31

The game logo is the tank mark (the owner's pick, 2026-10-24; the only mark since 2026-11-18): a hand-authored
original flat-vector side view of a low modern tank advancing to the right, with the **Claude Code mascot** standing
in the commander's hatch in a tanker helmet and goggles, and a pennant on the mast. `src/ui/brandMark.ts` draws it and
`tools/brand-marks.mjs` writes every master and raster in `public/brand/` from it. The earlier crests (v1 steel-blue,
v2 roundel, v3 shield, v5 crest) and the commander bust are retired and deleted; git history keeps them.
Only the mascot glyph is a sourced asset; everything else in `public/brand/`
is first-party:

| Asset | Author | Source | License | Files |
|---|---|---|---|---|
| Claude Code mascot icon (pristine 24×24 path; `color.svg` and `default.svg` on the source CDN are byte-identical, fill `#D97757`). Used verbatim inside the brand marks via `translate(...) scale(...)` with the legs clipped below the hatch ring — the glyph geometry itself is unmodified; the helmet/goggles are drawn as separate first-party shapes layered on top. | Anthropic (Claude Code branding; icon page curated by theSVG) | https://thesvg.org/icon/claude-code (file: https://cdn.jsdelivr.net/gh/glincker/thesvg@main/public/icons/claude-code/color.svg) | Anthropic trademark/branding, © Anthropic. Not covered by either project license; no endorsement is implied and no reuse permission is granted. Any use must comply with Anthropic's then-current trademark and brand terms. | pristine source: `public/brand/claude-code-source.svg`; since 2026-10-24 (the owner's pick, the commander mark) it is the commander of the game's identity, held verbatim in `src/ui/brandMark.ts` (COMMANDER_GLYPH) and animated in place by `src/ui/brandMarkMotion.ts`, and `tools/brand-marks.mjs` writes it into every master of `public/brand/` (`mark*.svg`, `favicon*.svg`, `app-icon.svg`, `maskable.svg`, `social-avatar.svg`, `lockup*.svg`, `title-card.svg`, `og-logo.svg`, `mark-motion.svg`) and their rasters (`favicon-*.png`, `favicon.ico`, `/favicon.ico`, `apple-touch-icon.png`, `icon-*.png`, `maskable-*.png`, `mstile-*.png`, `app-icons/ios/*`, `app-icons/macos/*`, `social-avatar-400.png`, `mark-*.png`, `lockup-*.png`, `og-logo.png`), `tools/brand-motion-export.mjs` into `public/brand/motion/*` (MP4, WebM, GIF), the boot splash in `index.html` (by `tools/sync-brand-marks.mjs`), the public bars and footers (`src/presentation/publicShell.ts`, `site/*.html`) and every OG card (`tools/marketing-shots/generate-og-images.mjs`); the Garage display atlas paints it on every in-world sign (`tools/generate-garage-display-atlas.mjs`). |
| Garage display atlas (garage r9): one 2048 x 1024 texture and its 1024 x 512 emission map composed by `tools/generate-garage-display-atlas.mjs` from the current brand marks (`mark.svg`, `mark-paper.svg`, `mark-metal.svg`, `mark-mono-ink.svg`, `wordmark.svg`, so it carries the Claude Code mascot glyph and the Inter wordmark subsets above), first-party battlefield stills (`public/media/site50-r14/stills`), fleet readouts (`public/icons`), map thumbnails (`public/maps/thumbs`), first-party pictograms drawn by the tool and Inter-set nameboards. | Kevin B. Liu (composition, pictograms, stills, readouts); Anthropic (mascot glyph, as in the mascot row above); Rasmus Andersson (Inter) | generated in-repo | First-party Reserved Content; the mascot glyph keeps the Anthropic terms of the mascot row above; Inter under SIL OFL 1.1 | `public/textures/garage/garage-display-atlas.webp`, `public/textures/garage/garage-display-emissive.webp`, manifest `src/ui/garageDisplayAtlas.generated.ts` |
| RETIRED 2026-10-26 (`logo-full.svg` / `logo-full-metal.svg` are now the horizontal Chakra Petch lockup from `tools/brand-marks.mjs`; no Inter subset ships): Inter wordmark subsets formerly inside `logo-full.svg` / `logo-full-metal.svg` (two static instances of the repo's Inter variable font — wght 800 and 700 at opsz 32 — subset to the 13 glyphs of "CLAUDE OF TANKS" with fontTools and embedded as ~1.5 KB woff2 data URIs so the lockup renders correctly standalone). | Rasmus Andersson (The Inter Project Authors) | derived from `public/fonts/inter/InterVariable.woff2` (see Inter row above) | SIL OFL 1.1 — modification/subsetting and embedding permitted; license at `public/fonts/inter/OFL.txt` | embedded in `public/brand/logo-full.svg`, `public/brand/logo-full-metal.svg` |
| Claude spark mark (verbatim 24×24 path) used as an in-game camouflage print motif — the `spark` pattern (camo r4, owner ask) stamps it across hull textures; the Claude Code mark above is likewise stamped by the `claude` pattern (camo r5: the creature IS that pattern's whole print). The Anthropic logogram briefly shipped as an `anthropic` pattern in camo r4 and was removed the same day (camo r5, owner ask). Geometry unmodified; only fill color/scale/rotation vary. | Anthropic (brand marks; paths as published by the simple-icons project) | https://github.com/simple-icons/simple-icons (`icons/claude.svg`) | Anthropic trademark/branding, © Anthropic. Same terms as the mascot row above: not covered by either project license; no reuse permission is granted, and any use must comply with Anthropic's then-current trademark and brand terms. | inline path constants `CLAUDE_SPARK_MARK` / `CLAUDE_CODE_MARK` in `src/vehicles/materials.ts` (hull painters + `src/ui/garage.ts` picker swatches) |

PNG exports are produced by `tools/brand-render.mjs` (export mode; `favicon.ico`
by its ico mode) and the og composition script; regenerate any raster from its
SVG master rather than editing pixels.

## Optional logo camouflage marks — 2026-09-20

OpenAI, X, and Gemini camouflage uses the complete official vector marks.
These trademarks belong to OpenAI, X Corp., and Google respectively and are
not licensed as first-party project artwork. Their use does not imply
endorsement. The independent Mono, Carbon, and Prism finishes are original
unbranded paint designs.

| Asset | Official source | Runtime and retained evidence |
| --- | --- | --- |
| OpenAI Blossom | [OpenAI brand guidelines](https://openai.com/brand/) | Exact black Blossom path in `src/vehicles/brandCamoMarks.ts`; official guideline SVG and SHA-256 in [brand-asset provenance](references/brand-assets/README.md). |
| X logo | [X brand toolkit](https://about.x.com/en/who-we-are/brand-toolkit) | Exact `logo.svg` path in `src/vehicles/brandCamoMarks.ts`; original vector and SHA-256 in [brand-asset provenance](references/brand-assets/README.md). The saved camo ID remains `xai` for compatibility. |
| Gemini sparkle v002 | [Google-hosted Gemini SVG](https://www.gstatic.com/lamda/images/gemini_sparkle_v002_d4735304ff6292a690345.svg) | Exact vector path and published gradient in `src/vehicles/brandCamoMarks.ts` / `brandCamoPainter.ts`; source bytes and SHA-256 in [brand-asset provenance](references/brand-assets/README.md). |

## Vehicles — comparison/reference assets

All playable tank geometry is authored procedurally in this repository. The
files listed below are retained only as isolated comparison inputs and license
records; no `MODEL_SOURCE` runtime row points at them, and public builds strip
candidate/reference paths.

| Asset | Author | Source | License | Files |
|---|---|---|---|---|
| Abrams M1A2 SEPv3 | dannzjs | https://sketchfab.com/3d-models/abrams-m1a2-sepv3-eb6f5560198740269507e9948376414c (obtained without login via public GitHub mirror DhruvBhargava007/Morv_AI @ Dhruv) | CC-BY-4.0 — "This work is based on \"Abrams M1A2 SEPv3\" (https://sketchfab.com/3d-models/abrams-m1a2-sepv3-eb6f5560198740269507e9948376414c) by dannzjs (https://sketchfab.com/dannzjs) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)" | the `m1a2_sepv3_dannzjs` model (offline preprocess: textures downscaled 1K/512 + WebP, TurretPivot/GunPivot articulation grouping baked in; original license.txt + Sketchfab API license record + geometry notes preserved in `docs/licenses/m1a2_sepv3_dannzjs/`) |

> **Identity correction (2026-08-03):** the dannzjs asset above is a mislabeled **Leopard 2A5**, not an Abrams (owner-identified from parity renders). Authorship and CC-BY-4.0 license stand as recorded; the file remains on disk but no tank registers it — `m1a1_abrams_hc` now measures against the recovered SEPv2 drop (local-only quarantine, not this table's concern).
| Leopard 2 A6 comparison print | buh | https://sketchfab.com/buh-late (user-supplied download, batch user-drops 2026-07-28; refreshed owner GLB 2026-08-11) | CC-BY 4.0 | the `leo2a6_buh` model — critic/reference use only. The retired source-geometry module and bake script were deleted; the playable uses `buildLeo2A6` in `src/vehicles/profiles/leopard.ts`. |
| Olifant MK1B Optimum (South Africa) | 42manako | https://sketchfab.com/3d-models/olifant-mk1b-optimum-south-africa-d37e3969d14449dca3a534aaed9d91f5 (supplied by Kevin, 2026-12-14) | CC-BY-NC-4.0 — "This work is based on \"Olifant MK1B Optimum (South Africa)\" by 42manako, licensed under CC-BY-NC-4.0 (http://creativecommons.org/licenses/by-nc/4.0/)" | none in the repository: measured as a reference only (proportions, wheel stations, the wedge's angles) for the procedural `olifant_mk1b_optimum` build; see `docs/references/tanks/olifant_mk1b_optimum.md`. The model, its meshes and textures are never committed or shipped. |

Integration verdict (harness renders `tank_closeup_modern`, `garage`,
`player_view`, `combat_firing`, icons): the sourced model decisively beats the
procedural M1A2 — recognizable SEPv3 (CROWS, CITV, bustle rack, 7 road wheels,
side skirts), turret yaw / gun pitch / recoil / camo tint / killcam all work
through `modelLoader.js`'s re-parenting path.

The per-tank source-of-truth switch is `MODEL_SOURCE` in
`src/vehicles/specs.ts`. Battle playables must resolve to `procedural`; the
GLB ingestion path in `src/vehicles/modelLoader.js` exists for isolated review
and non-battle presentation tooling, not fleet geometry.

### Evaluation record — vehicle model scouting (2026-07-27)

Allowed sources searched: poly.pizza (site search API; terms: tiger, t-34,
sherman, abrams, panther, leopard 2, t-90, is-2, panzer, ww2/military/battle
tank, mbt), kenney.nl, opengameart.org (3D art search), GitHub repo/code
search. Candidates downloaded for judging were **rejected and deleted**:

- "Tank" by Zsky — https://poly.pizza/m/7GG1xDtc8l — CC-BY 3.0 — single fused
  mesh (`Super_Tank`), no articulable turret node; stylized flat-shaded low
  poly, not recognizable as any roster tank. Trial-rendered in
  `tank_closeup_modern`; lost to the procedural M1A2.
- "Tank" by KolosStudios — https://poly.pizza/m/egcLMSGiuA — CC-BY 3.0 —
  single fused mesh (`Cube.002`), generic modern MBT shape.
- "Tank" by SomeoneUnknown — https://poly.pizza/m/1jJ50vLGCk — CC-BY 3.0 —
  single fused mesh (`Cube`), untextured toy shape. Trial-rendered in
  `tank_closeup_ww2`; lost to the procedural Tiger I.

Other findings: kenney.nl has no realistic tank packs ("Tanks" is 2D
top-down). opengameart.org's only specific real-tank assets — "tank (panzer
tiger)" by Federx (CC-BY 3.0, placeholder-textured .blend), "t-34/85" by
Lotnik (CC0, .blend), "Abrams tank" by Sketlux (CC0, Freeciv-derived .blend) —
are .blend files, not loadable by the model loader and with no Blender toolchain
available for a build-time convert. GitHub searches surfaced only
World-of-Tanks model rippers (forbidden: ripped game assets).

Verdict: **procedural wins for all 8 tanks** — no candidate was recognizable
as the specific vehicle, and none had a separable turret (automatic loss).

## Environment props (public/models/props/) — downloaded 2026-07-27

All sourced from [poly.pizza](https://poly.pizza); license verified on each
asset page at download time. The original source files were baked to
vertex-colored geometry in `src/world/props-models.json`, then packed without
loss into `src/world/props-models.bin.gz` for runtime use and retired from
tracked assets on 2026-08-26. The game fetches no external model file at
runtime, and public builds no longer copy those redundant source binaries.

CC0 1.0: https://creativecommons.org/publicdomain/zero/1.0/ ·
CC-BY 3.0: https://creativecommons.org/licenses/by/3.0/ (attribution below)

| Asset | Author | Source | License | File |
|---|---|---|---|---|
| Sandbags | J-Toastie | https://poly.pizza/m/xClPIEQJdX | CC-BY 3.0 | baked runtime geometry retained; source binary retired 2026-08-26 |
| Sack Trench | Quaternius | https://poly.pizza/m/LW3jwpPfiN | CC0 1.0 | baked runtime geometry retained; source binary retired 2026-08-26 |
| Sack Trench Small | Quaternius | https://poly.pizza/m/iHyRewQQcN | CC0 1.0 | baked runtime geometry retained; source binary retired 2026-08-26 |
| Tank | Poly by Google | https://poly.pizza/m/4t0RMXCl_Ud | CC-BY 3.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Light Tank | Zsky | https://poly.pizza/m/S1jUTRmAjD | CC-BY 3.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Tank | Quaternius | https://poly.pizza/m/Dc4k4CooN3 | CC0 1.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Barrel | Quaternius | https://poly.pizza/m/MraIiFnpAY | CC0 1.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Oil Drum | Zsky | https://poly.pizza/m/TLsXd9efLC | CC-BY 3.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Hay | Quaternius | https://poly.pizza/m/Yu8TOERkpw | CC0 1.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Haystack | Poly by Google | https://poly.pizza/m/6LeCqyw00RK | CC-BY 3.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Fence | Quaternius | https://poly.pizza/m/U7g0Wxpt63 | CC0 1.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Fence | Quaternius | https://poly.pizza/m/UXmKfG81fG | CC0 1.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Telephone pole | Poly by Google | https://poly.pizza/m/7YIloiV4cAt | CC-BY 3.0 | baked runtime geometry retained; source binary retired 2026-08-26 |
| Barn | CreativeTrio | https://poly.pizza/m/A6UkPq33aZ | CC0 1.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Big Barn | Quaternius | https://poly.pizza/m/q1N3xn2SpC | CC0 1.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Church | CreativeTrio | https://poly.pizza/m/GHzPfvoyzX | CC0 1.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Church | Poly by Google | https://poly.pizza/m/6vzTphxL9w4 | CC-BY 3.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Bridge | Poly by Google | https://poly.pizza/m/9oToSb_rBKY | CC-BY 3.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Rock Large | Quaternius | https://poly.pizza/m/54jZKTAt5p | CC0 1.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Boulder | Poly by Google | https://poly.pizza/m/3jql0qtape- | CC-BY 3.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Pine | Quaternius | https://poly.pizza/m/igSu0cPoBz | CC0 1.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Pine Tree | Danni Bittman | https://poly.pizza/m/2Qo-fmVKuSG | CC-BY 3.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Dead Tree | Quaternius | https://poly.pizza/m/Mcd2zYqyww | CC0 1.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| WW2 Ammo box | Carwyn Pelley | https://poly.pizza/m/4QQwW16WZZT | CC-BY 3.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Debris Pile | Quaternius | https://poly.pizza/m/WrIiMMxyEP | CC0 1.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| Ruin | nha pham | https://poly.pizza/m/6eGK7_Kbswf | CC-BY 3.0 | (provenance record — file removed at judging cleanup 2026-07-27) |
| M939 Truck | J-Toastie | https://poly.pizza/m/y8lBpvMlim | CC-BY 3.0 | (provenance record — file removed at judging cleanup 2026-07-27) |

(Judging record appended below once the per-category screenshot verdicts are in.)

### Judging record — environment props (2026-07-27)

Method: side-by-side rendered screenshots (reference vs authored procedural) via the
screenshot harness plus custom close-up camera poses; per-category verdicts.

**KEPT (winners, files above remain in repo):**
- **Telephone pole** (Poly by Google, CC-BY 3.0) — crossarms, insulators and
  wire spans beat the plain procedural cylinder poles. Placed via
  InstancedMesh along road A (`SOURCED.poles` in src/world/props.ts).
- **Sandbag emplacements** — "Sack Trench" + "Sack Trench Small" (Quaternius,
  CC0) and "Sandbags" (J-Toastie, CC-BY 3.0). No procedural equivalent
  existed; tan bags sit naturally in the palette. InstancedMesh clusters along
  the main road and at the village plaza (`SOURCED.sandbags`).

**REJECTED after trial (procedural won; GLBs deleted from the repo, rows in
the table above record the original download for provenance):** big barn +
church (bright toy-farm palette clashed with the weathered plaster/stone
village), ruin (white fantasy colonnade, wrong material language), rocks
(red-brown palette fought the mossy-gray terrain), fence (garden-picket look
and brick-red tint), hay bale / haystack (procedural straw cones and cylinders
read better), barrels + WW2 ammo box (navy-blue / bright tints, clutter value
below procedural crates), tank wrecks + M939 truck + debris pile (intact
cartoon silhouettes never read as destroyed vehicles next to the detailed
procedural tanks), pine trees (snow-covered model, wrong biome; procedural
card trees with wind win outright), and the two broken files (Poly tank —
corrupt transforms; oil drum — off-center multi-part). Bridge segments were
sourced but never placed: the map has no water gap to justify one.

Pipeline note: winners are baked at build time to vertex-colored geometry
(`node tools/bake-props-models.mjs` → `src/world/props-models.json`,
then `node tools/pack-prop-models.mjs` → `src/world/props-models.bin.gz`). The
attributed JSON is the authoring source; the exact packed streams load only on
Battle intent and the JSON is a demand-loaded compatibility fallback.

### Evaluation record — Tiger I & Panther Ausf. G model hunt (2026-07-27, Blender pipeline available)

Candidate kept as **strong maybe** (not integrated; procedural remains source of truth):

| Asset | Author | Source | License | Files |
|---|---|---|---|---|
| tank (panzer tiger) | Federx | https://opengameart.org/content/tank-panzer-tiger | CC-BY 3.0 (stated on asset page; quoted in docs/licenses/panzer-tiger-federx-LICENSE-RECORD.txt) | candidate files DELETED at integrate cleanup 2026-07-27 (procedural Tiger stays; license record kept) |

- **Tiger I — verdict: procedural stays.** The Federx model is recognizably a
  Tiger and its running gear (interleaved road wheels, sculpted track links,
  drive sprockets, rear exhaust pair) clearly beats the procedural cylinders.
  But the hull front is a wedge-shaped prow (Tiger I is stepped/vertical), the
  upper hull carries zero greebles, and it has no usable textures — the
  distributed placeholder texture was a third-party magazine color-profile
  scan (Tiger "243", s.Pz.Abt. 503), NOT covered by Federx's CC-BY, so it was
  deleted and the kept GLB re-exported with materials stripped. Fails the
  "equal-or-better surface detail" gate vs `shots/tank_closeup_ww2.png`. Kept
  because the suspension geometry + clean 3-bone rig (bodyTank>turret>cannon
  skin joints) make it a viable donor/upgrade base if re-materialed.
- **Panther Ausf. G — verdict: procedural stays; no downloadable candidate
  exists on any account-free permissive source.** Searched: opengameart
  (panther/panzer/wehrmacht/ww2 — only the Federx Tiger exists; "Tanks and
  Trucks" by chabull is 2D PSD/PNG), poly.pizza (panther → animals only;
  panzer/tiger → same generic cartoon tanks rejected in the earlier sweep —
  MirVR `/m/5rqAPFRwLMh`, PabloLuna57 `/m/CAZeAFrhC7`, Nico `/m/41Tq_Kf0Tui`
  triaged by poster render: stylized toys, single-color, not Panthers),
  itch.io (only pack with German WW2 3D tanks, "Lowpoly Tank Pack 01", states
  no license and is $5/account-gated; no Panther anyway), GitHub repo+code
  search (no permissively-licensed Tiger/Panther meshes). Good Sketchfab
  CC-BY candidates exist but are account-gated — see report wishlist.

## Textures & HDRIs — downloaded 2026-07-27, integrated 2026-07-27

All CC0; license verified on each asset page at download time. Winners ship
from `public/textures/terrain/` (splat layers, wired via
`src/world/sourcedTextures.ts` + `src/world/terrain.ts`) and
`public/textures/buildings/` (village materials via `src/world/props.ts`).
The procedural painters remain the synchronous fallback behind the
`USE_SOURCED_*` flags in `src/world/sourcedTextures.ts`. Only the 1K
Color/NormalGL/Roughness/AmbientOcclusion maps are kept; preview PNGs and the
losing candidates were deleted.

- ambientCG asset pages each state: "Creative Commons CC0 license, making
  them free to use without attribution - even in commercial circumstances."
  (quoted from https://ambientcg.com/view?id=<AssetID> for every asset below)
- Poly Haven license page (https://polyhaven.com/license) states all assets
  are CC0 — "CC0 means absolute freedom."

| Asset | Author | Source | License | Files |
|---|---|---|---|---|
| Forest Ground 01 (1K JPG PBR set) | Rob Tuytel / Poly Haven | https://polyhaven.com/a/forrest_ground_01 | CC0 1.0 | public/textures/terrain/forrest_ground_01_*_1k.jpg (sources, not deployed; the colour graded by this project: its mean darkened to turf); public/textures/terrain/{1k,512}/forrest_ground_01_{Color,NormalGL,ORM}.webp (derivatives, see below) |
| Withered Grass (1K JPG maps) | Charlotte Baglioni / Poly Haven | https://polyhaven.com/a/withered_grass | CC0 1.0 | public/textures/terrain/withered_grass_*_1k.jpg (sources, not deployed); public/textures/terrain/{1k,512}/withered_grass_{Color,NormalGL,ORM}.webp (derivatives, see below) |
| Forest Ground 04 (1K JPG PBR set) | Rob Tuytel, Rico Cilliers / Poly Haven | https://polyhaven.com/a/forest_ground_04 | CC0 1.0 | public/textures/terrain/forest_ground_04_*_1k.jpg (sources, not deployed; the colour graded by this project: its mean lifted to dry earth); public/textures/terrain/{1k,512}/forest_ground_04_{Color,NormalGL,ORM}.webp (derivatives, see below) |
| Ground 093C (1K JPG PBR set) | ambientCG | https://ambientcg.com/view?id=Ground093C | CC0 1.0 | public/textures/terrain/Ground093C_1K-JPG_*.jpg (sources, not deployed); public/textures/terrain/{1k,512}/Ground093C_{Color,NormalGL,ORM}.webp (derivatives, see below) |
| Snow 010A (1K JPG PBR set) | ambientCG | https://ambientcg.com/view?id=Snow010A | CC0 1.0 | public/textures/terrain/Snow010A_1K-JPG_*.jpg (sources, not deployed); public/textures/terrain/{1k,512}/Snow010A_{Color,NormalGL,ORM}.webp (derivatives, see below) |
| Paving Stones 046 (1K JPG PBR set) | ambientCG | https://ambientcg.com/view?id=PavingStones046 | CC0 1.0 | public/textures/terrain/PavingStones046_1K-JPG_*.jpg (sources, not deployed); public/textures/terrain/{1k,512}/PavingStones046_{Color,NormalGL,ORM}.webp (derivatives, see below) |
| Rock Face 03 (1K JPG PBR set) | Dario Barresi, Rico Cilliers / Poly Haven | https://polyhaven.com/a/rock_face_03 | CC0 1.0 | public/textures/terrain/rock_face_03_*_1k.jpg (sources, not deployed; the colour graded by this project: half greyed and darkened); public/textures/terrain/{1k,512}/rock_face_03_{Color,NormalGL,ORM}.webp (derivatives, see below) |
| Cliff Side (1K JPG PBR set) | James Ray Cock, Jenelle van Heerden, Dario Barresi / Poly Haven | https://polyhaven.com/a/cliff_side | CC0 1.0 | public/textures/terrain/cliff_side_*_1k.jpg (sources, not deployed; the colour graded by this project: partly greyed and lifted); public/textures/terrain/{1k,512}/cliff_side_{Color,NormalGL,ORM}.webp (derivatives, see below) |
| Grass 004 (1K JPG PBR set) | ambientCG (Lennart Demes) | https://ambientcg.com/view?id=Grass004 | CC0 1.0 | public/textures/garage/Grass004_1K-JPG_{Color,NormalGL}.webp (the garage's; the battle's set and its tiers were replaced 2026-12-25) |
| Rock 063 (1K JPG PBR set) | ambientCG | https://ambientcg.com/view?id=Rock063 | CC0 1.0 | public/textures/garage/Rock063_1K-JPG_*.webp (the garage's; the battle terrain never routed it, and its terrain JPGs were removed 2026-11-25) |
| Bricks 097 (1K JPG PBR set) | ambientCG | https://ambientcg.com/view?id=Bricks097 | CC0 1.0 | public/textures/garage/Bricks097_1K-JPG_{Color,NormalGL}.webp (the garage's; the battle's set and its tiers were retired 2026-11-25, no battlefield routed them) |
| Plaster 007 (1K JPG PBR set) | ambientCG | https://ambientcg.com/view?id=Plaster007 | CC0 1.0 | public/textures/buildings/Plaster007_1K-JPG_*.jpg (sources, not deployed; the `NormalGL-smooth` map is a first-party derivative of its normal map, 2026-10-06: the rows of blocky losses removed by periodic FFT filtering, the tile's own quiet relief in their place; the game loads it instead of `NormalGL`. The `Color-even` map is a first-party derivative of its colour map, 2026-10-07: 70 % of the broad luminance blotching taken out by a periodic FFT high-pass and the chroma pulled 80 % toward the tile's mean, its fine grain kept; the game loads it instead of `Color`); public/textures/buildings/{1k,512}/Plaster007_{Color,NormalGL,ORM}.webp (derivatives, see below: the Color and NormalGL tiers are encoded from `Color-even` and `NormalGL-smooth`) |
| Roofing Tiles 012A (1K JPG PBR set) | ambientCG | https://ambientcg.com/view?id=RoofingTiles012A | CC0 1.0 | public/textures/garage/RoofingTiles012A_1K-JPG_{Color,NormalGL}.webp (the garage's; the battle's set and its tiers were retired 2026-11-25, no battlefield routed them) |
| Planks 023A (1K JPG PBR set) | ambientCG | https://ambientcg.com/view?id=Planks023A | CC0 1.0 | public/textures/buildings/Planks023A_1K-JPG_*.jpg (sources, not deployed); public/textures/buildings/{1k,512}/Planks023A_{Color,NormalGL,ORM}.webp (derivatives, see below) |
| LeafSet002 (2K JPG set) | ambientCG | https://ambientcg.com/view?id=LeafSet002 | CC0 1.0 | public/textures/foliage/leaves.webp (the trees' and shrubs' leaves; composed by tools/foliage-leaf-sheet.mjs, the scan itself is not in the repository) |
| LeafSet013 (2K JPG set) | ambientCG | https://ambientcg.com/view?id=LeafSet013 | CC0 1.0 | public/textures/foliage/leaves.webp (the trees' and shrubs' leaves; composed by tools/foliage-leaf-sheet.mjs, the scan itself is not in the repository) |
| LeafSet014 (2K JPG set) | ambientCG | https://ambientcg.com/view?id=LeafSet014 | CC0 1.0 | public/textures/foliage/leaves.webp (the trees' and shrubs' leaves; composed by tools/foliage-leaf-sheet.mjs, the scan itself is not in the repository) |
| LeafSet016 (2K JPG set) | ambientCG | https://ambientcg.com/view?id=LeafSet016 | CC0 1.0 | public/textures/foliage/leaves.webp (the trees' and shrubs' leaves; composed by tools/foliage-leaf-sheet.mjs, the scan itself is not in the repository) |
| LeafSet019 (2K JPG set) | ambientCG | https://ambientcg.com/view?id=LeafSet019 | CC0 1.0 | public/textures/foliage/leaves.webp (the trees' and shrubs' leaves; composed by tools/foliage-leaf-sheet.mjs, the scan itself is not in the repository) |
| LeafSet022 (2K JPG set) | ambientCG | https://ambientcg.com/view?id=LeafSet022 | CC0 1.0 | public/textures/foliage/leaves.webp (the trees' and shrubs' leaves; composed by tools/foliage-leaf-sheet.mjs, the scan itself is not in the repository) |
| LeafSet023 (2K JPG set) | ambientCG | https://ambientcg.com/view?id=LeafSet023 | CC0 1.0 | public/textures/foliage/leaves.webp (the trees' and shrubs' leaves; composed by tools/foliage-leaf-sheet.mjs, the scan itself is not in the repository) |
| LeafSet024 (2K JPG set) | ambientCG | https://ambientcg.com/view?id=LeafSet024 | CC0 1.0 | public/textures/foliage/leaves.webp (the trees' and shrubs' leaves; composed by tools/foliage-leaf-sheet.mjs, the scan itself is not in the repository) |
| Foliage001 (2K JPG set) | ambientCG | https://ambientcg.com/view?id=Foliage001 | CC0 1.0 | public/textures/foliage/grass.webp (the grass tufts; composed by tools/foliage-grass-sheet.mjs, the scan itself is not in the repository) |
| Foliage002 (2K JPG set) | ambientCG | https://ambientcg.com/view?id=Foliage002 | CC0 1.0 | public/textures/foliage/grass.webp (the grass tufts; composed by tools/foliage-grass-sheet.mjs, the scan itself is not in the repository) |
| Foliage003 (2K JPG set) | ambientCG | https://ambientcg.com/view?id=Foliage003 | CC0 1.0 | public/textures/foliage/grass.webp (the grass tufts; composed by tools/foliage-grass-sheet.mjs, the scan itself is not in the repository) |
| LeafSet019, second use | ambientCG | https://ambientcg.com/view?id=LeafSet019 | CC0 1.0 | public/textures/foliage/grass.webp (the woods' fronds; tools/foliage-grass-sheet.mjs) |
| Bark012 (1K JPG set) | ambientCG | https://ambientcg.com/view?id=Bark012 | CC0 1.0 | public/textures/foliage/bark.webp, bark-normal.webp (the furrowed bark; composed by tools/foliage-bark-sheet.mjs, the scan itself is not in the repository) |
| pine_bark (1K JPG maps) | Dimitrios Savva, Poly Haven | https://polyhaven.com/a/pine_bark | CC0 1.0 | public/textures/foliage/bark.webp, bark-normal.webp (the scaly bark; composed by tools/foliage-bark-sheet.mjs, the scan itself is not in the repository) |
| bark_bluegum (1K JPG maps) | Dimitrios Savva, Poly Haven | https://polyhaven.com/a/bark_bluegum | CC0 1.0 | public/textures/foliage/bark.webp, bark-normal.webp (the smooth bark; composed by tools/foliage-bark-sheet.mjs, the scan itself is not in the repository) |
| sakura_bark (1K JPG maps) | Charlotte Baglioni, Poly Haven | https://polyhaven.com/a/sakura_bark | CC0 1.0 | public/textures/foliage/bark.webp, bark-normal.webp (the papery bark, bleached, its dark scars drawn on; composed by tools/foliage-bark-sheet.mjs, the scan itself is not in the repository) |
| jolcham_oak_bark_01 (1K JPG maps) | Charlotte Baglioni, Poly Haven | https://polyhaven.com/a/jolcham_oak_bark_01 | CC0 1.0 | public/textures/foliage/bark.webp, bark-normal.webp (the grown trees' oak bark; composed by tools/foliage-bark-sheet.mjs, the scan itself is not in the repository) |
| fir_tree_01 (the model's 2K twig colour and opacity maps) | Rob Tuytel and Rico Cilliers, Poly Haven | https://polyhaven.com/a/fir_tree_01 | CC0 1.0 | public/textures/foliage/needles.webp (the spruces' and firs' sprigs; composed by tools/foliage-needle-sheet.mjs, the maps themselves are not in the repository) |
| pine_tree_01 (the model's 2K twig colour and opacity maps) | Rob Tuytel and Rico Cilliers, Poly Haven | https://polyhaven.com/a/pine_tree_01 | CC0 1.0 | public/textures/foliage/needles.webp (the pines' shoots; composed by tools/foliage-needle-sheet.mjs, the maps themselves are not in the repository) |
| Kloofendal 43D Clear (Pure Sky) 2K HDR | Greg Zaal / Poly Haven | https://polyhaven.com/a/kloofendal_43d_clear_puresky | CC0 1.0 | REJECTED after in-engine A/B — deleted |
| Kloofendal Overcast (Pure Sky) 2K HDR | Greg Zaal / Poly Haven | https://polyhaven.com/a/kloofendal_overcast_puresky | CC0 1.0 | REJECTED (untested runner-up) — deleted |
| Snow Field (Pure Sky) 2K HDR | Jarod Guest, Sergej Majboroda / Poly Haven | https://polyhaven.com/a/snow_field_puresky | CC0 1.0 | REJECTED as an environment map (untested runner-up) — deleted; its 8K original ships as a photographed sky, below |

### Photographed skies (2026-12-26, release 288)

The visible sky and its clouds, one panorama a battle (`src/engine/photoSky.ts`; which map shows which at each hour:
`src/world/mapPhotoSkies.ts`). First-party derivatives of the CC0 originals, written by
`python3 -I tools/encode-photo-sky.py`: the upper half of each sphere, graded and packed to 8192 x 2048, and its half for
phones and the lowest quality level. The originals are not in the repository.

| Asset | Author | Source | License | Files |
|---|---|---|---|---|
| Kloofendal 48d Partly Cloudy (Pure Sky) (8K HDR) | Greg Zaal (original), Jarod Guest (sky edits) / Poly Haven | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky | CC0 1.0 | `public/textures/sky/{,half/}kloofendal_48d_partly_cloudy.webp` |
| Kloofendal 38d Partly Cloudy (Pure Sky) (8K HDR) | Greg Zaal (original), Jarod Guest (sky edits) / Poly Haven | https://polyhaven.com/a/kloofendal_38d_partly_cloudy_puresky | CC0 1.0 | `public/textures/sky/{,half/}kloofendal_38d_partly_cloudy.webp` |
| Clarens Midday (8K HDR) | Dimitrios Savva (photography), Jarod Guest (processing) / Poly Haven | https://polyhaven.com/a/clarens_midday | CC0 1.0 | `public/textures/sky/{,half/}clarens_midday.webp` |
| Sunflowers (Pure Sky) (8K HDR) | Jarod Guest (sky edits), Sergej Majboroda (original) / Poly Haven | https://polyhaven.com/a/sunflowers_puresky | CC0 1.0 | `public/textures/sky/{,half/}sunflowers.webp` |
| Ingwe Beach Sunny (8K HDR) | Dario Barresi (photography), Jenelle van Heerden (processing) / Poly Haven | https://polyhaven.com/a/ingwe_beach_sunny | CC0 1.0 | `public/textures/sky/{,half/}ingwe_beach_sunny.webp` |
| Waterkloof Farm (8K HDR) | Jenelle van Heerden / Poly Haven | https://polyhaven.com/a/waterkloof_farm | CC0 1.0 | `public/textures/sky/{,half/}waterkloof_farm.webp` |
| Quarry Cloudy (8K HDR) | Dimitrios Savva (photography), Jarod Guest (processing) / Poly Haven | https://polyhaven.com/a/quarry_cloudy | CC0 1.0 | `public/textures/sky/{,half/}quarry_cloudy.webp` |
| Snow Field (Pure Sky) (8K HDR) | Jarod Guest (sky edits), Sergej Majboroda (original) / Poly Haven | https://polyhaven.com/a/snow_field_puresky | CC0 1.0 | `public/textures/sky/{,half/}snow_field.webp` |
| Kloppenheim 06 (Pure Sky) (8K HDR) | Greg Zaal (original), Jarod Guest (sky edits) / Poly Haven | https://polyhaven.com/a/kloppenheim_06_puresky | CC0 1.0 | `public/textures/sky/{,half/}kloppenheim_06.webp` |
| Grasslands Sunset (8K HDR) | Dimitrios Savva (photography), Jarod Guest (processing) / Poly Haven | https://polyhaven.com/a/grasslands_sunset | CC0 1.0 | `public/textures/sky/{,half/}grasslands_sunset.webp` |
| Klippad Dawn 2 (8K HDR) | Greg Zaal / Poly Haven | https://polyhaven.com/a/klippad_dawn_2 | CC0 1.0 | `public/textures/sky/{,half/}klippad_dawn_2.webp` |
| Citrus Orchard Road (Pure Sky) (8K HDR) | Dimitrios Savva (photography), Jarod Guest (processing) / Poly Haven | https://polyhaven.com/a/citrus_orchard_road_puresky | CC0 1.0 | `public/textures/sky/{,half/}citrus_orchard_road.webp` |
| Umhlanga Sunrise (8K HDR) | Greg Zaal / Poly Haven | https://polyhaven.com/a/umhlanga_sunrise | CC0 1.0 | `public/textures/sky/{,half/}umhlanga_sunrise.webp` |
| Industrial Sunset (Pure Sky) (8K HDR) | Jarod Guest (sky edits), Sergej Majboroda (original) / Poly Haven | https://polyhaven.com/a/industrial_sunset_puresky | CC0 1.0 | `public/textures/sky/{,half/}industrial_sunset.webp` |

### Terrain texture tiers — first-party derivatives (2026-11-25, texture-diet-277)

The battle loads the seven terrain sets above as WebP derivatives, generated by `node tools/terrain-texture-tiers.mjs`
from the committed 1K JPGs (CC0, so derivatives need no permission; the JPGs stay in the repository as the generator's
sources and are dropped from `dist/` by `tools/tool-only-public-files.mjs`). Per set and tier (`1k`, and `512`: a 2x2 box
filter of the 1K maps, colour averaged in linear light, normals renormalised): `_Color.webp` (lossy q92), `_NormalGL.webp`
(near-lossless 40) and `_ORM.webp` (the AO in red and the roughness in green, packed; near-lossless 40). No pixel is
painted by hand. `src/world/terrainTextureTiers.ledger.json` records every source's and output's SHA-256, the encode
settings, the libwebp version and each output's measured error; `tools/terrain-texture-tiers.selftest.mjs` holds the
files to it. The graphics preset picks the tier (`src/engine/quality.ts` `terrainTextureTier`: Ultra Low, Low and every
phone level take `512`).

### Building texture tiers — first-party derivatives (2026-11-25, building-tex-diet-277)

The village building sets the battle draws (Plaster 007, Planks 023A) ship the same way, generated by
`node tools/terrain-texture-tiers.mjs --group=buildings` into `public/textures/buildings/{1k,512}/` with the same three
maps and encode settings. Plaster 007's colour and normal tiers are encoded from its first-party `Color-even` and
`NormalGL-smooth` derivatives (the maps the game drew); its untouched `Color` and `NormalGL` JPGs stay as the record of
the download. The roof tiles and brick sets were retired the same day (Kevin): every battlefield's regional kit paints
its own roofs and masonry, so none routed them; the garage keeps its own WebPs of both. The JPGs are the generator's sources,
dropped from `dist/` by `tools/tool-only-public-files.mjs`; `src/world/buildingTextureTiers.ledger.json` pins every source
and output digest and each output's measured error, held by `tools/terrain-texture-tiers.selftest.mjs`. The buildings take
the tier the preset picks for the terrain; a tier change mid-battle reaches them on the next battlefield.

### Judging record — texture/HDRI scouting (2026-07-27)

Judged by reading each albedo/normal at full res next to the current
procedural reference shots (shots/battlefield.png, player_view.png,
battlefield_winter.png, battlefield_urban.png). Downloaded-then-rejected
(deleted from repo): Ground 092C (dirt-mud — blurry beige albedo, lost to
Ground 071's stick-strewn brown dirt), Ground 080 (sand — trampled-beach
lumps, wrong for dunes), Plaster 002 (too clean, barely beats procedural
flat color), Roofing Tiles 013A (anthracite black, clashes with the game's
red-clay roofs), Wood Siding 009 (pale painted siding, wrong for brown
barns). Unavailable without payment (ambientCG supporter early-access, CC0
once public): Ground 102, Ground 095C.

### Integration verdict — textures & HDRIs (2026-07-27, in-engine A/B)

Judged with before/after harness renders (`battlefield`, `player_view`,
`battlefield_winter`, `battlefield_urban`, `battlefield_desert`).

- **Terrain splat layers — SOURCED KEPT** on all 4 maps (per-map layer plan in
  `src/world/sourcedTextures.ts`: verdant grass/dirt/rock, desert
  withered-grass/sand/rock63, winter snow/dirt/rock, urban
  grass/dirt/paving-stones; the mud/marsh layer stays procedural everywhere —
  its puddle/ice gloss response drives `uMarshGloss`). Near-field turf, dirt
  roads and dune grain clearly beat the painted canvases; AO is baked into
  albedo RGB and roughness packed into albedo alpha per the splat contract.
- **Building materials — SOURCED KEPT**: Plaster 007 (plaster walls), Roofing
  Tiles 012A (roofs), Planks 023A (wood barns) on all maps, Bricks 097
  replacing the fieldstone bucket on urban only. Fieldstone stays procedural
  elsewhere (the coursing painter reads better on the low village walls).
  (2026-11-25: the battle's roof tiles and brick sets retired; the regional
  kits had taken over every battlefield's roofs and masonry.)
- **HDRI environment — REJECTED, procedural PMREM bake stays.** Kloofendal
  43D Clear tested live as `scene.environment` (flag machinery kept in
  `src/engine/sky.ts`): its baked-in sun cannot track the per-map sun
  azimuth/elevation that drives the CSM shadows — wrong-azimuth specular
  sheen on verdant, warm tint fighting the winter overcast preset. All three
  .hdr files deleted; the download records above stand for provenance.

### Evaluation record — WW2 roster re-scout with Blender pipeline (2026-07-27, second pass)

Targets: M4A3E8 Sherman, T-34-85, IS-2. With the Blender 5.2 headless
converter now available (`tools/blend2glb.sh`), the previously unloadable
.blend leads were converted and judged standalone (neutral 3-point-light
GLB viewer + puppeteer, same 3/4 orbit as `shots/tank_closeup_*.png`,
procedural tanks rendered in the identical harness for A/B). Candidates
judged and **rejected/deleted**:

- "T-34/85" (Rudy) by Lotnik — https://opengameart.org/content/t-3485 —
  CC0 (license line on asset page: "CC0") — converted OK (41 separable
  meshes, turret re-parentable). Upper hull/turret silhouette is genuinely
  good (hexagonal turret, cupola, ball MG), BUT the running gear is
  unmodeled — hollow track loops with a single road wheel + idler per
  side — and the export has zero materials/textures. From the dominant
  in-game side/3-4 view it loses decisively to the procedural T-34-85
  (full road wheels, textured tracks, camo, decals).
- "Tank1" by hubahuba — https://opengameart.org/content/tank1 — CC0 —
  fictional cartoon APC-like vehicle with stub mortar; not any roster
  tank. Instant loss.

Exhaustive source sweep (no viable free-direct-download candidates found):
opengameart.org keyword sweep via search scrape (tank p1+p2, sherman, m4,
t-34, t34, is-2, kv, soviet, panzer, ww2, world war) — only other
real-tank hits are CC-BY-SA/GPL ("American Tank"/"Enhanced" — license
excluded); poly.pizza (sherman: none; tank: all stylized toys, already
judged first pass); itch.io (realistic WW2 packs are paid and/or have no
stated license — forbidden; free ones are 2D/voxel); GitHub code+repo
search (only irrelevant hits / WoT rippers); BlendSwap (403 to
anonymous scraping, downloads account-gated); Kenney (no realistic
tanks). Sketchfab was NOT downloaded from (account-gated by policy);
strong CC-BY candidates recorded in the scouting report for the user.

Verdict: **procedural stays the winner for M4A3E8 Sherman, T-34-85 and
IS-2**. No files kept from this pass.

### Evaluation record — modern MBT scouting pass (2026-07-27, M1A2/T-90M/Leopard 2A7)

**KEPT (winner candidate, pending integration):**

| Asset | Author | Source | License | Files |
|---|---|---|---|---|
| Abrams M1A2 SEPv3 (256.8k tris, full PBR texture set) | dannzjs | https://sketchfab.com/3d-models/abrams-m1a2-sepv3-eb6f5560198740269507e9948376414c (license re-verified live on the asset page + Sketchfab API on 2026-07-27; files obtained WITHOUT login from the public GitHub mirror DhruvBhargava007/Morv_AI @ Dhruv, which preserves the Sketchfab download bundle incl. its license.txt) | CC-BY-4.0 — attribution line required, recorded in `docs/licenses/m1a2_sepv3_dannzjs/NOTES.md` | INTEGRATED → the `m1a2_sepv3_dannzjs` model (raw 175 MB candidate bundle deleted after the offline preprocess; license records in `docs/licenses/m1a2_sepv3_dannzjs/`) |

Judged in the standalone GLB harness against `shots/tank_closeup_modern.png`:
recognizable M1A2 SEPv3 (CROWS RWS, CITV, 7 road wheels, woodland camo),
surface detail far above procedural; turret+gun proven articulable by
mesh-name re-parenting (40° yaw proof render kept with the candidate).
Caveat for the integrate step: ~160 MB of textures must be downscaled and
the 256k-tri mesh ideally decimated.

Candidates judged and **rejected/deleted** this pass:

- "Abrams tank" by Sketlux — https://opengameart.org/content/abrams-tank —
  CC0 — Blender 2.79 file converted fine via tools/blend2glb.sh (plus
  removal of a rogue 2x2x3.6 m `Cube.003`), but all Blender-Internal
  materials export white, the barrel is comically fat, hierarchy is flat
  with unnamed parts. Loses clearly to the procedural M1A2.
- "Leopard 2A4 OTCO" by Jeyhun1985 (Sketchfab, CC-BY label, mirrored in
  ryanbourdais/Bour-Engine) — REJECTED ON PROVENANCE: model description
  says "Leopard 2A4 OTCO from War Thunder"; identical face count to a
  known WT-extraction upload. Ripped game asset — forbidden. Deleted.
- "Uralvagonzavod T-90AM" by nazidefenseforceofficial (Sketchfab, CC-BY
  label, mirrored in pratiksharan/AstraSense) — REJECTED ON PROVENANCE:
  hash-named `*_dds` game-engine textures, internal node
  "T-90M_Main_Battle_Tank.obj"; the same author's other MBTs carry
  ripper-tool texture names (`Tex_0673_0.dds`) and several pages are now
  deleted. Treated as game rips — forbidden. Deleted. (T-90MS by
  Cloostyyyk: Sketchfab page deleted, license unverifiable — skipped.)
- rtcoder/tanks-game GLTFs (21 named tanks incl. m1-abrams, leopard-2a6)
  — repo has NO license ("project-owned generated geometry" per its
  SOURCE.txt) — forbidden without a visible license; also procedural.

Source sweep for T-90M / Leopard 2A7 (exhaustive, no clean downloadable
hit): opengameart (t-90/t90/leopard/m1a2/m1a1/mbt/abrams/battle tank —
only the Sketlux Abrams and generic packs), poly.pizza API search (t-90,
leopard tank, main battle tank, military/modern tank — only stylized
generics already judged), itch.io free tag-tank (stylized/WWII only),
GitHub code search (all real hits were the rips above or unlicensed),
Kenney (none). Sketchfab downloads are account-gated by policy — best
CC-BY candidates recorded in the scouting report wishlist instead.

Verdict: **sourced wins for M1A2 Abrams (pending integration); procedural
stays the winner for T-90M and Leopard 2A7.**

## Community vehicles — 17 playable sourced tanks

Community-crawl winners (2026-07-27), integrated as PLAYABLE vehicles: garage
carousel and stats card (each carries the author credit line — CC-BY
attribution requirement), AI-drivable, random enemy rosters may include
them. Every license was verified ON the asset page at download time; the
quoted license line for each asset is preserved in
`docs/licenses/community/<slug>.LICENSE-RECORD.txt`.

| In-game vehicle (spec id) | Asset | Author | Source | License | File |
|---|---|---|---|---|---|
| Stridsvagn 103 (`strv103b`) | Stridsvagn 103 | Lukasz Wesiora (canisferus) | https://opengameart.org/content/stridsvagn-103 | CC-BY 3.0 (bundled License.txt: "CC-By 3.0 license... Copyrights Lukasz Wesiora.") | the `strv103_wesiora` model (materials rebuilt as Principled BSDF from the 2012 pre-nodes .blend; textures 4096→2048 JPEG; integrated as fixed-gun casemate TD) |

Retired 2026-09-22 (repository cleanup): the Wei He T-34-85 CAD study
(`t34_85_cad`) and the Newc42 Tiger I / Panzer III Ausf. J studies
(`newc_tiger`, `newc_pziii`) left the saved fleet with their icons, anchors,
fill records, geometry packets and reference certificates. Their licence
records stay in `docs/licenses/community/` as provenance history.

Retired 2026-09-23 (hidden-fleet cleanup; owner 2026-09-22 "we shouldn't have
any hidden tanks"): the 36 remaining development-only records — the archived
WWII core hulls (`m4a3e8`, `tiger1`, `t34_85`, `is2`, `panther_g`), the
`m1a2_legacy` and `leo2a7` donors, the community study hulls (`is3`,
`pziii_konserwa`, `leichttraktor`, `tiger2`, `sherman_jumbo`, `jagdtiger`,
`jpz_e100`, `sturmtiger`, `t95`, `t30`, `is7`, `object279`, `is6b`, `is1`,
`is3_bergman`, `isu152`, `isu122s`, `comet`, `challenger_cruiser`,
`charioteer`, `m26_pershing`, `m45_patton`, `t44`, `t54`, `t72b_1987`,
`t72b3`, `merkava4`) and the two reference placeholders (`recon_tank`,
`q_heavy`) — left the saved fleet with their icons, anchors, anatomy and
marking-seat receipts, fill records, geometry packets and reference
certificates. Their licence records stay in `docs/licenses/community/` as
provenance history; the `leo2a7`, `t72b3`, `merkava4`, `jpz_e100` and
`t72b_1987` combat rows survive as unregistered donor templates in
`src/vehicles/donorSpecs.ts` for the live vehicles cloned from them.

Deleted 2026-09-25 (owner: delete the archived WWII / casemate tanks that are
not in production): the builder code of `jagdtiger`, `jpz_e100`, `sturmtiger`,
`t95`, `isu152`, `isu122s`, `m4a3e8`, `t34_85`, `is2`, `panther_g`, `tiger1`,
`tiger2`, `t30`, `sherman_jumbo`, `pziii_konserwa`, `leichttraktor` and
`q_heavy` left `src/vehicles/profiles/casemate.ts`, `profiles/ww2.ts`
(removed) and `tankFactoryCore.ts`, together with the retired ids' local-only
oracle rows in `tools/procedural-fidelity.html` (deleted 2026-12-09) and
`tools/visual-evaluator-page.html` (deleted 2026-12-09). No tracked third-party file changed: the
licence records above stay as provenance history, and the `jpz_e100` donor
template remains the combat row `jpz_e100` is cloned from.

Integration path: `MODEL_SOURCE` community entries in `src/vehicles/specs.ts`
(parametric class-template armor/stats), generalized GLB ingestion in
`src/vehicles/modelLoader.js` (fixed-gun casemates, sibling gun nodes,
bone-rigged turrets, auto-derived yaw/pitch pivots, untextured-asset camo
painting). Icons under `public/icons/<spec id>_*.png` are DERIVATIVE RENDERS
of the models above (the CC-BY rows' attribution covers them).

Losing crawl candidates (all other candidate
downloads) were deleted after judging; the two duplicate Stridsvagn 103
downloads were consolidated into the wesiora re-export above.

### Community wave 2 (print-model crawl, integrated 2026-07-28) — 8 more playables

Second sourcing wave (Sketchfab-mirror + Thingiverse/Printables print models,
panel-judged on re-materialed renders). Same integration rules: garage
carousel + stats credit cards, AI rosters may draw them,
license lines verified on the asset/mirror page at download time and preserved
in `docs/licenses/community/<slug>.LICENSE-RECORD.txt` (Sketchfab assets also
keep the original `license.txt` / API license snapshot alongside). Fused
single-mesh print models ship as fixed-gun TD-class vehicles.

| In-game vehicle (spec id) | Asset | Author | Source | License | File |
|---|---|---|---|---|---|
| KV-2 (`kv2`) | KV-2 heavy tank 1940 | Comrade1280 (https://sketchfab.com/comrade1280) | https://sketchfab.com/3d-models/kv-2-heavy-tank-1940-ba8b84d78c0a42038cf2eaa4210ef296 (via GitHub mirror Tsukimi125/Kaiser-Ray-Tracer, full bundle with original license.txt) | CC-BY 4.0 | the `kv2-full-comrade1280` model (583k→150k tris, textures capped 2K/1K; named hull/turret/tracks/wheels nodes — turret yaw articulates) History: the measurement oracle of the procedural `kv2` until release 261; since release 262 the KV-2 follows historical references (docs/references/tanks/kv2.md) and its spec carries no credit for this print, which remains a local comparison file only. |

Wave-2 losing candidates (all other wave-2
candidate downloads) were deleted after judging.
Notable near-miss: a CC-BY T28 by AtomicArdvark (thingiverse thing:3223947)
ships as an unassembled print plate and was dropped in favor of the T95.

### Community wave 3 (IS-series hunt, integrated 2026-07-28) — 4 more playables

Targeted Soviet heavy-line hunt (Thingiverse via archive.org mirrors +
Printables public API). Same integration rules as wave 2; print STLs were
re-assembled/normalized offline in Blender (turrets auto-seated on rings,
Hull/Turret articulation nodes preserved, re-materialed — the sources are
untextured print models — and camo-painted at load). Full provenance and
license verification per model in
`docs/licenses/community/<slug>.LICENSE-RECORD.txt`.

| In-game vehicle (spec id) | Asset | Author | Source | License | File |
|---|---|---|---|---|---|

Wave-3 losing candidates (`is2-aarontmg`, `is6-wotturret-lawrenceft`) were
deleted after judging along with the rest of
the candidate downloads.

## Variant vehicles — CC-BY 4.0 derivatives

Historical modified versions of on-disk CC-BY 4.0 base models ("variant"
sourcing route, docs/tank-generation/history/modern-roster.md Part 0). Each file is an offline
Blender re-export of the base with the modifications listed below — recorded
here per CC-BY 4.0 §3(a)(1)(B). The files were comparison candidates only and
were deleted on 2026-12-09 (they exist nowhere); the rows stay as the credit record;
playable combat data is registered by `src/vehicles/combatVariantSpecs.ts` and
all three live visuals are first-party procedural builds.

| In-game vehicle (spec id) | Base asset | Author | Source | License | File + modifications |
|---|---|---|---|---|---|
| M1A1 Abrams (`m1a1`) | Abrams M1A2 SEPv3 | dannzjs | https://sketchfab.com/3d-models/abrams-m1a2-sepv3-eb6f5560198740269507e9948376414c | CC-BY 4.0 (https://creativecommons.org/licenses/by/4.0/) — original license records in `docs/licenses/m1a2_sepv3_dannzjs/` | the `m1a1_dannzjs_variant` model — MODIFIED: SEP kit stripped (both RWS bodies incl. CROWS, mast/fin, bustle-rack extension carved; no CITV), manual cupola ring + pintle M2 .50 added; the shipped m1a1_abrams_hc's runtime fidelity fixes baked in (stovepipe/headlight-tower carves, DU cheek plates, roofline caps, GPS doghouse, deck grille panels, bore evacuator + MRS collar, fender lights, whip antennas shortened). Attribution line: "This work is based on \"Abrams M1A2 SEPv3\" by dannzjs, licensed under CC-BY-4.0 — modified (SEP kit removed, M1A1 kit added)." |
| M1A2 Abrams TUSK (`m1a1_abrams_sa`) | Abrams M1A2 SEPv3 | dannzjs | (same as above) | CC-BY 4.0 | the `m1a2_tusk_dannzjs_variant` model — MODIFIED: TUSK kit added (2 stacked ARAT-1 ERA tile rows on both skirts + ARAT-2 wedges forward, loader's three-sided shield with smoked-glass top, CITV pedestal, Tank Infantry Phone box, rear slat cage, belly appliqué plate) over the same baked fidelity fixes; CROWS retained. Attribution line: "…by dannzjs, licensed under CC-BY-4.0 — modified (TUSK kit added)." |
| T-90A (`t90a_2004`) | T-90 | alexxx_xarchenko | https://sketchfab.com/3d-models/t-90-9bb8af8876a6478aa92089eff058d4db (license verified via Sketchfab API record 2026-07-28: "CC Attribution", creativecommons.org/licenses/by/4.0) | CC-BY 4.0 | the `t90a_xarchenko_variant` model — MODIFIED: decimated 304k→148k tris, scale/ground normalized (9.53 m overall, front −Y→glTF +Z), merged by-material meshes split into hull / running-gear / turret / gun with authored TurretPivot→GunPivot articulation nodes, whip antennas compressed, untextured clay re-materialed (mid-green paint + dark gear; camo-canvas painted at runtime via `paintUntextured`). Attribution line: "This work is based on \"T-90\" by alexxx_xarchenko, licensed under CC-BY-4.0 — modified (decimated, re-materialed, turret/gun articulation split)." |

Derivative renders (icons `public/icons/m1a1_*`, `t90a_*`, `m1a2_tusk_*`,
generated 2026-07-28 by tools/genIcons.mjs) are covered by the rows above.
All three ids remain registered playables, but none loads these files or
exposes source-credit metadata as part of its runtime spec. Attribution and
the required modification indication live in this document; authoring tools
may use the files for isolated visual comparison.

### Evaluation record — Type 74 variant (2026-07-28): built, NOT shipped

The roster plans Type 74 (#24) as a variant of `stb1_haphazard` ("STB-1" by
Haphazard0587, https://www.thingiverse.com/thing:2626560, CC-BY label). The
variant WAS built (IR searchlight + .50 cal kit, turret/gun split) but is
withheld from the repo on provenance: the thing's own description presents it
as the tank "from the game World of Tanks" — the same wording that failed the
Maus recovery (thing:2329090, rejected 2026-07-28 as a WoT game rip;
CC-BY label treated as invalid). This conflicts with the earlier wave-2
clearance of the same author's T30/T95/Jagdpanzer E 100 deposits ("original
print-oriented CAD, no game-rip topology" — see
`docs/licenses/community/t30_haphazard.LICENSE-RECORD.txt`). Until the
round verifier reconciles the Haphazard0587 provenance question, no
Haphazard0587 model is used as a variant base. No STB-1-derived file ships in
`public/`; the build script + artifacts remain in the session scratchpad only.
UPDATE 2026-07-28: the Japan roster is now filled by a DIFFERENT model — the
NullOps Type 74 user drop (quarantine, see "User drops" section
and the quarantine table) — the STB-1 rejection above stands unchanged.

## User drops (integrated 2026-07-28) — 3 winners from user-supplied Sketchfab downloads

Source archives were hand-delivered by the user (batch `user-drops`,
normalized GLBs + judging renders retained locally). Textures
recompressed to WebP at <=2k for the shipped copies.

| Vehicle (spec id) | Author | Source | License | Shipped file | Role |
|---|---|---|---|---|---|
| Leopard 2 A6 (`leo2a4`) | buh | https://sketchfab.com/buh-late (user-supplied download) | CC-BY 4.0 | the `leo2a6_buh` model | Retained local comparison print only. The playable is our native procedural Leopard builder; no source mesh or generated source geometry is used at runtime. |
| Type 74 (`type74`) | NullOps | https://sketchfab.com/nullops (user-supplied download) | Sketchfab Standard — QUARANTINE (below) | the `type74-nullops` model | NEW Japan tier-VIII playable (the STB-1 print base stays rejected — see the evaluation record above). Skinned rig: Tower_9 yaw / Gun_7 pitch bones. |
| C1 Ariete (`c1_ariete_preserie`) | DustyMojito | https://sketchfab.com/DustyMojito (user-supplied download) | Sketchfab Standard — QUARANTINE (below) | the `ariete-dustymojito` model (retained local oracle only) | RETIRED model swap. Since 2026-08-11 the playable is an original procedural rebuild; the quarantined GLB is never registered or shipped as the vehicle. |

Other `user-drops` candidates (`m1a2-abrams`, `bergman-pack`) were not part
of this integration round — the m1a2-abrams CC-BY-NC-ND candidate is tabled
in the quarantine section below; the rest stayed local
pending their own integration decisions.

REMOVED (critique round 3, content_breadth audit): the `abrams-x` candidate
directory (the `abrams-x` model + `RENDER.png`) was deleted from the repo. It was
the one committed public/ asset with no ATTRIBUTION row and no
LICENSE-RECORD.txt: the re-exported GLB embeds no provenance (Blender I/O
generator only), no source archive remains, and the decimated mesh cannot be
face-count-matched to a Sketchfab source honestly. It was referenced nowhere
in src/, tools/ or index.html (pure shelf-ware). It can return if the user
re-supplies the original download with provenance verified at download time.

### User drops wave 2 (batch `user-drops-recovered`, evaluated 2026-07-28) — comparison references

Source archives are the user's own downloads recovered after a permissions
issue. Provenance
and license records live in `docs/licenses/user-drops-recovered/`. These files
are authoring comparisons only. None is registered by the playable runtime;
the live fleet uses repository-authored procedural geometry.

| Vehicle (spec id) | Author | Source | License | Shipped file | Role |
|---|---|---|---|---|---|
| T-90M (`t90am`) | minehffd | https://sketchfab.com/3d-models/t-90m-2e31a3cf16b04f0180b9387df5198c9a (user-supplied download) | CC-BY 4.0 (stamped in asset.copyright + scene extras) | the `t90m_minehffd` model | Local silhouette and articulation comparison for the native T-90M family; never loaded as playable geometry. |
| Char Leclerc (`leclerc_s2`) | andertan | https://sketchfab.com/3d-models/char-leclerc-84a0918d2f534c2eb003ab3cb3029c03 (user-supplied download) | CC-BY 4.0 | the `char_leclerc_andertan` model | Local silhouette and articulation comparison for the native Leclerc family; never loaded as playable geometry. |
| Leopard 2A4 (`leo2a2`) | m_bergman | https://www.thingiverse.com/thing:4718232 (user-supplied download) | CC-BY-NC-SA — QUARANTINE (below) | the `leo2a4_bergman` model | Local-only comparison for the native Leopard 2A4; never registered or shipped in the public artifact. |
| BMP-2 (`bmp2`) | m_bergman | same pack | CC-BY-NC-SA — QUARANTINE (below) | the `bmp2_bergman` model | Local-only comparison for the native BMP-2; never registered or shipped in the public artifact. |
| BMP-1 (`bmp1`) | m_bergman | same pack | CC-BY-NC-SA — QUARANTINE (below) | the `bmp1_bergman` model | Rejected runtime candidate; no playable spec is registered. |
| M1128 Stryker MGS (`m1128`) | m_bergman | same pack | CC-BY-NC-SA — QUARANTINE (below) | the `m1128_mgs_bergman` model | Rejected runtime candidate; no playable spec is registered. |
| M1296 Stryker Dragoon (`m1296`) | m_bergman | same pack | CC-BY-NC-SA — QUARANTINE (below) | the `m1296_dragoon_bergman` model | Rejected runtime candidate; no playable spec is registered. |

Losing wave-2 candidates (m_bergman leo2a4_v/leo2a6/m1a1_aim — redundant with
better shipped models — and brdm2/btr70/cougar_6x6/lav25, judged below the
playable bar) were deleted with the source archives after extraction.

### User drops wave 4 (batch `user-drops-recovered` final sweep, integrated 2026-07-28)

Same batch and rules as wave 2 above (user's own recovered downloads;
provenance + license records in `docs/licenses/user-drops-recovered/`).
The retained assets are CC-BY 4.0, license-verified against the Sketchfab API — no
new quarantine entries.

| Vehicle (spec id) | Author | Source | License | Shipped file | Role |
|---|---|---|---|---|---|
| Tank T-80U (`t80uk`) | javanilga | https://sketchfab.com/3d-models/tank-t-80u-ebf4b55eeabb421cbf2758a2ec948439 (user-supplied download) | CC-BY 4.0 (also stamped in the GLB's asset.extras) | the `t80u_javanilga` model | REPLACES the procedural T-80U model (modern2.ts gameplay stats unchanged). Authored turret + gun nodes; 10 roof-accessory root siblings reparented into the turret offline, whip antenna removed (height-clamp rule). 28,141 tris, 1024/512 PNG textures. |
| KF51 Panther - Woodland (`kf51_evo`) | GRIP420 (model + textures by David Falke) | https://sketchfab.com/3d-models/kf51-panther-woodland-4764a740867c4ea697df8011e7d5bf63 (user-supplied download) | CC-BY 4.0 | the `kf51_grip420` model | Local comparison oracle for the native KF51 family registered by `kf51Specs.ts`; never loaded as playable geometry. Fully articulated authored turret > gun > MG chain, 63,016 tris. |

The remaining batch contents (t-90m / char-leclerc / bergman-p1 shipped-source
folders from wave 2, this wave's three source archives, and the stray original
the `tank_t-80u` model) were deleted from the gitignored drop area after integration.

### AFV oracle drop (2026-08-04) — M2 Bradley, CC-BY 4.0

Owner-downloaded for the AFV program (owner directive: "show the bradley
bmp and more of the afv types some love"). Used as the `m2a2_bradley`
geometry-gate ORACLE (local measurement reference via
LOCAL_REFERENCE_OVERRIDES); NOT registered as a shipped visual. CC-BY 4.0
permits shipping later with the credit line if the owner chooses.
License/author/source are embedded in the GLB's own `asset.extras`
(generator Sketchfab-16.68.0) and verified from the binary at integration.

| In-game vehicle (spec id) | Asset | Author | Source | License | File |
|---|---|---|---|---|---|
| M3A2 Bradley (`m3a2_bradley`, oracle only; the M2A2's until the 269 turret swap) | M2 Bradley IFV | 42manako | https://sketchfab.com/3d-models/m2-bradley-ifv-ab022158ab5f4fbfa55d4142db7595ab | CC-BY-4.0 (embedded: "CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)") | the `m2_bradley_ifv` model (nodes: body_lod0 hull, turret_lod turret+25mm, treads_lod, bagsbagsba stowage; ground y=0, z long) |

Release 268: the M3A2 Bradley (`m3a2_bradley`) carried the first-party M2A2 turret as main built it at 7cc204ab32, whose
numbers were measured against this oracle, extracted and mirrored (`src/vehicles/profiles/bradleyClassicTurret.ts`). Since
269 the M2A2 carries it and the M3A2 the turret measured from the owner's supplied model. Both are procedural like the
rest of the fleet: no source mesh, texture or vertex data enters runtime or public output. Since 270 the comparison
registration follows that swap: this oracle measures the M3A2 (its turret is the one this print shows), and the M2A2 proves
its photo packet (`docs/references/photos/m2a2-bradley-20261106.json`).

### User drops waves 5–7 (recovered fleet, integrated 2026-07-29) — local-only models

These models came from the owner's recovered download folder. They are enabled
only in the private/local runtime. `VITE_PUBLIC_BUILD=1` keeps their gameplay
specs but omits the restricted model-source rows; the vehicles use built-in
procedural family visuals and icons instead. `tools/strip-nc-assets.mjs` removes
their GLBs and derivative icons from public artifacts. This conservative
quarantine is required because most direct archives did not retain a verifiable
license/author record.

| Group | Vehicles / spec ids | Source and license state | Local files |
|---|---|---|---|
| Tejas V. M1A2 | `m1a2_tejas` | https://sketchfab.com/3d-models/m1a2-abrams-c85846177bfc4018b6a8f3b40754655c — CC BY-NC-ND 4.0. Historical comparison source only; the normalized adaptation and derivative icons were deleted and are no longer registered. The CC-BY dannzjs M1A2 remains the flagship. | Retired; no local model or derivative icon files retained. |
| Mortavex AbramsX | `abramsx` | Owner-supplied archive; https://sketchfab.com/Mortavex identifies the author, but the recovered file did not retain a redistribution-clearing license record. | the `abramsx-mortavex` model, `public/icons/abramsx_*.png` |
| Direct recovered archives | `challenger1_mk2`, `chieftain3`, `fv510`, `leo2_revolution`, `leo2a4_v`, `leo2_improved`, `m1a1ha`, `m1a1_abrams_aim`, `m60a1`, `pt91m`, `merkava1b`, `merkava2b`, `merkava2d`, `merkava3b`, `merkava3c`, `merkava3_baz`, `merkava4b`, `t62_1975`, `t64bv1`, `t72b_1987`, `t72b3m_2022`, `t72bu_1989`, `t90sm_2013`, `type90_kyumaru`, `t90a_2006` | Owner-supplied source archives, kept locally. Original download URLs/licenses were not preserved sufficiently for redistribution clearance; local-only quarantine. | the recovered `<id>` models (deleted 2026-12-09); derivative icons `public/icons/<id>_*.png` |
| m_bergman part 1 second pass | `is3_bergman`, `isu152`, `isu122s`, `centurion3`, `centurion5_2`, `comet`, `challenger_cruiser`, `charioteer`, `leopard2_proto`, `m1a1_aim`, `m46_patton`, `m47_patton`, `m26_pershing`, `m45_patton`, `m60a3` | https://www.thingiverse.com/thing:4718232 — CC BY-NC-SA, original Solidworks/Parasolid print masters. Local-only NC-SA quarantine. | the `{bergman_is3,isu152,isu122s,centurion3,centurion5_2,comet,challenger_cruiser,charioteer,leopard2_proto,m1a1_aim,m46_patton,m47_patton,m26_pershing,m45_patton}` model; `m60a3` reuses recovered `m60a1` model; matching icons |

Technical rejection record: the pack file labelled `M60A3 complex` is an M60
machine-gun receiver, not an M60A3 tank. Its mistakenly generated GLB was
deleted; the original source archive remains untouched. The playable M60A3
therefore uses the recovered M60A1 visual as the nearest honest family model.

### User drops wave 8 (scout-gen2 MBT generations, integrated 2026-08-01)

Twelve cold-war/gen-2 MBT-generation vehicles from the scout-gen2 candidate
round. Reference packets: `docs/references/tanks/scout-gen2-*.md`; per-folder
provenance records were kept beside the downloads
(anonymous downloads, no accounts; per-candidate game-rip checks recorded
there). STLs were baked to comparison GLBs by `tools/build_gen2_tanks.sh` /
`build_gen2_tanks.py`; gameplay specs are redistribution-safe code
(`src/vehicles/supplementalFleetSpecs.ts`, nearest-researched-donor pattern)
and every playable now uses first-party procedural geometry. The historical
inputs fall into two license classes:

**Redistributable comparison class (CC BY / CC BY-SA)** — retained for offline
measurement and authorship evidence; no GLB or source credit is a playable
runtime path:

| Vehicle / spec id | Author | Source | License | Files |
|---|---|---|---|---|
| Type 59 (`type59` — stats are the Type 59's; the mesh is the author's Type 69, same WZ-120 family silhouette) | LastTriarius | https://www.thingiverse.com/thing:6192142 | CC BY 4.0 | the `type69_lasttriarius` model, `public/icons/type59_*.png` |
| AMX-30B (`amx30`) and AMX-30B2 (`amx30b2` — same source model, B2 fittings) | Captain_Ahab_62 (Richard Honeycutt) | https://www.thingiverse.com/thing:3602722 | CC BY 4.0 | the `{amx30b_ahab,amx30b2_ahab}` model, `public/icons/{amx30,amx30b2}_*.png` |
| M48 Patton (M48A5) (`m48a5_patton`) | ATModeler | https://www.thingiverse.com/thing:5964554 | CC BY 4.0 | the `m48a5_atmodeler` model, `public/icons/m48_*.png` |
| M60A2 Starship (`m60a2`) | Captain_Ahab_62 (Richard Honeycutt) | https://www.thingiverse.com/thing:3063170 | CC BY 4.0 | the `m60a2_ahab` model, `public/icons/m60a2_*.png` |
| Vickers MBT Mk.1 (Vijayanta) (`vickers_mk1`) | JackTheTinkerer | https://www.thingiverse.com/thing:5523615 | CC BY 4.0 | the `vickers_mk1_jack` model, `public/icons/vickers_mk1_*.png` |

**Quarantine class (NC-SA — LOCAL-ONLY, see the PERSONAL-USE / NC QUARANTINE
section below)** — never registered as runtime sources. Public builds keep the
first-party procedural gameplay rows and `tools/strip-nc-assets.mjs` deletes
the GLBs, derivative icons, and whole `candidates-gen2/` source tree:

| Vehicle / spec id | Author | Source | License | Files |
|---|---|---|---|---|
| T-54 (`t54`), T-80 (`t80`), T-80B (`t80b`), T-80BV (`t80bv` — full-ERA mesh, the roster's closest silhouette proxy for the T-80BVM) | m_bergman (Marco Bergman) | https://www.thingiverse.com/thing:4718232 | CC BY-NC-SA 4.0 (Thingiverse license marker; the author's custom note only narrows "commercial" to selling prints) | the `{t54,t80,t80b,t80bv}` model, `public/icons/{t54,t80,t80b,t80bv}_*.png` |
| T-84 Oplot (`t84`) | LastTriarius (remix of ThudOne thing:4885197 + m_bergman T-80 parts) | https://www.thingiverse.com/thing:6178654 | Labeled CC BY 4.0 — **effective CC BY-NC-SA 4.0** (license chain, note below) | the `t84` model, `public/icons/t84_*.png` |

License-chain note (t84): LastTriarius labels the T-84 remix CC BY 4.0, but
both remix parents — ThudOne thing:4885197 and the m_bergman thing:4718232
T-80 parts — are CC BY-NC-SA, and ShareAlike terms carry through to the
combined work regardless of the remix's own label. The t84 is therefore
treated as CC BY-NC-SA (local-only NC quarantine), exactly like its
bergman-derived siblings above.

- `public/icons/*.{png,webp}` — 9 generated assets per roster tank (three
  shaded views, two silhouettes, armor/module/crew diagrams, and markings) rendered
  from the shipped models and their gameplay armor volumes by
  `npm run tank:assets` (tools/icons-page.html studio scene). The nine
  `m1a2_*` assets are
  DERIVATIVE RENDERS of the CC-BY-4.0 "Abrams M1A2 SEPv3" by dannzjs, and the
  community-vehicle icons (`strv103_*`, plus wave 2: `kv2_*` until release 261 — since 262 they render the
  history-built first-party KV-2 — the other wave
  1-3 community-study icons retired with their hulls on 2026-09-23 — plus user
  drops 2026-07-28: `leo2a6_*` (CC-BY buh), `type74_*` and `ariete_*`
  (QUARANTINE — see the section below), plus user drops wave 2 (recovered):
  `t90m_*` (CC-BY minehffd), `leclerc_*` (CC-BY andertan), and `leo2a4_*`,
  `bmp2_*`, `bmp1_*`, `m1128_*`, `m1296_*` (m_bergman — QUARANTINE), plus user
  drops wave 4: `t80u_*` (CC-BY javanilga),
  `kf51_*` (CC-BY GRIP420/David Falke), plus the 42 local-only wave 5–7 icon
  sets listed immediately above, plus user drops wave 8: `t44_*` (CC-BY-SA
  Foxygamer142), `type59_*` (CC-BY LastTriarius), `amx30_*`/`amx30b2_*`/
  `m60a2_*` (CC-BY Captain_Ahab_62), `m48_*` (CC-BY ATModeler),
  `vickers_mk1_*` (CC-BY JackTheTinkerer), and `t54_*`/`t80_*`/`t80b_*`/
  `t80bv_*`/`t84_*` (m_bergman / LastTriarius remix — QUARANTINE)) are
  derivative renders of the community assets tabled above —
  those rows' attribution covers the derived images. All other icons render
  100% procedural geometry (no third-party content).
- `public/icons/hero/<id>-{480,960}.avif`, `<id>-480.webp` and `hero-cards.json` — the tank hero cards'
  transparent 3/4 tank layers and their manifest, rendered from the shipped first-party procedural
  builds by `tools/genHeroCards.mjs` (tools/hero-cards-page.html studio scene) and encoded by
  `tools/hero-cards-compose.mjs`: first-party Reserved Content (NOTICE.md). The `flag-*` layers in the same
  directory derive from the flag-icons SVGs (MIT, row above).
- `public/maps/*.webp` and `public/maps/thumbs/*.webp` — native-4K battlefield
  hero images plus lightweight picker derivatives for all shipped maps,
  captured from the game's own deterministic render; derivative only of this
  repo's procedural world + the CC0 texture sets listed above (no attribution
  duty for CC0).

## Audio (public/audio/) — generated for this project with ElevenLabs; no sampled third-party recordings

The sound engine (`src/audio/audioEngine.ts`) plays two on-disk asset
families, both generated for Claude of Tanks in the SFX redesign round of
2026-10-02 and mastered by this repo's own tools. It synthesizes nothing:
since 2026-10-03 the alarms, radio keying, weight layers and loading bed that
were once generated live are recordings in the same family.

| Asset | Author/Method | Source | License | Files |
|---|---|---|---|---|
| Sound effects (418 assets, 684 variant files): weapon reports by bore class (rifle and heavy machine guns, 20–50 mm autocannon, 90–152 mm cannon, ATGM and rocket launches) with close and distant banks and the punch under them, gun tails per environment, interior reports; flybys and near-miss cracks; armor impacts by result and calibre with distant banks, ERA, HE, ground and water impacts per surface; vehicle destruction, cook-off and wreck fires and the low-passed weight under blasts and hull hits; eight engine families × idle/low/mid/high/start, track sets per surface and speed, drivetrain whines, gear, brake, suspension, turret and loader mechanisms; equipment (smoke, repair, extinguisher, first aid), collisions and props (every world kind by `src/audio/propSounds.ts`: telegraph poles, carts, straw, tents, steel topples, clay jars, loose drums, the fuel drum's blast); map ambience beds, layers and spot sounds; landmark bells (Western and Orthodox); period aircraft flyovers; radio keying and net static, cabin alarms and the heartbeat, interface sounds and the loading bed; FPV drone and AC-130 gunship aircraft; stingers | Generated by this project with the ElevenLabs Sound Effects API (`eleven_text_to_sound_v2`) from original prompts in `tools/audio/sfx-catalog.mjs` (`tools/audio/generate-sfx.mjs`), several candidates per asset, then measured, scored and selected by `tools/audio/build-sfx.mjs` (onset, single-shot, decay, loop-seam, loudness and spectral-weight checks in `tools/audio/sfx-qa.mjs`: guns and blasts are picked for low end, the interface and mechanisms for staying dark; the interface set, stingers and light foley were regenerated 2026-10-02 as heavy, low, mechanical sounds) and mastered locally (`tools/audio/master.mjs`: trim, fades, mono fold where appropriate, loudness normalization, wrap-padded loops, a low-pass for the weight layers) → WebM/Opus | ElevenLabs API under the owner's paid Creator subscription; generation ledger kept locally at `~/.cache/cot-elevenlabs/ledger.jsonl` (prompt, model, duration, credits per request) | ElevenLabs output generated on a paid plan, which ElevenLabs' Terms of Service license for commercial use; re-check those terms before commercial distribution | `public/audio/sfx/<group>/*.webm`, manifest `src/audio/sfxManifest.generated.ts` (19.8 MB total; loaded on demand per battle); the 2026-10-06 revival round's twenty assets were generated with the owner's ElevenLabs key and are measured as shipped in `tools/audio/sfx-loudness.json` |
| Crew radio voice lines (198 lines × 38 languages, one to four takes each: battle envelope, spotting by bearing, the fire command and its answers (identified, re-engage, cease fire, over and short), shot results, kill confirms, ammunition and reload calls, incoming hits, APS and ERA, every module and crew casualty, repairs, rollover and wading, enemy smoke, team status, match-mode objectives, each mode's own opening, moments and results, the tank's own systems (smoke, roof gun, suspension, the drone's launch, battery, link, recovery and loss), the AC-130's weapons, supply drops and close-air-support fire control, and the commander's "Let me think step by step" with the gunner's answer) | Original scripts written for this project in American and British English, German, Russian, Ukrainian, Chinese, French, Swedish, Japanese, Korean, Italian, Polish and Hebrew, since 2026-11-03 Danish, Brazilian Portuguese, Australian English and Afrikaans, and since 2026-11-04 the 21 crews of languages with no country in the game: Spanish of Spain and of Latin America, European Portuguese, Dutch, Norwegian, Finnish, Greek, Czech, Hungarian, Romanian, Turkish, Arabic, Persian, Hindi, Urdu, Bengali, Indonesian, Malay, Vietnamese, Thai and Filipino (`tools/audio/crew-lines.json`), spoken with ElevenLabs text-to-speech (`eleven_v4` with controlled delivery tags at stability 0.6; rewritten 2026-10-02 into a terse procedure register) by the Voice Library voices below (`tools/audio/crew-voices.json`, cast by `voice-casting.mjs` / `voice-audition.mjs`); every take is round-tripped through ElevenLabs speech-to-text (`scribe_v2`) and regenerated when the transcript drifts from the script (up to three attempts, best kept), then mastered locally (`tools/audio/build-voices.mjs`). The radio character (band limit, compression, drive, damage dropouts) is applied live by `src/audio/crewRadio.ts`, keyed with the recorded radio sounds above | ElevenLabs API under the owner's paid Creator subscription (same local ledger); the 2026-11-03 Danish, Brazilian, Australian and Afrikaans packs under the same account, whose plan the API reports as a grant tier (as are the 69 lines and 20 takes of crew-lines-269 in every pack, and the 21 packs of crew-languages-270 with their 336 Air Support takes of 2026-11-09) | As above; Voice Library voices are used under ElevenLabs' Terms of Service and each voice's library sharing terms | `public/audio/voice/<lang>/*.webm`, manifest `src/audio/voiceManifest.generated.ts` (2.69–3.66 MB per language, 38 languages; only the crew's pack loads) |

Voice Library voices (ElevenLabs voice ids; commander / crew per crew language; recast 2026-10-02 to serious,
mature voices after the first cast read as too game-like):

| Crew | Commander | Crew |
|---|---|---|
| American English (en-US) | Adam - American, Dark and Tough (`IRHApOXLvnW57QJPQH2P`) | James - Husky, Engaging and Bold (`EkK5I93UQWFDigLMpZcX`) |
| British English (en-GB) | Peter Baker - Deep, Clear and Mature (`Ix8C14HEHgIQkJswik2o`) | Adam - Steady, Rich and Round (`Gsndh0O5AnuI2Hj3YUlA`) |
| German (de) | Anton - Formal and Strong (`Ay1WwRHxUsu3hEeAp8JZ`) | Thomas Schendel - Authoritative and Calm (`Fghah4fztZORbiKfIGAs`) |
| Russian (ru) | Artem Lebedev - Captivating and Engaging (`rQOBu7YxCDxGiFdTm28w`) | Arthur - Deep, Elegant and Clear (`iYMRkaJMA0qIuY9moBHL`) |
| Ukrainian (uk) | Bogdan - Melodic and Calm (`jn6ifzU1eO5tfUZ2ZJVg`) | Alex - Warm Storyteller (`0p9W8EFOJbkw3zD1oNop`) |
| Chinese (zh) | Jordan Li - Calm, Natural and Grounded (`EttSxNTvxX50EUdRPQQl`) | Adam Li - Deep, Steady and Calm (`hZTuv9Zqrq4yHYrEmF1r`) |
| French (fr) | Nicolas Petit - Deep Narrator (`2AGrjHJgmTgUqzy68M9W`) | Adrien - Deep, Comforting and Warm (`TTtB1x9U8PF0Vgf20IAP`) |
| Swedish (sv) | Brage - Nordic Storyteller (`nEJYXtiAMFuP7hh9yoi4`) | Adam Composer - Resonant and Smooth (`x0u3EW21dbrORJzOq1m9`) |
| Japanese (ja) | Koichi - Japanese Deep Calm Narrator (`H8ZPDxbrPcks5hEsi2fq`) | Hatake Kohei - Warm, Smooth and Husky (`sRYzP8TwEiiqAWebdYPJ`) |
| Korean (ko) | Marcus - Baritone(Stoic) (`ibCGc01503OQd2R6i1n1`) | Kim - Neutral, Steady and Calm (`8yL2rVx40vjDeu5pTbg6`) |
| Italian (it) | Luca Brasi - Potente, Deep and Low (`UlwxMDtxqMDYmG6pk2q6`) | Giulio - Calm & Authoritative (`wNIMZNAVa95a3UpgwWJr`) |
| Polish (pl) | Arkadiusz - Dark, Calm and Imperative (`NVY0keDZfvfaxrTUzhSK`) | Ksawery - Cold, Guttural, and Steady (`bX8ZXtFbQtanSpI1KPZ1`) |
| Hebrew (he) | Amit - Calm, Curious Narrator (`uwHajH4FhtzVp6X17pr7`) | Tomer - Calm, Curious Narrator (`yGpVFXFoImvRvaURKypy`) |
| Danish (da), cast 2026-11-03 | Claus Christensen (`KLwMtB9otYg9CFf7AUWc`) | Peter - Natural, Crisp and Clear (`qhEux886xDKbOdF7jkFP`) |
| Brazilian Portuguese (pt-BR), cast 2026-11-03 | Eliel - Deep, Gravly and Commanding (`y3X5crcIDtFawPx7bcNq`) | Cassio Cruz - Confident and Direct (`TY3h8ANhQUsJaa0Bga5F`) |
| Australian English (en-AU), cast 2026-11-03 | Steve Hogan - Australian deep tone (`9B2Vd5yQ7rKaqNmzGdy1`) | CS New (`tWGXkYJGea4wMBN4mLD1`) |
| Afrikaans (af), cast 2026-11-03 | Charles Onselen - Deep and Inviting (`IT5cb4lfodSX8eyXUzyO`) | Frederik - Corporate Resonant Narration (`oCiGCF0Ba08sC5DE7Cfe`) |
| Spanish, Spain (es-ES), cast 2026-11-04, no country in the game | Jesus - Firm, Deep and Reassuring (`5IDdqnXnlsZ1FCxoOFYg`) | Mario - Warm, Solid and Agile (`DZyrV4biPT5EX8YED3PT`) |
| Spanish, Latin America (es-419), cast 2026-11-04, no country in the game | God - Deep, Powerful and Authoritative (`HNSF1CTQmub252yhXROX`) | Edoardo - Dark, Measured, Natural (`YqZLNYWZm98oKaaLZkUA`) |
| European Portuguese (pt-PT), cast 2026-11-04, no country in the game | Luis - European Portuguese (`ejarTsrf33xoVlH9hMuy`) | Carlos - Radio Narrator (`yLNlwWeETM7NDHPI4qEL`) |
| Dutch (nl), cast 2026-11-04, no country in the game | Remko - Calm Dutch Narrator (`vjeU1L5RIGPyrwuboFwz`) | Eric - Engaging Commercial Storyteller (`vY9oBYvK4JJ9fCOB5lmn`) |
| Norwegian (no), cast 2026-11-04, no country in the game | Magnus - Steady & authentic character (`ei6ah5sRupNv5tIBtewr`) | Dennis - Clear and Pleasant (`s2xtA7B2CTXPPlJzch1v`) |
| Finnish (fi), cast 2026-11-04, no country in the game | Ville - Serious and Condescending (`XFCwH7g0WlOZiFnelted`) | Kyosti - Convincing & Calm (`3ubwqE3ki2fsQffhmJC3`) |
| Greek (el), cast 2026-11-04, no country in the game | Miltiadis - Deep, Clear (`YjbHBTWH8WkGAhNrkp0i`) | Christos - Casual, Calm and Serious (`PaZ8laODC1yRxHTPYJFh`) |
| Czech (cs), cast 2026-11-04, no country in the game | Jakub - Deep manly movie (`bfy52CN42mIGk4Q8TZV5`) | Lukas - Calm, Neutral and Educational (`nc9b7RT3BfcdfXYGv9uO`) |
| Hungarian (hu), cast 2026-11-04, no country in the game | Erik - Deep Hungarian Baritone (`A9fIUjJSvi6o6ft9W7Eh`) | Gábor - Warm, Natural and Confident (`7B7mSWflzRSaO1yGeJH6`) |
| Romanian (ro), cast 2026-11-04, no country in the game | Jora Slobod - Calm, Deep and Reassuring (`OlBp4oyr3FBAGEAtJOnU`) | Denis - Deep & Professional (`Ln7USjRMilsx2J6nwiCP`) |
| Turkish (tr), cast 2026-11-04, no country in the game | Kadir Kayışcı - Deep, Mature and Soft (`j82ax9yhzfYwq9lDvRWL`) | Ahmet - Steady, Confident and Deep (`ZsYcqahfiS2dy4J6XYC5`) |
| Arabic (ar), cast 2026-11-04, no country in the game | Saud - Deep, Formal and Clear (`3nav5pHC1EYvWOd5LmnA`) | Rawi - Calm & Clear Fusha Narrator (`F2jHHIMyJTh1pdwoLzNQ`) |
| Persian (fa), cast 2026-11-04, no country in the game | Aran - Parsi (`PEdcOLzbXYhL8IKOswXB`) | Arash - Clear, Confident Narrator (`Mn0jJ3FC9Ijz7lQe8ELI`) |
| Hindi (hi), cast 2026-11-04, no country in the game | Taksh - Calm, Serious and Smooth (`qDuRKMlYmrm8trt5QyBn`) | Raghav - Calm, Confident and Engaging (`4BoDaQ6aygOP6fpsUmJe`) |
| Urdu (ur), cast 2026-11-04, no country in the game | Amjid - Urdu Documentary Narrator (`vH5LP38dcYJ3CIbC2rKX`) | Naqsh - Documentary (`L1f58R08RFtEqY28c3BT`) |
| Bengali (bn), cast 2026-11-04, no country in the game | Rakib - Deep, Authoritative (`VizHiwkPO7hXc967v4tE`) | Ashwat - Calm, Pleasant Storyteller (`1JOQMQINvsOLiEu2pZFd`) |
| Indonesian (id-ID), cast 2026-11-04, no country in the game | Mizani - Diplomatic, Serious and Steady (`xChNffR8mWkGIrdSUYsg`) | Zan - Conversational (`zmqLb9Ysr8fUvDD7hXK8`) |
| Malay (ms), cast 2026-11-04, no country in the game | Daud M - Deep & Confident Narrator (`VbhRlZCHaUh9hxeUyRBD`) | Ahmad Yusuf (`TXfZrONKsgH1CoxNoMuO`) |
| Vietnamese (vi), cast 2026-11-04, no country in the game | Quang Toan - Deep Vietnamese Storyteller (`ZsjEJaLQy3sgvwxicmDx`) | Hai Ly - Deep, Serious and Resonant (`7hsfEc7irDn6E8br0qfw`) |
| Thai (th), cast 2026-11-04, no country in the game | Songkran - Calm & Humble (`xYmBpJREC3WfqEFpbPvO`) | Nook - Native (`0CcQkRq8QY9wJYlEFyzz`) |
| Filipino (fil), cast 2026-11-04, no country in the game | Kalma - Calm & Deep (`pdyi3luhbIqZo983cuhK`) | Kuya VoiceOver - Documentary Narrator (`rVz5W5gAIQHsFZox2HtT`) |

Regenerating needs an ElevenLabs key in `ELEVENLABS_API_KEY` or a file named
by `ELEVENLABS_API_KEY_FILE`; the key is never stored in the repo, and only
the generated files ship (no client ever calls ElevenLabs). Responses are
cached under `~/.cache/cot-elevenlabs/`, so a rebuild with unchanged prompts
spends no credits.

Earlier rounds (retired 2026-10-02): the procedural combat set from
`tools/make-sfx.mjs` (29 files) and the Piper TTS announcer from
`tools/make-voices.mjs` (82 files, `en_US-joe-medium`, CC0 dataset) were
removed with their tools; no file from either ships.

## PERSONAL-USE / NC QUARANTINE (remove before any public distribution or commercialization)

Assets in this section are licensed NonCommercial (and/or NoDerivs) or
personal-use only. They are acceptable in this private project but MUST be
deleted (files + icons + any derivative renders) before the game is ever
distributed publicly or commercialized.

NOTE: `npm run build` excludes this entire block
automatically — it sets `VITE_PUBLIC_BUILD=1` (quarantine-path model sources are never
registered; recovered gameplay rows remain on procedural family fallbacks) and then runs
`tools/strip-nc-assets.mjs`, which deletes
`dist/models/tanks/community/{quarantine,recovered}/**`, the local-only
Tejas/AbramsX GLBs and derivative icons, plus the candidates trees, and
fails the build if any registered playable still references a stripped path.

| Asset | Author | Source | License | Files | Notes |
|---|---|---|---|---|---|
| M1A2 Abrams (user drop, batch abrams-suspects 2026-07-28) | Tejas V. (@tejasv_) | https://sketchfab.com/3d-models/m1a2-abrams-c85846177bfc4018b6a8f3b40754655c | CC BY-NC-ND 4.0 | the `{m1a2-abrams` model,RENDER.png,LICENSE-RECORD.txt}` | Original artist work (Blender + Substance, ArtStation-linked; identity confirmed by exact 1,253,928 face-count match vs Sketchfab API). ND: the decimated GLB is an adaptation — never redistribute. Candidate to replace the shipped CC-BY dannzjs `m1a1_abrams_hc` GLB in-game; if adopted, the CC-BY model remains the only one shippable publicly. |
| Type 74 (local comparison drop) | NullOps | https://sketchfab.com/nullops (user-supplied download) | Sketchfab Standard (free download; author states 'feel free to use however you like' but the license is not CC) | quarantined comparison copies only | **NOT PLAYABLE GEOMETRY.** The active Type 74 is repository-authored procedural construction; no mesh, converted vertex data or source-backed wrapper enters runtime. |
| C1 Ariete (local comparison drop; model swap retired 2026-08-11) | DustyMojito | https://sketchfab.com/DustyMojito (user-supplied download) | Sketchfab Standard (free download; use-in-project OK, no raw redistribution — not CC) | local comparison only | The playable uses our earlier authored procedural `buildAriete`; `MODEL_SOURCE.c1_ariete_preserie` is disabled. The comparison was never copied into the builder. No mesh, vertex, texture, material, rig or derived conversion enters the playable. |
| M48A5 Patton (owner-supplied comparison drop, 2026-10-27, `m48a5_patton`) | ater.studio | https://sketchfab.com/3d-models/m48a5-patton-54472c743ee3489994b0d638c14789f4 (owner download) | Sketchfab Standard (not CC; no raw redistribution) | gitignored local oracle `m48a5_patton_ater` (sha256 a7c370976e97612da398735573f810984c48ff57df125c05208971064089c7fc) | **NOT PLAYABLE GEOMETRY.** Release 262 measurement reference for the M48A5 rebuild (the owner: "use this patton for the m48"); the playable is the first-party `profiles/pattonCast.ts` casting. It replaces the ATModeler print as the registered comparison oracle. |
| T-84BM Oplot-M (owner-supplied comparison drop, release 262, 2026-10-27) | 42manako | https://sketchfab.com/42manako ("Ukrainian T-84BM Oplot-M", owner download) | CC BY-NC 4.0 | gitignored lane copy the `ukrainian_t-84bm_oplot-m` model; source receipt in `docs/references/tanks/bm_oplot_m.md` | **LOCAL-ONLY measurement and visual reference** for the first-party procedural `bm_oplot_m` and `bm_oplot_t` (profiles/oplotBM.ts). No source mesh, texture, material, rig, converted vertex data or derivative payload enters runtime or public output. Raw drop SHA-256: `761c8698003c6729f5fe6ed719eafa437be95b13694734375084977ae75a3d8f`. |
| Ares APC (owner-supplied comparison drop, 2026-09-18) | 42manako | https://sketchfab.com/3d-models/ares-apc-7e208e5b566c4313aa74ae7635927768 | CC BY-NC 4.0 | gitignored local oracle `ares_apc_x_source`; source receipt in `docs/references/tanks/ares_apc_x.md` | **LOCAL-ONLY measurement and visual reference.** The playable Ares is a first-party procedural reconstruction; no source mesh, texture, material, rig, converted vertex data, or derivative payload enters runtime or public output. Raw drop SHA-256: `6898ae8fd7a65f3b5012657635bcca5ac6c8a82a14ebdb1b8ed2ffbc5015983e`. |
| TANK T-55A (owner-supplied comparison drop, 2026-10-27) | Alex.Ka. | https://sketchfab.com/3d-models/tank-t-55a-b3b39c71e9fa40348b9e7ea3e624ddb1 | CC BY-NC-ND 4.0 | gitignored local oracle `t55a_x_source` (prepared by `tools/source-x-oracle.mjs` (deleted 2026-12-09): the vehicle meshes only, one uniform scale 1.15; canonical SHA-256 `b1f618c9982b08df3e1584903108367713696e17c72ea3f6ab589d2ad90385de`); source receipt in `docs/references/tanks/t55a.md` | **LOCAL-ONLY measurement reference.** The playable `t55a` and the `type59` built on the same construction are first-party procedural code (`src/vehicles/profiles/t54Family.ts`); no source mesh, texture, material, rig, converted vertex data or derivative payload enters runtime or public output. ND: never redistribute the file or an adaptation of it. Raw drop SHA-256: `9144915fd923e0769b1a57d411cd6bec571d23bc519eb7dadcfe2fa01a43554b`. |
| T-64BM1M (owner-supplied comparison drop, 2026-10-27, release 262) | 42manako | https://sketchfab.com/42manako (owner-supplied download, "T-64BM1M") | CC BY-NC 4.0 | gitignored local oracle `t64bm1m_42manako`; source receipt in `docs/references/tanks/t64bm1m.md` | **LOCAL-ONLY measurement and visual reference.** The playable T-64BM1M (`t64bm1m`) and the T-64 base the T-64BV1 and T-64BV mod. 2017 are rebuilt on (`profiles/t64Foundation.ts`) are first-party procedural constructions; no source mesh, texture, material, rig, converted vertex data, or derivative payload enters runtime or public output. Raw drop SHA-256: `c62063d8507a993c4af59cba25cac4cc4995572a859e98c9fc21423fe4c80dfe`. |
| 1:100 Modern Tanks and Vehicles pack — 5 evaluated vehicles (`leo2a2`, `bmp2`, `bmp1`, `m1128`, `m1296`) | m_bergman (Thingiverse) | https://www.thingiverse.com/thing:4718232 (user-supplied download; original Solidworks-drawn wargame print masters — author's own custom license note ONLY narrows "commercial" to selling the prints, the CC-BY-NC-SA grant itself stands) | CC-BY-NC-SA | the `{leo2a4_bergman,bmp2_bergman,bmp1_bergman,m1128_mgs_bergman,m1296_dragoon_bergman}` model, `public/icons/{leo2a2,bmp2,bmp1,m1128,m1296}_*.png` (derivative renders) | Local comparison inputs only. No model source or combat row from this pack is registered at runtime; the public build strips the quarantined files and derivative icons. |
| 1:100 Modern Tanks and Vehicles pack, part 1 (user drop, batch bergman 2026-07-28) | m_bergman (Thingiverse) | https://www.thingiverse.com/thing:4718232 (user-supplied download; LICENSE.txt + README.txt in archive) | CC BY-NC-SA (Thingiverse license marker in archive) | 12 converted candidate GLBs + renders, kept locally (leo2a2, leo2a4_v, leo2a4, m1a1_aim, bmp1, bmp2, m1128_mgs, m1296_dragoon, lav25, cougar_6x6, btr70, brdm2 — the `*_bergman` model) | Original Solidworks-drawn wargame print minis (author ships Parasolid `.x_t` sources alongside every STL — not a game rip). Untextured single-material CAD; hull + yaw-articulated `Turret` pivot authored at ring center, gun fused (virtual pitch). NC-SA: candidates for this private build only — delete all GLBs/renders (and any icons if integrated) before public distribution or commercialization. |
| Recovered fleet waves 5–7 (42 local-only model sets) | Tejas V.; Mortavex; m_bergman; authors not preserved in the remaining direct archives | See “User drops waves 5–7” above | CC BY-NC-ND / CC BY-NC-SA / unverified; all treated as local-only | Retained Mortavex/recovered quarantine trees and their matching five-view icon sets; the retired Tejas adaptation and its icons were deleted. | Model trees and derivative icons are removed by `tools/strip-nc-assets.mjs`; public gameplay rows use distributable procedural family visuals/icons. |
| Scout-gen2 wave 8 NC set (user drops wave 8, integrated 2026-08-01 as specs `t54`, `t80`, `t80b`, `t80bv`, `t84`) | m_bergman (Marco Bergman); LastTriarius (t84 remix of ThudOne thing:4885197 + m_bergman parts) | https://www.thingiverse.com/thing:4718232; https://www.thingiverse.com/thing:6178654 | CC BY-NC-SA 4.0; the t84's CC BY label is governed by its NC-SA remix parents (effective CC BY-NC-SA — see the wave-8 license-chain note) | the `{t54,t80,t80b,t80bv,t84}` model, `public/icons/{t54,t80,t80b,t80bv,t84}_*.png` (derivative renders), raw candidate STLs + source zips, kept locally | Offline comparison inputs only. Runtime specs in `src/vehicles/supplementalFleetSpecs.ts` use first-party procedural geometry; `tools/strip-nc-assets.mjs` removes the recovered files, derivative icons, and candidate tree from public artifacts. |

## FV510 Warrior oracle drop (2026-08-06, owner-downloaded)
- the `fv510_warrior` model — "FV510 Warrior" by
  42manako (https://sketchfab.com/42manako), CC-BY-4.0,
  https://sketchfab.com/3d-models/fv510-warrior-b33ccded031f429ba719228a74a0d22b
  (Sketchfab download, license verified from embedded asset.extras).
  Replaces the shape-divergent the `fv510` model print as fv510's
  measurement oracle. Owner's 2026-08-09 re-drop was byte-identical
  (SHA-256 `d4bcad966b92d0735f0affe65a926502eee9e2a158ff0b35cfe6c443453fa389`).
  The tracked GLB is a deterministic no-triangle-cut semantic repartition
  (Hull/Turret/Gun) with SHA-256
  `8bc9e6c1eb9a73794278cdb9ee4f6de2d540364d4772adc87e9c8224b40a2be6`;
  the active FV510 is our earlier repository-authored procedural build. The
  reference contributes no runtime mesh, converted vertex data or payload.

## SPz Puma oracle drop (2026-08-06, owner-downloaded)
- the `spz_puma` model — "SPz Puma" by 42manako
  (https://sketchfab.com/42manako), CC-BY-4.0,
  https://sketchfab.com/3d-models/spz-puma-8e7d946d4b3d4fdeaf458a3fc4226e1b
  (license verified from embedded asset.extras). NEW VEHICLE: the Puma is
  not yet in the roster — owner order "make the spz puma as well".

## Base-21 oracle wave (2026-08-06, owner-downloaded; licenses verified from embedded asset.extras)
- the `leopard_1a4_photogrammetry_scan` model — "Leopard 1A4 [photogrammetry scan]" by pervonharke, CC-BY-4.0 (leo1a5 family influence + oracle candidate)
- the `t-72b3m_obr._2022` model — "T-72B3M Obr. 2022" by 42manako, CC-BY-4.0 (t72b3m_2022 graduate re-oracle candidate + t72b3 base)
- the `challenger_3` model — "Challenger 3" by 42manako, **CC-BY-NC-4.0** (non-commercial — local measurement/influence only, never ship; NEW-VEHICLE candidate)
- the `challenger_ii` model — "Challenger II" by buh, CC-BY-4.0 (challenger2 oracle)
- the `challenger_1_main_battle_tank` model — CC-BY-4.0, but **NOT
  REGISTERED (measurement-unusable)**: the Sketchfab page is tagged
  createdwithai + world-of-tanks, i.e. AI-generated geometry — not a
  faithful record of the real vehicle. challenger1_mk2 keeps its gate-PASS
  recovered print. Kept in-repo (no rule violation, just unusable).
- the `type-10_main_battle_tank` model — **OWNER-CLEARED 2026-08-06,
  registered (type10_tk_x oracle)**. History: quarantined earlier the same
  day because the uploading account (nazidefenseforceofficial) was
  adjudicated a game-rip poster 2026-07-27 (T-90AM with *_dds ripper
  textures); no per-asset rip evidence existed for THIS file (Sketchfab
  OBJ merge, textured atlas, no ripper-tool markers). The owner
  adjudicated the hold ("build the type 10 and challenger 2 as a
  priority using the real glbs") — un-quarantined from
  the local candidates and registered in the four harness maps. The owner's
  2026-08-10 `type-10-main-battle-tank.zip` is the same source export: nested
  OBJ SHA-256
  `c95211bba65d883700671373816c182c749f1973b638c42d21a562f244d686c5`;
  ZIP SHA-256
  `22bf48234c20edad51c9087dc4c02b99156c687af6a326533275eca9953d7468`.
  The pristine GLB remains unchanged at SHA-256
  `2cc5748e4357722fc1c21bf7759ec21c29f84b2cfaf1203b5bee995f4cfeca67`.
  The GLB is now a quarantined visual/measurement comparison only. The active
  Type 10 is our repository-authored `buildType10Native2026`; the former
  converted payload/wrapper was deleted and may not be regenerated.
- the `t-14_armara_uralvagon_factory` model — "T-14 Armara Uralvagon Factory" by 3DYAROSLAV2, CC-BY-4.0, **223MB: exceeds GitHub's 100MB file limit — lives in the gitignored staging area, LOCAL-ONLY; onboarding extracts (small) are committed instead** (object148_proto oracle). Owner-supplied GLB SHA-256 is `02785328797c80090fd0e9c48b5bb6fe8e7a1e3fac4d340138fede6348c8d2b3`. The GLB is a quarantined visual/measurement comparison only. The historical 2026-08-10 converted payload and its generator were deleted; the active T-14 is the repository-authored procedural `buildT14`.
- ~the `leopard_2a4_otco` model~~ — **REJECTED + DELETED 2026-08-06**:
  the live Sketchfab page describes it "Leopard 2A4 OTCO **from War
  Thunder**" (tag: warthunder) — the same asset this file already
  rejected 2026-07-27. THE ONE ABSOLUTE RULE refuses game extractions
  regardless of the uploader's CC-BY tag (type_89 precedent). File
  removed from the repo; leo2a2 keeps its photo-class build and has NO
  oracle. Embedded asset.extras claimed CC-BY-4.0/Jeyhun1985 — a
  reminder that embedded metadata alone is NOT sufficient provenance.
PROVENANCE LAW (reinforced by this wave): embedded asset.extras is a
STARTING point, never proof — the live source page (description, tags,
uploader history) is the authority. Three of these eight failed that
check. Owner ruling on scope: the clean ones are measurement/influence references for our own procedural builds ("its just influences were making our own high quality models off of") — never shipped as game assets. The `type_89_ifv_war_thunder` model drop remains REFUSED (commercial-game extraction; THE ONE ABSOLUTE RULE) — the Type 89 builds from photos.

## Challenger 3 oracle (2026-08-06, owner drop; NEW VEHICLE)
- the `challenger_3` model — "Challenger 3" by 42manako
  (https://sketchfab.com/42manako), CC-BY-NC-4.0: NC = LOCAL-ONLY
  QUARANTINE class per this file's standing rule — measurement/influence
  reference for the challenger3_proto procedural build only; never ships, the
  playable is always the procedural model.
- the `abrams_x_low_poly` model — "Abrams X Low Poly" by
  Mortavex (same author as the registered abramsx oracle), SKETCHFAB
  Standard license: **LOCAL-ONLY QUARANTINE, never ships** — owner-
  supplied 2026-08-07 as the primary AbramsX look reference (§5.08).
- the `type_74_new` model — "Type 74" by NullOps (same
  author as the registered type74 oracle), SKETCHFAB Standard:
  **LOCAL-ONLY QUARANTINE** — owner-supplied 2026-08-07; census shows
  SPLIT mesh nodes (Body/Tracks/...) vs the old fused single-skin —
  candidate to REPLACE the type74 oracle and retire its re-rig
  escalation (onboarding = orchestrator lane). The 2026-08-11 rebuild used
  the owner's local `type_74` model receipt,
  SHA-256 `8cd9eb1a915a4bcba402ba86032a6111cdd8c7e1f5cc1698a5fe50bdbd7c726e`,
  strictly as an ignored visual/measurement oracle. No source mesh, texture,
  armature, animation, material or derivative payload byte is committed or
  redistributed; the shipped playable remains original procedural geometry.
- the TYPE-10 source OBJ behind
  the registered community GLB (owner-supplied 2026-08-07; source
  material, not an instrument).

## KojfDiscord "(Armored Warfare)" series (owner drops, 2026-08-08 — §5.38 priority wave; SEVEN vehicles)
All by KojfDiscord (https://sketchfab.com/KojfDiscord), each carrying a
CC-BY-4.0 tag in asset.extras. PROVENANCE INCONCLUSIVE per the
PROVENANCE LAW: every title names the commercial game Armored Warfare,
and the live pages checked (K2, 2026-08-08) show NO description and NO
tags — the embedded CC-BY tag alone is not proof (type_89/leo2a4
precedent recognizes game-titled uploads as extraction-suspect). Owner
supplied all seven explicitly as modeling references ("fully model a
custom X based on this model"), matching the standing owner ruling:
measurement/influence references for OUR OWN procedural builds — so ALL
SEVEN are **LOCAL-ONLY QUARANTINE, never ship**; every playable is a
procedural build. If the owner wants type_89-strict treatment (delete,
build from photos alone), say so and the files are pulled.
- the `k2_black_panther_armored_warfare` model (47MB GLB)
- the `type_99a2_armored_warfare` model (21MB GLB) — the
  owner's 2026-08-10 copy is SHA-256
  `35024b8262ae065153da0f704f1c42a66b4a8e239a46a525af76ee12c405043f`.
  It is a commercial-game-titled, provenance-inconclusive visual/measurement
  reference only. No source mesh, material, texture, animation, archive or
  derived payload byte ships; the playable Type 99A2 is original procedural
  geometry.
- the `amx-40_armored_warfare` model (31MB GLB)
- the `t-90a_burlak_armored_warfare` model (GLB)
- the `k1a1_kojf` model — RE-BAKED by us (blender obj2glb)
  from the zip's SEMANTIC OBJ source (real turret/cannon/tread nodes);
  original zip retained in ~/Downloads. The owner's 2026-08-10 copy is
  SHA-256 `d2e8eeb7d828b2cff23ee78d54657ebf97935f430151741f4dab8a23cbb6a96d`;
  the ignored GLB oracle is
  `b36b620f868cccbdbc2a874c6967273e2cc712b7df83c6e1bc054ec95bad24a0`.
  Neither source nor derived commercial-game geometry/textures ship.
- the `t90ms_kojf` model — re-baked from OBJ source, same.
- the `t90_kojf` model — re-baked from OBJ source, same.
Textures on the re-bakes are partial (geometry is the instrument).

## §5.248 batch B — "Claude of Tanks Models" folder, 15 drops (owner drop 2026-08-15/16; onboarded 2026-08-17)
Fifteen GLBs from the owner's "Claude of Tanks Models" folder, all Sketchfab exports
with embedded asset.extras. PROVENANCE LAW applied: embedded tags are a
starting point, never proof; live source pages NOT yet checked (deferred to
the orchestrator/owner lane — no browser in the onboarding round). No title
names a commercial game (THE ONE ABSOLUTE RULE not triggered on its face),
but several carry extraction/conversion fingerprints noted below. Owner
ruling standing: ALL FIFTEEN are **LOCAL-ONLY QUARANTINE, never ship** —
measurement/influence references for our own ground-up §K builds (§5.248);
every playable stays procedural. ASK-OWNER standing: type_89-strict deletion
available on request for any file. Parked locally (git-ignored) with author-suffixed names; copies are
byte-identical (SHA-256 verified) to the Downloads originals.

By 42manako (https://sketchfab.com/42manako — same uploader as the quarantined
challenger3_proto): ten files. Four are CC-BY-NC-4.0 = quarantine class by this
file's standing NC rule regardless of any other finding:
- the `t72m1_jaguar_manako` model (CC-BY-NC-4.0) — fused mesh_NNN_mat_NN pair, conversion fingerprint.
- the `ztz85iii_manako` model (CC-BY-NC-4.0) — fused mat_65/73 pair, conversion fingerprint.
- the `oplot_m_manako` model (CC-BY-NC-4.0) — semantic TUR/POKLOP/KOLLO/GUS nodes, modder-authored or mod-sourced.
- the `t64bv_donbass_manako` model (CC-BY-NC-4.0) — modder kitbash (reused btr-70m-hull texture, 3ds Max defaults, AKM prop).
CC-BY-4.0 tagged, with per-file findings:
- the `pt91a_manako` model — EXTRACTION-SUSPECT: War-Thunder-style part naming (chassis_vlo, wheel_big/small_N, track_1, misc_a/b); BUILD-STANDARD _vlo audit applies before any metric use.
- the `t80bv_ua_manako` model — EXTRACTION-SUSPECT: same _vlo/Tr1 scheme + Russian part names (bashnya, bo4ki); T-80BV exists in War Thunder.
- the `ztz99a_manako` model — STRONG SUSPECT: Sketchfab viewer-rip RE-UPLOAD fingerprint (root node "ZTZ99A.obj.cleaner.materialmerger.gles", UUID materials, 37 baked textures). The uploader is not the author; original-source hunt owed before any status upgrade.
- the `t80u_kursk_manako` model — STRONG SUSPECT: same viewer-rip re-upload fingerprint (".T-80U.obj.cleaner.materialmerger.gles", off-origin diorama placement).
- the `ztz99a2_manako` model — SketchUp/Collada authorship fingerprint (Color_* palette + edge_color materials); reads fan-authored.

Other authors:
- the `pl01_501st` model — "Polish tank PL-01 Rigged (FREE)" by 501stclone_trooper
  (https://sketchfab.com/501stclone_trooper), CC-BY-4.0 — authored-look
  semantic Blender nodes, untextured. (pl01 oracle candidate.)
- the `strv103b_lamonekeli` model — "strv 103b" by lamonekeli
  (https://sketchfab.com/lamonekeli), CC-BY-4.0 — fan-authored look; joins
  (does not replace) the committed strv103_wesiora candidateGlb registration.
- the `strv81_mmdsonic` model — "Strv 81" by MMD_SonicNewYear
  (https://sketchfab.com/MMD_SonicNewYear), CC-BY-4.0 — EXTRACTION-SUSPECT:
  hull_0/turret_0/gun_0/chassis_N game-texture-set naming; Strv 81 exists in
  War Thunder.
- the `strv122_vavtrudner` model — "Stridsvagn 122" by Vavtrudner
  (https://sketchfab.com/Vavtrudner), CC-BY-4.0, 122MB (over GitHub's 100MB
  limit; lives only in the gitignored staging area) — TRIPO AI-GENERATED
  (tripo_node/tripo_material fingerprint): not an extraction, but a WEAK
  metric instrument — visual influence only; metric anchors from published dims.
- the `ariete_c1_arrafi` model — "C1 Ariete Main Battle Tank" by Muhamad Mirza Arrafi
  (https://sketchfab.com/nazidefenseforceofficial), CC-BY-4.0 — OBJ-authored
  with semantic material split (Hull/Turret/Cannon/Gear).
- the `carro45t_hlebov` model — "Carro 45t" by Dmitry Hlebov
  (https://sketchfab.com/hleb_hlb), CC-BY-4.0 — Blender/OBJ hand-model; the
  subject is a World-of-Tanks-only paper design, so all "published" dims are
  project/game-derived (LOW confidence).
(Full SHA-256 receipts in the §5.248 batch-B onboarding report, session
scratchpad; files are gitignored local instruments.)

## §5.248 batch A — thirteen Downloads-root drops (owner-supplied 2026-08-17)
All thirteen parked locally (git-ignored)
— LOCAL-ONLY QUARANTINE by default, never ship; playables stay procedural.
Full 13-row provenance table + SHA-256 receipts in the batch-A onboarding
report (session scratchpad). Highlights: bmp3_rok_42manako (CC-BY-NC, NC
class) — new bmp3 candidate; bmpt2_sanderwolf (CC-BY, plausible original) —
new bmpt candidate; upior_killcapturedestroy (CC-BY, original concept with
ONE game-style-named BMP-2 turret component tell recorded) — new upior
candidate; marder1a3_arrafi + leo2a6m_arrafi + leo2a4m_arrafi (the
nazidefenseforceofficial account = adjudicated rip-poster 2026-07-27;
leo2a4_otco/leo2a4m additionally carry the WT-lineage chassis_vlo scheme —
extraction-suspect, measurement/influence only, §E vlo shell-isolation
required); m3a3_bradley_sipriv (CC-BY original rigged lowpoly) — new
m3a3_bradley candidate (270: registered as its §E excision the `m3a3_bradley_sipriv_excised` model, sha256 0f92442e…, without
the two spare TOW rounds and the launch tube modelled on the ground beside the hull; provenance
docs/references/oracle-excisions/m3a3_bradley_sipriv_excised.json (deleted 2026-12-09)); m2a3_bradley_ua_42manako (CC-BY, fused) —
m2a2-family alternate; stb1_pyaesone (CC-BY-NC, 125MB) — stb1 oracle
candidate; type90_42manako (CC-BY-NC) — type90_kyumaru alternate reference;
spz_puma_42manako (CC-BY, SAME Sketchfab source as the registered
spz_puma oracle) — restores the missing-on-disk instrument, copied back to
the registered path; type-10 re-drop byte-identical to the owner-cleared
pristine (receipt only); leopard_2a4_otco re-drop byte-identical to the
already-parked WT-extraction quarantine copy (2026-07-27/08-06
adjudication STANDS; the registered leo2a2 instrument remains the
owner-authoritative repaired repartition).

## §5.317 owner drops (2026-08-17)
- the `t95_world_of_tanks` model (sha256 14c576b58d4eac19…, 10.6MB) — GAME-TITLED upload (World of Tanks) = EXTRACTION-SUSPECT class: LOCAL-ONLY reference (git-ignored), never ship, owner-sanctioned measurement/visual use for the §5.317 t95 redesign (new row oracle candidate pending §E/censor verdicts).
- the `strv_103b` model (sha256 e0b0997377b43edf…, 10.6MB) — CENSUS VERDICT (lane J, 2026-08-17): CLEAN CC-BY-4.0 COMMUNITY MODEL. Provenance is embedded in the GLB `asset.extras`: title "Strv 103B", author "BFJFFK (https://sketchfab.com/chilecaliente)", license "CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)", source https://sketchfab.com/3d-models/strv-103b-c05d9f47d8d640588f7f08d04491fa8d, generator Sketchfab-12.74.0 (OBJ-origin conversion: root node "Strv_103B.obj.cleaner.materialmerger.gles"). No game-rip fingerprints (5 anonymous Object_N meshes, UUID material names, no engine/extraction tags). LOCAL-ONLY reference (git-ignored) for the new strv103a id + the strv103b family; attribution recorded here per CC-BY. Census: 5 meshes / 73,539 verts / 54,002 tris, ~1:1 meters, nose +Z; full receipts in docs/references/tanks/strv103a.md.

## Leopard 1 owner oracle (2026-08-18)

- **Tank_Leopard 1** by
  [Marina.Kardava](https://sketchfab.com/Marina.Kardava), licensed
  [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/), source
  [Sketchfab model b8a64bf4f6ae4811bea84c8d657f0025](https://sketchfab.com/3d-models/tank-leopard-1-b8a64bf4f6ae4811bea84c8d657f0025).
  Owner-supplied file SHA-256:
  `6cae5ea670df40cd8c5371635fa212f7b7b65f69dcfcd1d25645e3eae1b2eb87`.
  The GLB is a local-only, gitignored comparison instrument. No source mesh,
  material, texture, animation, or derived payload byte ships; `leo1a5`
  remains original first-party procedural geometry.

## Leopard 2 Revolution owner source (2026-09-04)

The owner supplied `leopard-2-mbt-revolution.zip`, SHA-256
`8577cb2ac53daf369dc2175b045207de4760246ec73f6434bbcfce38a0fc3e4f`.
Its nested OBJ SHA-256 is
`d97595be419fee2c474a1cd4cfdc6b502e666070d4c746dda2e7b0d8c2d60481`.
The archive provides no original author, source URL, or license record;
Arma-like texture names are an unresolved provenance warning. It remains
local-only, with no redistribution clearance. The derived neutral comparison
GLB `leopard_revolution_owner_2026`
is ignored by Git and must never enter a playable or public asset path.
The new Revolution is original first-party procedural geometry attributed
to Kevin B. Liu; external vertices, indices, textures, and materials do not
ship. See [the source study](tank-generation/history/leopard-revolution-source.md) for
normalization, measurements, original-versus-altered-oracle evidence, and
the 92-point per-view exemplar gate.

The separate the `leo2_revolution_proto_preservation` model is an ignored, neutral
export of this repository's own authored model from commit
`da5e0cf0af4e4ddf7a29ec78d7e1c120ce12755b`. It is explicitly a historical
first-party **preservation** instrument, not an external source or evidence
of real-world fidelity. Its pinned SHA-256 is
`ce63f41864d158627df7a89f0fc22e7f71ae753ded72e350206230bf2f417ff7`.


## STB-1 owner oracle (2026-10-27)

- **STB_1** by [reverie outbreak](https://sketchfab.com/pyaesone), licensed
  [CC-BY-NC-4.0](http://creativecommons.org/licenses/by-nc/4.0/), source
  [Sketchfab model b0f59399010542ae90a2aa9bd5b21e53](https://sketchfab.com/3d-models/stb-1-b0f59399010542ae90a2aa9bd5b21e53)
  (the `stb1_pyaesone` candidate recorded in §5.248 batch A). Owner-supplied file SHA-256:
  `8dfb864cac84e5e1353a066f08deafe0a61060b028e45e4a1df9fcc42e2dc6a3`, kept at the ignored path
  the `stb_1_owner_20261027` model.
  The owner asked for the STB-1 and the Type 74 to be based on it (262). It is a local-only authoring and comparison
  instrument: its stations were measured by rays and rebuilt from primitives (`src/vehicles/profiles/type74Family.ts`;
  the measurements in `docs/references/tanks/stb1.md`, "Owner model"). No source mesh, material, texture or derived
  payload byte ships; `stb1` and `type74` remain original first-party procedural geometry attributed to Kevin B. Liu.

## Challenger 3 TD oracle (2026-10-27, owner drop for release 262)

- the `challenger_3_td_mbt` model — "Challenger 3 TD MBT" by Jeyhun1985 (https://sketchfab.com/Jeyhun1985),
  https://sketchfab.com/3d-models/challenger-3-td-mbt-4deed3c5fafc4b7cbecc8fd51a4c7142, CC-BY-4.0 (from the embedded
  asset extras), SHA-256 `3a4b3fbbe52aad3e4d6f4d7d8b2ad0ba8952fc3498cf82cd05e960be60659f98`. A measurement oracle only,
  kept outside the repository (`~/cot-lanes/new-tank-refs-262/`); no mesh, texture or derived render of it ships. The
  playable `challenger3_td` and `challenger3_td_rws` are first-party procedural geometry attributed to Kevin B. Liu
  (`profiles/challenger3Td.ts`); the measured rows are in
  [the run packet](references/tanks/challenger3_td.md). Its local comparison copy for the fidelity and geometry gates
  is the `tools/source-x-oracle.mjs` (deleted 2026-12-09) canonical export (the `challenger3_td_x_source` model,
  ignored, SHA-256 `6e3b3983f040319d9dd5c55fdcf850d438a6c0656ae46a62908f0c4baa387386`: the same geometry rescaled 1.10
  and shifted 0.2145 m, untextured); it never ships either.

## Measured-datum sources credited 2026-11-12 (owner: keep the credits)

The playable builds below carry station and datum numbers measured on these models while their lanes built them
(comparison bases in tank generation only; no mesh, material, texture or render of any of them ships). They had no row
here until 2026-11-12, when the owner chose to keep crediting every model a shipped build's numbers were measured from.

- **Chieftain Mk-5 Main Battle Tank** by Muhamad Mirza Arrafi,
  https://sketchfab.com/3d-models/chieftain-mk-5-main-battle-tank-1afc838ca30c4dac99c15e731d0d2ab8, CC-BY-4.0 per the
  file's embedded metadata (the source page carries a `createdwithai` tag), file SHA-256
  `a7cb7c9ab877635d204f96f359e84f2da8b59298bf09f2eeaeeecd4205725169`. Measured datums in
  `src/vehicles/profiles/chieftain5XSource*.ts` and `chieftainXFoundation.ts` (`chieftain5`, `chieftain_mk9`,
  `chieftain_mk10`); provenance in [the frame plan](references/tanks/chieftain5_x.source-frame-plan.md).
- **[OD]ZTZ-20 Test-3** by EXcaliburK117 (https://sketchfab.com/EXcalibur117),
  https://sketchfab.com/3d-models/odztz-20-test-3-1df862f8ae2b4616ac6d2748f0487958, CC-BY-4.0. Measured scalars in
  `src/vehicles/profiles/ztz20Family.ts` (`ztz100`, `ztz100_prototype` and the family); provenance in
  [the family packet](references/tanks/ztz20.md).
- **Merkava Mk.4M Barak (Armored Warfare)** by KojfDiscord (https://sketchfab.com/KojfDiscord),
  https://sketchfab.com/3d-models/merkava-mk4m-barak-armored-warfare-07e3570bdfaa451d8fb16bdd2e7d88fe, CC-BY-4.0 string
  in the file's metadata; the title names a commercial game, so provenance is inconclusive under the same rule as the
  KojfDiscord series above. Raw SHA-256 `81cc2cf027af4475c5890089067dd9b1f77d9fbd306939e24f973ad68e099aa5`. Measured
  datums in the `merkava4_barak` build; provenance in [its packet](references/tanks/merkava4_barak.md).

## Marder 2 photographic authoring reference (2026-09-29)

The separate Marder 2 roster addition uses
[Bojoe’s original museum photograph](https://commons.wikimedia.org/wiki/File:Marder_2_Prototype.jpg),
26 August 2009, licensed [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
The photograph is a local authoring reference, not a shipped texture or mesh.
All runtime vehicle geometry remains first-party procedural code. Individual
fitting measurements are estimates; numerical 3D comparison is unverified.
The target and physical qualification are recorded in
[the photo reference packet](references/photos/ifvs-20260925.json).

The optional GT camouflage also reproduces General Translation’s official vector mark in `src/vehicles/brandCamoMarks.ts`. Source SVG, revision and checksum are recorded in [brand-asset provenance](references/brand-assets/README.md). The mark remains General Translation, Inc.’s branding, outside the project license; its presence is not an endorsement.
