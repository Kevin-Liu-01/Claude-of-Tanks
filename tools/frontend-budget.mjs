#!/usr/bin/env node
// frontend-budget.mjs — the frontend's budgets on every surface (UI-LOCKDOWN E, 2026-10-25; the owner: "i want the frontend
// to be totally perfect and performant as well").
//
// Scores recorded runs, surface by surface, on both rigs (desktop at 1440; a 390x844 phone at 4x CPU):
// - public pages (tools/nav-timeline.mjs steps in a 'public' journey): LCP, CLS, total blocking time, INP;
// - app screens (tools/click-timeline.mjs presses, and nav-timeline's 'game' steps): the shell within a frame of the
//   press's paint, useful content, INP p98, no long task over 50 ms, dropped frames;
// - everywhere: console errors and warnings (click-timeline --census) and memory over twenty open/close cycles
//   (click-timeline's memory-cycle path).
// - bundles (a built dist, --dist): each route's brotli bytes and requests before its entry runs, and the game entry's
//   own brotli bytes, against BUNDLE_BUDGETS (2026-10-25, Main: "so growth needs a named ruling").
// A surface's value is its worst sample (INP: the 98th percentile). Each miss names the lane that owns the surface.
//
//   node tools/frontend-budget.mjs --nav=<run>/<label> [--click=<run>/<label> …] [--dist=<dir>]     the table, misses first
//   node tools/frontend-budget.mjs … --check     exit 1 on a miss tools/frontend-budget.json does not list, or on a listed
//                                                miss that got worse than its recorded value (by 25 % and the metric's slack)
//   node tools/frontend-budget.mjs … --write     record this run's misses as the known list (a reviewed decision; a
//                                                bundle miss is never recorded: it needs a named ruling, written by hand)
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BUDGET_PATH = fileURLToPath(new URL('./frontend-budget.json', import.meta.url));

/** UI-LOCKDOWN.md part E, per surface class and rig. */
export const BUDGETS = Object.freeze({
  public: { lcpMs: { desktop: 1200, phone: 2500 }, cls: 0.01, tbtMs: 100, inpMs: 100 },
  app: { shellMs: 100, contentMs: { desktop: 200, phone: 600 }, inpP98Ms: 100, longTaskMs: 50, droppedFrames: { desktop: 0, phone: 1 } },
  everywhere: { consoleErrors: 0, consoleWarnings: 0, heapGrowthMb: 5, nodeGrowth: 100, canvasViolations: 0 },
});
/** Lower is better for every metric; a regression is past the known value by 25 % and this much. */
/**
 * Each route's boot bytes (brotli, quality 11) and requests before its entry runs, and the game's entry chunk (tools/
 * bundle-budget.mjs measures them). Pinned at a reviewed build with no headroom: a route that grows past its pin fails
 * check:frontend until the known list carries the miss with a `ruling` (who decided, when, why). Lowering a pin needs
 * nothing; raising one is that same named ruling, here on the line above the number.
 */
export const BUNDLE_BUDGETS = Object.freeze({
  // 2026-10-25 (nav-perf, UI-LOCKDOWN E): first pinned at the lane's public build of release 252 (the turret seat plane, the
  // tier table and the deterministic math in one boot chunk, the Garage's equipment preview lazy).
  // 2026-10-25 (integrator 253, re-pinned at the release build of 253 after its npm ci, under these named rulings):
  // - Main: "253: riding-parts prebuild trigger, moves into a lazy chunk in 254" (frontend-budgets-252 e297944861 +
  //   8cc6be8301: +170 B brotli on the game, +259 B on its entry, accepted for 253);
  // - Main's no-extra-request ruling: canvas-ui's uiCanvas and equipment-rules' vehicleEras ride in the turretSeatPlane
  //   chunk and equipmentRules with vehicleActions (vite.config.ts), so the game is at 129 requests, cn 130, the Gallery 75;
  // - home +714 / docs +1,361 / 404 +545 brotli over the lane's pins: the Premiere lead's /home and 404 rounds 17 and 18
  //   and the mode hues (brand-ui-home-252 024b0c5ff6, c6ebdd8eec), primitives' Field Manual r13/r14 with its mode glyphs
  //   (brand-ui-primitives-250 2c6c740125), the registry's data-datum markers (surface-registry-253 6837baa487).
  // 2026-10-25 (integrator 254, re-pinned at the release build of 254 after its npm ci; each share is the local build of
  // its merge commit against the one before, and main 253 built that way reads its release pin within 4 B):
  // - battle-spikes-253 100114d1e4 (the entry and Garage world-build slices, the footprint point index, the shadow
  //   cache's scoped re-renders, the minimap chrome cache): +1,410 B game, +94 B entry, +367 B Gallery;
  // - Main: "stage 2b pass 1, the decor worker's plan/attach split and planner" with 253's riding-parts trigger relabelled
  //   in fleetFactory (decor-worker-254 22213d3b33, which carries frontend-budgets-252 b7f7e781b8): +546 B game,
  //   +166 B entry, +442 B Gallery (the lane's known-list rows, folded in here);
  // - rust-support-solve-253 65f8688d36 (the kernels' fallback report; the solo-host entry stays lazy): +105 B game, +40 B entry;
  // - brand-ui-battle-242 4074630480 (gauntlet round 8, the Frontline hostiles datum, the touch contract): +801 B game
  //   (+747 B cn), +104 B entry; home +6 B and 404 +4 B; docs -4 B. tech-tree-view-252 -2 B; media-home-r2-252 none.
  // Requests unchanged.
  // 2026-10-26 (integrator 254, the forwards, re-pinned at the release build of d0186c3164):
  // - Main: "owner /home sections and hero text (2026-10-25)" (brand-ui-home-252 235ce8ba78 then 4d0b30d296: the hero's
  //   headline, line and per-clip caption on a measured scrim; Head to head, In battle and The fleet as lazy sections):
  //   home +1,093 B (the lead measured 25,923 at 235ce8ba78), docs +17 B, game +33 B;
  // - canvas-ui-253 b4aa00359b (the phone livery swatches' retained surface): +173 B game, +163 B Gallery;
  // - Main: the owner's Garage asks, accepted and re-pinned at the release build (brand-ui-garage-redesign-245
  //   64ca0557d5: the hero on the measured free stage, the roster as one kit row; with integ's equipment-tip fix):
  //   +1,376 B game, +1,077 B entry, +473 B Gallery, home -25 B. Requests unchanged.
  // 2026-10-26 (integrator 255, re-pinned at the release build of f015b17209; shares as 254's, main 254 local within 107 B):
  // - battle-spikes-253 c8f5bdb152 (the memory fixes, the MP entry's structure mask before the compile): +606 B game, +566 B
  //   entry; its forward dc4c2df7b3 (the MP opening warm batches, gated link polls, the impostor bake under the cover):
  //   +848 B game, +529 B entry;
  // - decor-worker-254 c496fd9a45 (the Studio's first-frame links): -37 B game, -187 B entry;
  // - Main's step 5 flip, rust-support-solve-253 b0bf08e3df (a free sortie on a local host Worker): +626 B game, +613 B entry;
  // - vehicles-diagrams-camo-253 365ade19dc (the diagrams' DOM labels; their tones a lazy token module): +180 B game,
  //   +331 B cn, +344 B Gallery, home +9 B, docs +7 B, 404 +3 B; media-maps-r1-254 -3 B; integ's fleet wall +99 B game;
  // - Main: "owner map/camo picker (interaction redesign A)" (interaction-picker-254 2c11b57f98): game -69 B, entry -311 B,
  //   Gallery +261 B, home +173 B, docs +272 B, 404 +311 B; no extra request (its sheet in the game's CSS, its facts' tags
  //   in the playMode chunk). Requests unchanged.
  // 2026-10-26 (integrator 256, Main's ruling 'hotfix: solo default back to page', the release build of 60b664f11f):
  //   soloAuthorityFor's default back to the page: -170 B game and cn, -170 B entry. Other pages and requests unchanged.
  // 2026-10-26 (integrator 257, re-pinned at the release build of 97371edb3a after its npm ci; each share is the local build of
  // its merge commit against the one before, main 256 local within +223 B of its release measure):
  // - Main: "owner Garage asks + camo picker (interaction redesign B)" (brand-ui-garage-redesign-245 dbd9941cdd: the camera
  //   lowered, class glyphs on the hero cards, the staging plate, stat-panel titles, the camo picker and try-on, the kit
  //   picker menus): +5,011 B game, +790 B entry, +6,930 B Gallery; its kitPicker group folds one game and cn boot request;
  // - Main: "load card team lists + no letterbox" (brand-ui-battle-242 ce619fabd2, then 317d96c2c9's flyby grade): +1,047 B
  //   and +338 B game (+253 B and +338 B entry), Gallery +67 B, home +10 B, docs +15 B, 404 +11 B;
  // - interaction-picker-254 c10c8f3834 (favicon set, hover loops, modal kit, toasts in the Tab ring, rooms-kind, Jev switch):
  //   +352 B game (+202 B entry), Gallery +221 B, home +30 B, docs +31 B, 404 +18 B;
  // - decor-worker-254 b51f51974b (the kit's own camo entry): +261 B game (+75 B entry); 4e0eaf6f40 (the Studio's second
  //   entry) with integ's programWarm group: +134 B;
  // - battle-spikes-253 2e0dd5066c: +122 B game (-16 B entry); its lazy post passes split engine/gpuCatchUp.ts into one more
  //   game and cn boot request, which integ groups back into programWarm's chunk (97371edb3a);
  // - retier-257 +56 B, t90-lineage-257 -78 B, image-fit-254 -266 B (entry -269 B), brand-ui-primitives-250 4bab44f1c4 with
  //   integ's image-fit reconcile -343 B (entry -330 B; Gallery +108 B, home +23 B, docs -246 B, 404 +4 B; docsPickers.css
  //   adds no docs request).
  // Requests: game 129 -> 128, cn 130 -> 129; the others unchanged. The pins are the final release build's (432767fd9e, after the
  // integ fixes: the Field Manual's Watch keys, the T-90 pair's matchmaking tier, the four hover loops, the try-on's seed
  // form): game -318 B and Gallery -291 B against 97371edb3a's build, 404 +16 B.
  // 2026-10-26 (integrator 258, re-pinned at the release build of 7d7d15e292 after its npm ci; each share is the local build of
  // its merge commit against the one before, main 257 local within -118 B of its release pin; Main approved the totals):
  // - Main: "owner Garage framing + Overview compare" (brand-ui-garage-redesign-245 5197bfc9c0: the tracks on the name line,
  //   the 14 degree look-down, the Overview readout's compare legend, Studio s17, the tier chip in the kitPicker chunk):
  //   +796 B game (+830 B cn), +402 B entry, +500 B Gallery, home +127 B, docs +39 B (approved: +858 / +899 / +435 / +499);
  // - Main: "no flags on the markers" (brand-ui-battle-242 37e25f7081, with gauntlet r14): +555 B game (+759 raw), +156 B entry;
  // - Main: "solo roster plan, phase 1" (solo-roster-plan-258 5eeb374220, planBattleSeats): +671 B game (+2,414 raw), entry
  //   -9 B (approved +866 / +2,413 raw);
  // - interaction-picker-254 3880af6939 (the boot lockup, the /home press cards, hover loops): +241 B game, +11 B entry,
  //   home +226 B (inline CSS +170 B), Gallery +289 B; its forward e9369a4258 (one selected state): -150 B game, +96 B entry,
  //   Gallery -156 B, home -15 B;
  // - mm-tiers-258 da835cd14b (matchmaking tier.ts follows the shown tiers): -717 B game, Gallery +419 B;
  //   vehicles-m48a5-mantlet-258 +47 B game (+74 B Gallery); vehicles-rear-drums-258 +386 B game (+433 B cn, +159 B entry,
  //   Gallery +172 B); brand-ui-primitives-250 07efeea37c (the 13 Deploy plates): -64 B game, docs +71 B, Gallery -61 B, home
  //   +5 B (approved -157 / +73 / +56 / +16); battle-spikes-253, media-deploy-panels-257 and motion-lint-253 none.
  // - Main: "boot-258 last" (nav-perf's boot fix, item/boot-258 2aef1bc70b: isBootCovering for every boot, the link waits
  //   before the first live frame, the Garage warm uncull'd at the scene's samples, the aux-armor rescans): +282 B game and cn
  //   (+630 raw; entry +45 B), Gallery +308 B (+502 raw, fleetFactory).
  // Requests unchanged. Over 257's pins: game +1,803 B (with the 128 B margin), entry +592 B, Gallery +1,545 B, home +334 B,
  // docs +94 B, 404 -18 B.
  // 2026-10-27 (integrator 259, re-pinned at the release build of 2324d9313a; each share the local build of its merge commit
  // against the one before, game brotli unless named; requests unchanged on every page):
  // - Main's named shares: consumables-260 +4,334 B in the merged chain (+4,079 alone against its base; entry +1,031 / +837
  //   alone, cn +5,007 / +4,738, docs +72 / +38; approved +4,020, entry +888, cn +4,664, docs +56); boot-259 +904 B (entry
  //   +838; approved +1,001 / +914).
  // - The heads' own: leo2a3-iv-260 (with tier-fairness-259) +413 B (Gallery +204); main-reds-hitmodel-259 +146 B (Gallery
  //   +217); greenery-settings-259 +578 B (home +107, docs +221, Gallery +299, 404 +110); brand-ui-battle-242 -293 B (cn -379);
  //   mp-room-leave-258 +260 B (entry +144); greenery-consumables-merge-259 -150 B; floating-decor-259 +106 B; hit-volume-fit
  //   +64 B (Gallery +119); mp-room-entry-258 +677 B (entry +522); killcam-capture-259 +160 B; strv103-gunport -215 B;
  //   drawings-overhaul-259 +41 B (its viewer a lazy chunk, no boot request); interaction-picker-254 +323 B (entry +382, inline
  //   CSS +171); main-reds-repins-259 -197 B.
  // Over 258's release build: game +7,176 B (entry +2,917), cn +7,719 B, Gallery +817 B, home +120 B, docs +314 B, 404 +120 B.
  // 2026-10-27 (integrator 260, re-pinned at the release build of 1b30e7fda4; requests unchanged on every page):
  // - Main's named shares: "consumables band: the slot fit and phone rows (with gallery-studio's 04c3954089)" +185 B game
  //   and cn (approved); "slot hint: the chevron (with gallery-studio's 9ca7e1da93) and the tip's count of kits" +374 B
  //   game, +392 B cn, entry +258 B; "Proving Ground mode, Deploy r40-r44, zh archive titles" (brand-ui-primitives-250
  //   3f4ce8a0e1; approved home +2, docs +78, Gallery +1).
  // - The heads' own: brand-ui-battle-242 e92b4bc2ab (UI-LOCKDOWN B14, gauntlet r17) then 25355f1b24 (gauntlet r18, +167 B
  //   game and cn between the two release builds, entry -23 B); garage-rail-end-loop 73b1dd157c and interaction-picker-254
  //   4c781561fc (the boot card's 1 px fixes, inline) small; integ's --ring-hot token.
  // Over 259's release build: game +1,200 B (entry +59 B), cn +1,261 B, Gallery +17 B, home +32 B, docs +124 B, 404 +15 B.
  // 2026-10-27 (integrator 261, re-pinned at the release build of 63279ead2f; requests unchanged on every page):
  // - the coordinator's named shares: "one surface stack, tank portraits in every list, kit pickers everywhere"
  //   (interaction-picker-254 89f90bfe88); "consumable icons on the equipment badge" and "badge hues and paper hues"
  //   (badge-hues-261 f46775977d); "Proving Ground plate, Deploy r45-r52, Manual r36-r40, Random's shuffle"
  //   (brand-ui-primitives-250 569e626421); "Owner's T-90 names" (t90-names-261); "boot-261: stepped Garage boot" (+698 B
  //   game); "battle-spikes: merged near-hull shadow casters and fracture caster profiles" (+941 B game); "iPad Garage:
  //   docked tablet layout, tablet.css, touch camera" (ipad-ui-262 0757457b36).
  // - the heads' own: brand-ui-garage-redesign-245 843dffd291, brand-ui-battle-242 f37467dc4c (a name line on every plate),
  //   the room guard and leave (integ groups engine/programReceipt.ts into programWarm's chunk: no boot request), the
  //   world slices and camera guard, the PL-01 gun fits, aps-flash-261 (lazy) and tier-fairness-261.
  // Over 260's release build: game +8,456 B (entry +2,692 B), cn +8,464 B, Gallery +4,864 B, home +759 B, docs +803 B, 404 +769 B.
  // 2026-10-28 (integrator 262, re-pinned at the release build of 42d8b603fa; requests unchanged on every page: the one new
  // game and cn boot request, lazy/lazyImportRetry.ts split out by loading-states-262's garageReturnFailure.ts as its third
  // importer, is taken back by that lane's own 69a7e3d79c, cherry-picked). By chunk, game brotli over 261's release build:
  // - main.css +977 B: "iPad tablet sizes" (ipad-ui-262 3c8adf97cb, tablet.css and techTree.css, about 60 %), "Garage
  //   round D1-D18 from the iPad critics" (brand-ui-garage-redesign-245 1cca4edbdf, garage.css and showroom.css, about a
  //   third), the lead's spanning menus and nation chips (interaction-picker-254 9d098a73e0, pickers.css), loading-states'
  //   picture fades.
  // - main.js (the entry) +1,184 B: "solo Worker default for quick battles" (solo-worker-warm-pacing-262 befcdbed54,
  //   main.ts), the Garage round's garage.ts (+0.7 KB raw), mp-room-leave-262's cooperative optimizeGarageDressing,
  //   loading-states' self-retrying battle entry.
  // - i18n.js +335 B (every page): docs-home-262's Every tank topic, the kit's reveal primitive (loading-states-262 and
  //   docs-home-262), the lead's surface stack; i18nCatalogEnUS +173 B: the heads' new strings; kitPicker +151 B: the
  //   lead's spanning menus; testDriveLink +111 B: the kit's chips and segmented control (the lead, gallery-studio);
  //   materials +98 B: the solo Worker's material keys; contextInfo +50 B (gallery-studio, lazy preload table);
  //   battleLoad +13 B (loading-states' load card ARIA); botCallsigns +20 B (the sortie's callsigns from the page).
  // - Gallery: gallery.js -488 B (the layers on the kit's segmented control) against the shared chunks above (+665 B).
  // - home, docs, 404: i18n.js +335 B and publicNav +70 B on each (docs-home-262's quiet catches); home.css +259 B and
  //   publicPages +180 B ("/home versus films" and the public loading states, media-home-versus-262 d390abce47 with
  //   docs-home-262); docs.css +1,496 B and docs.js +131 B ("Every tank" fleet grid and canvas-ui's print stylesheet,
  //   docs-print-261 f10680b6d0); notFound.js +47 B and notFound.css +26 B.
  // Over 261's release build: game +2,944 B (entry +1,184 B), cn +3,136 B, Gallery +150 B, home +807 B, docs +2,225 B,
  // 404 +477 B.
  // 2026-10-29 (integrator 263, the tank release, re-pinned at the release build of 442c60d574; requests unchanged on every
  // page: christian2Armor and leopard2HullDatums ride in the fleetLayouts chunk, vite.config.ts). Fifteen new tanks and
  // three rebuilt families. By lane, game brotli over 262's release build (each head's own chunks, local builds):
  // - armor-highlight-262 + its zones (the armour highlight, flag off by default; the zone weights module): +2,815 B,
  //   entry +90 B;
  // - cr3td-262 (the Challenger 3 TD and its RWS field fit): +1,763 B; t64bm1m-262 (the four true T-64s and the PT-64
  //   Tur): +1,461 B; oplot-262 (the BM Oplot-M and Oplot-T, oplotFlankLayout): +1,447 B;
  // - vickers-cr1-262 (a3b7d3f661: the Challenger 1 Mk 1/Mk 2 on the Mk 3's build, the FV4030/5 and FV4030/6, the
  //   Vickers Mk 1 restored to main): about +700 B game, Gallery +714 B, cn +447 B, entryRaw +75 B (the lane's measure);
  // - christian2-262, ztz20-262, cn-type59-longwei-262 (the T-55A, the Type 59 rebase, the Longwei hull), kv2-262,
  //   patton-family-262 (pattonCast), kf51/leo1a5: the rest of fleetFactory (+4.6 KB in all), materials (+2.4 KB: the
  //   new camo and coat keys), specs, decorations, tankFactoryCore and the generated presentation anchors;
  // - orphan-reds-264's painted collar +147 B; the integration's fixes (the KV-2 bead, the ZTZ-20 barrel, the T-54
  //   cradle, the M46 collar, the balance levers) under 100 B together.
  // Over 262's release build: game +12,463 B (entry -65 B), cn +12,525 B, Gallery +12,615 B, home +40 B, docs +3 B, 404 0.
  // 2026-10-29 (integrator 264, the combined 263+264 release, re-pinned at the release builds of e93c4a67dc and 89b62a1454,
  // the larger of the two (the entry carries the commit stamp: 123 B between them); requests
  // unchanged on every page: leopardA6UaLayout rides in the fleetLayouts chunk, vite.config.ts). By lane, game brotli over
  // 263's release build (each chunk's delta, 263's and this release's builds):
  // - ghillie-render-264 c053e825af (the suit's shade baked on the armour under it, the Strv 121's cover boughs):
  //   decorations +4,326 B, tankFactoryCore +1,041 B (the suit-occlusion bake), materials +111 B;
  // - battle-camera-264 8736e9555e (chase framing, the sight datum, Settings > Gameplay > Camera): the chunk holding
  //   vehicleActions +1,815 B, the entry and the en-US catalog about +1.2 KB with premiere-battle's b8e8050af7 phone
  //   markers (entry +1,018 B over A in all);
  // - premiere-battle 87827bc352 (boot-loading, diagnostics on F9, one action one key, live key caps), load-failure-264
  //   1328554575 (the loadFailure kit, gallery-studio 87a2c42d93), nav-reds-264 and fallback-metrics-264: the entry
  //   +1,154 B, i18n +221 B and the en-US catalog +428 B, main.css +159 B, components.css +62 B; Gallery's gallery.js
  //   +205 B and gallery.css +117 B; on home, docs and 404 i18n.js +220 B and each page's stylesheet +46-72 B;
  // - leo2a6-ua-264 4a05165a7a/128e35403e and ztz85-iii a4f7986470: fleetFactory +1,069 B, fleetLayouts +570 B;
  // - armor-zone-panels-263 39cd535a02: materials -518 B, tankFactoryCore +173 B; balance-263, orphan-reds-264,
  //   ground-stripes-264 and the integration's fixes under 300 B together (rosterState, turretSeatPlane, markings, specs).
  // Over 263's release build (at e93c4a67dc): game +12,278 B (entry +2,172 B), cn +12,981 B, Gallery +7,516 B, home +317 B,
  // docs +335 B, 404 +288 B.
  // 2026-10-29 (integrator 264c: B 8f37dee995 plus the owner's preview fixes; requests unchanged): game, cn and Gallery
  // re-pinned at 264c's build of 490b3e0c60 (Node 24.22.1), game and cn at the release (preview) build of afcffcd358, the
  // larger (the entry's commit stamp: +170 B brotli). Over B's local build: game and cn +565 B (entry +100 B), Gallery
  // +281 B, by lane: battle-camera-264-lens 067f28f029 (engine/cameraLens.ts in the vehicleActions boot group, the aerial
  // and contact rays' lens shift, the cascade refit on a lens change, ?chaseFraming=0), shadow-bake-fixes-264 5f8189f900
  // (the armour panels' on-demand bake) and solo-local-feel-264 ab5efb500d (the page sim by default, SOLO_WORKER_MODES gone).
  // 2026-10-29 (core-two-drivers-265, the owner's one core and two drivers; pins kept at 264c until the 265 integration build):
  //   main.ts's solo authority routing and the solo sim Worker's and the solo host's composition gone: game and cn -1,980 B,
  //   entry -1,806 B, Gallery -134 B, docs -2 B (the lane's build against its base 4a6261fb00 on one node_modules); requests
  //   unchanged.
  // 2026-10-31 (integrator 265, the single end re-pin at integ 88f37331ea's build; Node 24.22.1; requests unchanged at 128 /
  //   129 / 75 after the 2A4 family's armour tables joined fleetLayouts): game +14,740 B brotli (boot chunks +15,029 B over
  //   main's build in i265-runs/dist-main), cn +14,865 B, Gallery +16,058 B. By chunk and lane: fleetFactory +5,669 (the
  //   fleet's new ids registered at boot: the Centurion family's six, the four M48s, the Longwei family's four, the Leopard
  //   1A2A1, the fourth-batch 2A3, the three PT-84s; the 2A4 family's envelopes), fleetLayouts +4,158 (the 2A4 family's
  //   Kontakt-1, 2A3 batch-4, family and cheek armour tables; the T-62M-V1 X study's ERA zones), decorations +1,986 (the
  //   launcher keep-out and sweep guard, the Twardy's and T-84U's own banks, the Leopard 1s' kit filter), tankFactoryCore
  //   +1,056 (local-fps-265/266: the gear LOD, the running gear's cheaper pass), specs +724, flags +720 (South Africa,
  //   Australia, Poland's new hulls), camoPolicy +612 (the Centurion family's and the PT-84s' paints, the 265 Signatures),
  //   vehicleMarkings +411, presentation anchors +320, roles/taxonomy/i18n +500; main -1,400 (core-two-drivers: the solo
  //   routing gone). Inline CSS +6-16 B a page: the PT-84 font's ł/Ż (accepted, Main 21:40).
  // 2026-10-31 (integrator 266, the single end re-pin at integ/266 0df7b32811's build; Node 24.22.1; requests held at
  //   128 / 129 / 75 after the Leopard 2 wedge leaf joined fleetLayouts): game +15,365 B brotli (boot chunks +15,416 B over
  //   265's production build dd53e635f8), cn +15,836 B, Gallery +14,581 B. By chunk and lane: fleetFactory +6,292 (the
  //   21 new ids registered at boot: the Danish Leopards and M41s, the T49, the CV9035 DK, the Brazil line's eight, the
  //   Magach 6B and 7C, the Ukrainian CV9040C; the T-90 family's frames), turretSeatPlane +1,696 (the gun-face split and
  //   cell facets, the shot card's hull points reader), fleetLayouts +1,492 (the Leopard 2 wedge fit, the M41 and Brazil
  //   tables), vehicleMarkings +1,079 (the Brazilian insignia, the Ukrainian triangle, the Danish flags), decorations +1,051
  //   (the suit-roof rule, the Proryv bow plate, the new ids' loads), camoPolicy +804 (the Danish, Challenger 1, Brazilian
  //   and M41 coats), specs +603, tankFactoryCore +570 (local-fps-266's opaque program order and lit set), main +429,
  //   i18n +413, presentation anchors +358, materials +271 (the armour paint's damage-only read), roles/taxonomy/teams +300.
  // 2026-11-01 (integrator 266, re-pin at integ/266 30eab409ee's build; requests unchanged): game +194 B brotli, cn +194 B
  //   over the 0df7b32811 pins: the shot card's one-line rows (item/shot-card-fit-266, +93 B, inside the slack alone) and
  //   Brazil's flag-icons br.svg in flags.ts's FLAG_URL (+101 B: the Brazilian flag chips were broken images); Gallery
  //   +49 B stays inside its slack.
  // 2026-11-02 (integrator 267, the single end re-pin at integ/267 80bc20be95's build; Node 24.22.1; Main's brief: one bundle
  //   re-pin with attribution): game +2,951 B brotli over the 266 pins (boot chunks +3,006 B over 266's main 950a4acc85 built
  //   here on the same node_modules, which reads its pin within -144 B), cn +2,985 B, Gallery +2,786 B; requests DOWN to
  //   127 / 128 / 73 (the Type 10 armour and gun-seat chunks and mapPalette fold away; the entry -89 B). By chunk and lane:
  //   type90bArmor +1,474 (new: the Japan line's Type 90 (B) and Type 10 family tables, replacing type10DozerArmor -598 and
  //   type10GunSeat -239), vehicleMarkings +1,232 (the 2A7 DK's and Centurion DK's Danish marks, the Type 90 (B)'s),
  //   fleetFactory +843 (the three new ids registered at boot; Leclerc round 5, the Magachs, the Leopard 1 outlets, the T-90
  //   family's rebuild), materials +712 (the bevel class's plate planes; the 2A7 DK's Barracuda coat), collision +244 (main's
  //   plane fit), camoPolicy +190 (paint_leo2a7dk, paint_centurion5_2dk, paint_type90b, paint_type10), franceSpecs +146 (the
  //   AMX-40's depression curve), decorations +137, mapNames +124 (new) against mapPalette -1,276 (main's og-cards), the rest
  //   under 65 B each. Home +8 B, docs +58 B and 404 +120 B stay inside their slack.
  // 2026-11-06 (integrator 268, the single end re-pin at integ/268 ef6dc8f8bd's build; Node 24.22.1; Main's brief: one
  //   bundle re-pin with attribution): game +10,487 B brotli over main 2cd74ad446 built here on the same node_modules
  //   (1,165,629 B, within its pin), cn +10,736 B, Gallery +8,928 B; requests held at 127 / 128 / 73 (17ca8fa2b5 folds
  //   twin-aa's frames into fleetLayouts and camoPaint into vehicleActions); the entry +657 B stays under its pin. By chunk
  //   and lane: fleetFactory +5,698 (the seven new ids registered at boot: bmpt_terminator, tunguska_m, pantsir_s1,
  //   gepard_1a2, pgz95, pgz09, m3a2_bradley; the M1A1s on the owner model, the T-80UK, the KF51 and IFV rebuilds),
  //   fleetLayouts +1,642 (gepardFrame, gm352Layout, chineseAirDefenseLayout, challenger1XSuppliedFrame), main +657
  //   (core-parity's shared sim stages and bots' construction, couch mode and phone feel's boot wiring), specs +530,
  //   vehicleActions +522 (camoPaint, core-parity's hull actions), decorations +462, tankFactoryCore +313, the en-US
  //   catalog +220 and zh-CN +249 (the new names, couch strings), presentation anchors +140 (portrait envelope),
  //   matchRuleset +103, camoPolicy +93 (the Kaitaku coat, the AA paints), crewVoice +68 (da, pt-BR, en-AU, af),
  //   roleProfiles +66; materials -185. Home +9 B, docs +11 B, 404 -5 B stay inside their slack; pad's 14th request
  //   (padProtocol) is phone-feel-269's own pin in tools/bundle-budget.json.
  // 2026-11-07 (the implicit state machine fixes' integration, round five merge, item U3; Kevin: "id like you to resolve
  //   all of them"; the round's brief re-pins the byte rows alone, with attribution against origin/main's
  //   build): re-pinned at item/sm-fix5-merge 809bb9cb28's build (Node 24.22.1, vite 8.3.5, rolldown 1.2.15) over main
  //   baff0f6924 built beside it on the same node_modules (game 1,176,072 B, entry 249,403 B, within the 268 pins).
  //   Requests unchanged at 127 / 128 / 73 / 8 / 12 / 7, and every page's boot chunk names equal main's. Game +14,543 B
  //   brotli, entry +6,797 B, cn +14,564 B, Gallery +2,883 B, home +144 B, docs +152 B, 404 +210 B: the audit's owners
  //   from rounds one to five (app lifecycle, battle entry and Garage return, input and pointer lock, the result and
  //   death-flow runtimes, holds, battle mode). By boot chunk, brotli [raw]: main +6,797 [+22,103] (the entry), playMode
  //   +2,479 [+7,398] (round four's grouped boot leaves: app lifecycle, battle input owner, battle mode, kill-cam claim,
  //   pre-battle countdown), turretSeatPlane +1,310 [+3,259], tankFactoryCore +783 [+2,899], garageStage +649 [+1,632],
  //   collision +433 [+1,229], vehicleActions +431 [+1,387], materials +364 [+1,309], terrainDeformation +212, brandMark
  //   +206, programWarm +178 (named holds), quality +131, i18n +121 (the chunk every page loads: with publicPages +18 and
  //   notFound +84 it is the whole of home's, docs' and 404's growth), the rest under 100 B each. Round four's head
  //   f60d0aa200 read game 1,190,261 and entry 255,828: round five adds game +354 B and entry +372 B (main.js carries
  //   flow's Q2 pointer-lock hold, soloBattleEntryRuntime.ts, and input.ts's withdrawn request), Gallery -77 B (noise).
  // 2026-11-07 (integrator 269, the single end re-pin at integ/269's build; Node 24.22.1; Main's brief: one bundle re-pin
  //   with attribution): game +13,296 B brotli over 268's measured build (1,176,116 B, its pin), cn +13,318 B, Gallery
  //   +11,949 B; requests held at 127 / 128 / 73 (the Redback's datums, redbackDatums.ts, fold into fleetLayouts; alone
  //   they were one more boot request); the entry +1,212 B (main) is re-pinned. By chunk and lane: vehicleMarkings +4,716
  //   (glacis-269's Glacis 1.100 outlines; the new ids' marking rows), fleetFactory +3,630 (the thirteen new ids
  //   registered at boot: the M113A3 and the M113A1 FSV, MRV and AS4, the Leopard AS1, the M1A1 AIM SA and M1A2 SEPv3
  //   (Aus), the Redback, the Olifant Mk 1, 1A and 1B, the Semel, the TTD; kf51u-r17's KF51-U), main +1,212
  //   (dev-battle-freeze, impact-materials' audio stack, second-battle-reveal), wreckDents +866 and tankFactoryCore +117
  //   (wreck-barrels' bent-barrel cut), specs +754, camoPolicy +630 (plain-coats, the Australian three-tone, the South
  //   African coats), decorations +583 (the M113 kit's manifests), fleetLayouts +229 (the Redback's datums), presentation
  //   anchors +214, the en-US catalog +134, structureGroundOcclusion +129, roleProfiles +109, turretSeatPlane +98,
  //   garageStage +66; materials -158, crewVoice -121. Gallery adds vehicleFacets +105. Home +8 B, docs -10 B and 404 +5 B
  //   stay inside their slack; pad's row is phone-feel-269's in tools/bundle-budget.json, held.
  // 2026-11-08 (the implicit state machine fixes' round eight, item Y0; Kevin: "id like you to resolve all of them"):
  //   integ/269 21d5c7fd30 merged into item/sm-fix-integration b03868e697 (round five's re-pin above, over 268) carries
  //   both re-pins above; neither fits the merge, since each side grew the same pages over 268. Re-pinned at
  //   item/sm-fix8-269's build (Node 24.22.1, vite 8.3.5, rolldown 1.2.15; the same node_modules) at the measures, the
  //   byte rows that missed only. Against both parents' pins: game 1,204,277 B brotli (+13,662 over ours 1,190,615,
  //   +14,865 over 269's 1,189,412), entry 257,684 (+1,484 over ours 256,200, +7,025 over 269's 250,659), cn 1,249,096
  //   (+13,754 over ours 1,235,342, +14,956 over 269's 1,234,140), Gallery 759,827 (+12,259 over ours 747,568, +3,193
  //   over 269's 756,634). Each is the two sides' own growth over 268's measured build summed (game: ours +14,543, 269's
  //   +13,296; entry +6,797 and +1,212; cn +14,564 and +13,318; Gallery +2,883 and +11,949) plus 366, 272, 436 and 310 B:
  //   both sides edit the same chunks (main, the audio engine, the fleet), and brotli does not add across them.
  //   Requests unchanged at 127 / 128 / 73 / 8 / 12 / 7 (check:bundle PASS, tools/bundle-budget.json untouched). Home
  //   28,756, docs 37,096 and 404 18,677 measure within the larger of the two pins (ours), which they keep.
  // 2026-11-08 (the implicit state machine fixes' round seven merge, item V11, after origin/main 21d5c7fd30 (269) merged in;
  //   Kevin: "id like you to resolve all of them"): both re-pins above kept; the byte rows re-pinned at item/sm-fix7-merge
  //   e71b3e5ee9's build (Node 24.22.1, vite 8.3.5, rolldown 1.2.15). The local build and the release way (the build with
  //   VERCEL_GIT_COMMIT_SHA set, as vercel build sets it for tools/appVersion.ts) are byte-identical: a clean worktree
  //   stamps the same commit from git, and the stamp (__COT_MATCH_BUILD__) rides only in browserComposition (lazy) and the
  //   host Worker, 0 B on every row here. Over main 21d5c7fd30 built beside it on the same node_modules (game 1,189,441 B,
  //   entry 250,688 B, within 269's pins): game +14,685 B brotli, entry +6,845 B, cn +14,776 B, Gallery +3,193 B, docs
  //   +119 B, 404 +203 B; home +114 B stays inside its slack (its row held). Requests unchanged at 127 / 128 / 73 / 8 / 12
  //   / 7, and no page's boot files changed. By boot chunk, brotli [raw]: main +6,845 [+22,093] (the entry), playMode
  //   +2,474 [+7,398], turretSeatPlane +1,323 [+3,259], tankFactoryCore +1,024 [+2,896], garageStage +605 [+1,632],
  //   vehicleActions +457 [+1,387], materials +439 [+1,306], collision +324 [+1,229], brandMark +216, terrainDeformation
  //   +212, programWarm +178, quality +131, i18n +120 (with publicPages -11 and notFound +78, the whole of home's, docs'
  //   and 404's growth), medalArt +94, rosterState +81, the rest under 70 B each; the Gallery's gallery.js +223. It is the
  //   branch's share named in round five's re-pin above (rounds one to six; round six's own +4 B: main.ts's result
  //   presentation releasing through input.releaseLock), now over 269's code. The stamp reaches these rows one way: the
  //   entry names the stamped chunks (browserComposition, browserHostPort, matchHostWorker) by their hashes, which move
  //   with every commit (32 bytes of main.js, raw equal). Three commits of the same code read the entry at 257,533 B
  //   (e71b3e5ee9), 257,562 B (99e46f93c9) and 257,710 B (e09e561ed2): a 177 B spread, past BUNDLE_SLACK's 96 B on the
  //   entry (264c's "+170 B" was this). The game, cn and entry rows take the largest build's (e09e561ed2: game
  //   1,204,303 B, cn 1,249,122 B, entry 257,710 B), as 264c took the larger.
  // 2026-11-09 (the implicit state machine fixes' round eight, item Y0b; Kevin: "id like you to resolve all of them"):
  //   round seven's integration 3e4bf3c4db merged into round eight's H0 d8a6b5e623, each of which merged 269 with its own
  //   re-pin (the two entries above). The merged build (item/sm-fix8-y0b 8ef46d8770; Node 24.22.1, vite 8.3.5, rolldown
  //   1.2.15, the same node_modules) reads game 1,204,144 B brotli, entry 257,551 B, cn 1,248,963 B, Gallery 759,827 B,
  //   home 28,756 B, docs 37,096 B, 404 18,677 B; requests 127 / 128 / 73 / 8 / 12 / 7 (pad 14), unchanged. No row
  //   missed the larger of the two parents' pins: the merge adds no code of its own over them (round six's main.ts
  //   releaseLock is inside round seven's figures; the audio engine is a lazy chunk). Game, cn and the entry keep round
  //   seven's largest-of-three-builds pins (1,204,303 / 1,249,122 / 257,710): this build sits 159 B under each, inside
  //   the entry's commit-hash spread (201 B over five commits) that BUNDLE_SLACK's 96 B does not cover. Home, docs and 404
  //   re-pinned at this build (stable at 28,756 / 37,096 / 18,677 over every build of either parent since 269).
  // 2026-11-09 (integrator 270, the single end re-pin at integ/270's build; Node 24.22.1): game +5,200 B brotli over 269's
  //   measured build (21d5c7fd30, equal to main 72addd0635 for the bundle; 1,189,441 B), cn +5,651 B, Gallery +273 B;
  //   requests held at 127 / 128 / 73 (Air Support's three boot leaves, sim/playerActions, game/strikeViewState and
  //   engine/strikeMarks, fold into vehicleActions; alone they were three more game and cn boot requests); the entry
  //   +886 B (main) is re-pinned. By chunk and lane: vehicleActions +2,612 (air-support-270's action bits, strike view
  //   and the terrain's strike marks), main +886 (the five merged lanes' boot wiring),
  //   matchRuleset +611 (the Air Support mode's rules), the en-US catalog +350 and zh-CN +451 (cn; the mode, pad and
  //   strike strings), crewVoice +222 (the 21 world packs), gameModeCatalog +109 (the fourteenth mode), battleLoad +93,
  //   icons +87, icon +70 and the design tokens +68 (on every page). Home +143 B, docs
  //   +123 B and 404 +57 B (the same shared chunks) are re-pinned at their measures; pad's row is held.
  // 2026-11-09 (the implicit state machine fixes' round eight merge, item Y11; Kevin: "id like you to resolve all of
  //   them"): the ten round-eight clusters over H8 1bf9654a97 (the Y0b entry above) with origin/main 1b10803a6b (270, the
  //   entry above it) merged in; both histories kept. Re-pinned at item/sm-fix8-merge 4a9a1f14f7's builds (Node 24.22.1,
  //   vite 8.3.5, rolldown 1.2.15, the same node_modules; package-lock.json unchanged by 270): the local build and the
  //   release way (VERCEL_GIT_COMMIT_SHA set, stamp v1.0.0+g4a9a1f14f) are byte-identical, so the larger is either: game
  //   1,210,986 B brotli, cn 1,256,211 B, entry 259,227 B, Gallery 760,044 B (5b1a68e304's build read the entry at
  //   259,062 B, the commit-hash spread). Over 270's measured build (its pins): game +16,345, cn +16,391, entry +7,653,
  //   Gallery +3,137. Over H8's (Y0b's 8ef46d8770): game +6,842, cn +7,248, entry +1,676, Gallery +217, of which 270's
  //   own growth over 269 is game +5,200, cn +5,651, entry +886, Gallery +273, so round eight's clusters add about
  //   +1,642 / +1,597 / +790 B on game / cn / entry and nothing on the Gallery (brotli does not add across shared
  //   chunks). By boot chunk, raw over H8's build (vite's report): main +4,840 (270's boot wiring; round eight's couch
  //   opener, phone pause rule and visibility rule in main), vehicleActions +9,650 (270's three Air Support leaves; the
  //   couch session owner and the body-class reasons, which joined it to hold the requests), matchRuleset +2,100 and the
  //   en-US catalog +1,950 (270's mode), crewVoice +470 and gameModeCatalog +350 (270), stateCore +150 (the couch session's
  //   reads), phonePause +70 (H8's battleTimeChoices chunk, which phonePause.ts joined). Requests held at 127 / 128 / 73
  //   / 8 / 12 / 7 (pad 14): couchSeats and bodyFlags, alone two more game and cn boot requests, ride vehicleActions
  //   (vite.config.ts). Home 28,923, docs 37,228 and 404 18,739 measure within their slack over the held pins.
  // 2026-11-11 (integrator 271, the single end re-pin at integ/271's build 8612b0e164 + CSP; the owner's skip-all-tests
  //   ruling, 272 folded in): game +26,562 B brotli, cn +26,573 B, Gallery +25,085 B; requests +8 on game, cn and Gallery
  //   (new boot leaves from the folded 272 lanes and improve plans, not folded under the ruling: attribution and the fold
  //   are owed post-deploy); the entry +229 B. Home +148 B, docs +150 B and 404 +57 B re-pinned at their measures.
  // 2026-11-11 (integrator 271.1, the patch re-pin at integ/271.1's build 580fb07d28): game +858 B brotli, cn +1,547 B
  //   (the loading stills' rotation on the boot path, the Couch/Watch/Deploy button family, the camo sheet layout and
  //   the Air Support plate; cn also their zh strings); requests and the entry held. The other rows inside their slack.
  // 2026-11-11 (integrator 271.2, the Air Support fix's re-pin at integ/271.2's build): game +1,501 B brotli, cn +1,483 B;
  //   requests +4 on both (air-support-runs-272's strike order, strike runs and strike call modules on the boot path, not
  //   folded under the live-fix ruling: the fold is owed with 271's); the entry +172 B.
  // 2026-11-12 (integrator 272, the single end re-pin at integ/272's release build 465cd86573): game +10,800 B brotli,
  //   cn +10,962 B, Gallery +5,215 B; requests game and cn +7, Gallery +2. The new boot chunks against live 271.2:
  //   chaseStart (couch-panes-272 0669e4783f), fireCycleFloor (m163-rotary-272 db35064ff4; on the Gallery too), and five
  //   modules already on main that now split into shared chunks of their own under 272's new importers: weaponHitKind
  //   (fire-fx-debounce-272's audio cadence), lodDistanceScale (also on the Gallery), aerialVision, droneMotion and
  //   battleHudFrameRuntime. The entry -9,572 B (those modules left it), pinned at its measure.
  // 2026-11-12 (integrator 272.1, at integ/272.1's build with gt-symbol-272 edf92d71fc): the entry +1,081 B (the GT
  //   symbol inline, currentColor, in the Garage credits and the language pop-up; general-translation.png retired); game
  //   -2,230 B and Gallery -3,625 B brotli overall, requests held. The other rows stay at 272's pins.
  // 2026-11-19 (integrator 273.3, at the release build of main 5913f17a81, the six client-only heads Kevin shipped
  //   without tests): the entry +450 B brotli (cursor-aim-pan's cursorEdgePan in the camera rig and input, couch-split's
  //   one screen plan and per-pane HUD seat, hud-card-fit, mp-one-map's one-world settle, garage-deploy-row), re-pinned
  //   at its measure. Requests and page totals held within their pins.
  // 2026-11-21 (integrator 274.0, coordinator ruling, at the release build of integ/274.0 f06930c4bf): ten pins re-set at
  //   their measure for four features. game +5,498 B brotli (+0.4 %), cn +6,152, entry +872 (both), requests +5 (game,
  //   cn): three new statically reached modules, src/sim/trainingGround.ts and src/sim/hullField.ts (tutorial-journey's
  //   training battle) and src/ui/components/readyControl.ts (room-owner's ready control), and two chunk-split shifts;
  //   the bytes are the tutorial journey, mobile-hud's first-use hints and key prompts, reload-readout and hitbox-fit's
  //   plate fits in the anatomy data. home +457, docs +681, notFound +485: the shared tokens and components CSS (the
  //   ready control, the training mode tone). gallery +1 request. Follow-up owed to the tutorial lane: trainingGround and
  //   hullField behind the tutorial's dynamic import (target: the +2 requests and most of the +872 B entry back).
  // 2026-11-22 (integrator 274.0, coordinator ruling, at the release build of integ/274.0 cc57acb17b): nine pins re-set at
  //   their measure, attributed per module (sourcemapped builds of the pin ec9b38a11d and the head, each grown module
  //   mapped to the first-parent merges that touched it). game +15,349 B brotli (+1.2 %), cn +15,798, gallery +11,776:
  //   roof-station-keepout-275 (stationSweepKeepOut.ts new, ~1.9 KB, and auxiliaryWeapons split into its own chunk, ~1.1
  //   KB, +1 request), ttd-275 (ttdArmor.ts new chunk, ~1.8 KB, +1 request), hydro-arms-274 (hydraulicSuspension.ts new,
  //   ~1.8 KB; loadedTrackContact, suspensionPatterns, runningGearFinish ~0.7 KB), the turret-deck lane (turretSeatRace
  //   ~1.5 KB, ringZoneGuard new ~0.8 KB; turret-deck-gate-274b and turret-deck-274-fix to -fix3), tankFactoryCore ~0.8 KB
  //   (hydro-arms-274, turret-deck-gate-274b, -fix2 together), decorations ~0.8 KB (searchlights-274, brazil-kit-274b,
  //   oplot-275, roof-station-keepout-275 together), the T-80 lane (t80uXApron replaces t80uXArmor, rubberSkirtSheets new,
  //   sourceXSovietAuxArmor, ~1.1 KB; t80-skirts-274, t80-274-fix to -fix3; the skirt growth Main accepted), main.ts ~0.5
  //   KB (ui-motion-275, pad-controls-274, the tutorial lanes, armour-live-pen-274-fix together), locales-275b
  //   (localePrefix ~0.4 KB) and t62-275 (roofStationArcs new); garageAuxiliarySummary.generated splits into its own chunk
  //   (+1 request) and vehicleAuxiliaryGeometry's chunk goes. Requests: game and cn +2, gallery +1. The entry fell 1,282 B
  //   and keeps its pin. home +754, docs +755, notFound +710: locales-275b's localePrefix.ts in the shared chunk (+382 B)
  //   and its five new locales' hreflang links and i18n catalog entries in each page.
  // 2026-11-23 (integrator 275.0, coordinator ruling, at the release build of integ/275.0 b16cb3e7e6): six pins re-set at
  //   their measure, attributed per module (sourcemapped builds of 274.0 as shipped, 01658c0d75, and the head). game
  //   +4,646 B brotli over its pin (+4,723 over 274.0's build), cn +5,875, entry +425 (both), requests +3 (game, cn):
  //   turbo-spin-275 (hullFlight.ts and turboCooldown.ts new chunks, +2 requests; shellLabels.ts splits into its own
  //   chunk as its pad, couch and HUD importers changed, +1; input, vehicleActions, matchRuleset), death-flow-275
  //   (battleEnding ~0.3 KB, battleResultPresentationRuntime ~0.2 KB, matchRuleset), endscreen-modes-275's previews
  //   (garage.ts ~0.6 KB with the garage's rounds-carried row, previewVehicles.ts new ~0.2 KB), main.ts ~0.5 KB and
  //   playerBattleActions ~0.4 KB (notices, death-flow, turbo-spin, air-support together); phonePause.ts splits into its
  //   own chunk (+1 request; main.ts and settings.ts changed by those lanes) and aerialVision's chunk goes (-1; notices'
  //   aerialHud). fix/minimap-aircraft-glyph-275's move is chunk-neutral. The other rows hold their pins.
  // 2026-11-24 (integrator 276, coordinator ruling, at the release build of integ/276 9b4532f42c, after replay-lazy-276 put
  //   the replay recorder, store, setup and seat control behind replayRecordingAccess): five pins re-set at their measure,
  //   attributed per module (sourcemapped builds of 275.0 c7d111fad4 and the head). game +6,067 B brotli, cn +6,521,
  //   entry +7,266 (both), requests +3 (game, cn): new preloaded chunks battleScope.ts (battle-teardown-276, the one phase
  //   owner, ~0.7 KB), detRotation.ts (sim-det-trig-b, the deterministic core, ~0.8 KB), chineseTurretOutlines.ts
  //   (cn-turrets-276, ~0.9 KB) and pl01HullLine.ts (pl01-skirts-276, ~0.3 KB), the Garage's tank builders; donorBustleCut's
  //   chunk goes (-1). Entry: input.ts (19.4 KB raw) and armourOverlayDefault.ts leave the preloaded rosterState chunk for
  //   main (sim-det-trig-b 60e3569048 moved getStoredDifficulty out, so state.ts no longer imports input.ts: a placement,
  //   the page total unchanged), main.ts +3.8 KB raw (the 276 wiring: replay, teardown, notices, hud-bands), the replay
  //   recorder's lazy port replayRecordingAccess.ts +1.2 KB raw. gallery +964 B, +1 request: chineseTurretOutlines and
  //   pl01HullLine in, donorBustleCut out. The other rows hold their pins.
  // 2026-11-25 (integrator 276.1, coordinator ruling, at the release build of hotfix/276.1 b342086093): seven pins re-set
  //   at their measure, attributed per chunk (the live 276 page's preloads and the hotfix build's). Two new shared chunks:
  //   activeWorld.ts (the one-world fix e6af5ea4e7, mp-fixes-277, 115 B brotli; the game pages, +1 request) and
  //   keyboardOwnership.ts (typing-keys-277's isTypingTarget, 318 B brotli; every page that takes keys: game, cn, home,
  //   docs and gallery, +1 request each). game +782 B brotli and +2 requests, cn +960 and +2, entry +141 (both; the
  //   importers' wiring), home +390 and +1, docs +481 and +1, gallery +247 and +1. notFound holds its pin.
  // 2026-11-25 (integrator 277, ruled by Main 2026-11-25; hullThrusterPlumes owed to 278): game and cn re-set at the
  //   release build of integ/277 eed4e02567, attributed per chunk against a 276.1 release build (main 8716c0b1d7):
  //   game +10,037 B brotli (cn +10,504), +1 request (new cloudLayers +3,057 garage-env-276, hullThrusters +1,418
  //   thrust-flips-277, portraitFraming +725 notices-polish-277; gone treeSprayAtlas -9,898 and movementDispersion -82);
  //   decorations +8,980 is Rollup's re-chunking as treeSprayAtlas left the static graph (that set nets about -670 B);
  //   garageStage +2,679 garage-env-276; i18n catalog +525. Entry +4,419: hullThrusterPlumes.ts +1,787 (thrust-flips-277;
  //   battle-only, owed lazy to 278), main.ts +1,446 (six merges' wiring), garage-env-276 sky/env bakes about +800,
  //   gpuResetReport.ts +281 (mobile-gpu-reset-277), modal-layer-277 about +80. Gallery, home, docs and notFound hold.
  // 2026-11-26 (integrator 278, ruled by Main 2026-11-26): game and cn re-set at the release build of integ/278 8600e1f3ab,
  //   attributed per chunk against a 277-live release build (main 1e7afa12dc, which reads its pin within 116 B): game
  //   +700 B brotli (cn +1,085), +3 requests (new auxiliaryRoofGuns.generated +12,192 host-fleet-bytes-278, with
  //   fleetFactory -11,899 as the roof-gun table left it; fetchClasses +536 entry-bytes-278; photoModeChunk +338
  //   settings-unify-278; movementDispersion +82 Rollup's grouping; gone hullThrusters -1,418, lazy in entry-bytes-278,
  //   closing 277's hullThrusterPlumes debt). phonePause +6,606 carries settings-unify-278's input-settings model; i18n
  //   catalog +161; battleLoad +159. Entry -5,886 (entry-bytes-278, entry-cpu-278): the pin tightens. Owed to 279 (Main):
  //   phonePause's settings model lazy, and photoModeChunk off the up-front set. Gallery, home, docs and notFound hold.
  // 2026-11-29 (integrator 279, ruled by Main 2026-11-29): game, cn, gallery and docs re-set at the release build of
  //   integ/279 c19b37bc30, attributed per chunk against a 278-live release build (main b6c100411f): game +19,681 B
  //   brotli (cn +19,633), +1 request (new lifeScope +574 life-reset-279). tankFactoryCore +15,304: farHullDraw ~7.5 KB
  //   far-hull-279, eraCassetteSeat ~5.3 KB era-seat-279, slabDiagonalSettle ~2.3 KB slab-mirror-279, turretSeatRace
  //   ~2.0 KB turret-foot-seat-279, leopardXWedges ~1.2 KB leo2-wedge-fit-280; fleetLayouts +1,062; garageStage +583;
  //   movementDispersion +413 Rollup's grouping. Entry +480 (258,941 -> 259,421): soloBattleEntryRuntime +377 raw
  //   replay-receipts-279, combatWarmComposition +324 and deploymentShadowWarm +42 shader-key-mask-279-fb, main.ts +309
  //   life-reset/thrust-boosts/replay-receipts/fleet-debt/battle-retention, playerBattleActions +91 life-reset, +19
  //   mp-protocol-refusal-279 (matchClient's version refusal). gallery +16,991 (the same tankFactoryCore, fleetLayouts).
  //   docs +1,464, +1 request (new blobMediaFamily +350 media-blob-279; docs.js +615 and the en-US docs catalog +435
  //   docs-refresh-279). Owed to 280 (Main): far-hull and era-seat code off the boot chunk. Home and notFound hold.
  // 2026-11-29 (integrator 280, ruled intrinsic by Main 2026-11-29): game and cn total and entry +398 each.
  //   battle-retention-280 609104127e: pointerIntent.ts + bindActIntent in the entry Garage (+398 B br; chunkdiff
  //   i280-runs/chunkdiff.mjs vs w279/dist c19b37bc30). It must run as soon as the Garage shows, so it stays in the entry.
  // 2026-11-30 (integrator 280, ruled by Main 2026-11-30): game, cn and gallery totals re-set to the measured build of
  //   the leo2a7-cheeks-fenders-280 merge, no headroom: +288 B game/cn, +366 B gallery brotli vs the arch-17 merge
  //   5e4a5195b9. The Kevin-requested 2A7 cheek and front-fender code (leopardX.js +761 raw) plus the suit-dressing rows
  //   (fleetLayouts +247, type96bX +198); entry -86 B; requests unchanged. Entry pins, home, docs and notFound hold.
  // 2026-12-01 (integrator 280, ruled by Main 2026-12-01): game, cn and entry re-set to the measured build of the
  //   roster-growth-280 merge, no headroom: +527 B game/cn, +503 B entry brotli vs the pins. Cause: roster-growth's
  //   world-release/teardown entry code (+496 entry; Kevin "Merge it") and map-pictures' map-art data (+237 entry,
  //   inside the 256 B slack at its merge 6733775553). Requests unchanged; gallery, home, docs and notFound hold.
  // 2026-12-03 (integrator 281, ruled by Main 2026-12-02): game and cn totals re-set to the measured build at the end of
  //   281 batch A (cf65f12b18), no headroom: +268 B each vs the pins. Per merge, game brotli (cn moves the same):
  //   arch-37 +109, leo2rev-skirt +40, fx-light-root +260 (deploymentWarm.ts light-root cohorts), studio-wind +175
  //   (with a +1 request, folded back by its 0186e3314a), replay-drift +109, studio-wind's fold -195, then arch-38 +
  //   replay fix + fleet-reds -230 (checked as one set). Requests back at 166 / 167; entry 260028 (pin held); gallery,
  //   home, docs and notFound hold.
  // 2026-12-03 (integrator 281, ruled by Main 2026-12-03): game, cn, both entries and gallery re-set to the measured build
  //   of the final 281 tip (d657620bf8: B, fix283, the regen), no headroom. Per merge from one build of each B merge
  //   commit (game total / entry / gallery brotli; i280-runs/b-bundle): tank-photos, battle-growth, media-281, fx-seed
  //   noise (each within 60 B); polish-trio +1243 / -15 / +1253 (the three new heavy-cast tanks' nationalModernization
  //   design tables, lazy, and the heavy cast table in fleetLayouts); challenger1-front +719 / +125 / +532
  //   (challenger1XSupplied, fleetFactory); gun-collar +176 / +124 / +48; sword-tanks +1945 / +1258 / -45 (Sword Tanks'
  //   rules and HUD wiring in main: accepted for 281, owed to 282 as mode code that loads with its mode); fix283 and the
  //   regen about +260 / +240 (build noise range). Requests unchanged (166 / 167 / 87); home, docs and notFound hold.
  // 2026-12-09 (integrator 282, Main's re-pin ruling): game, cn and gallery re-set to the measured build of the final 282
  //   tip (2cb73a47af), no headroom; both entries hold (tip 261673 under 261775). One build of each first-parent commit
  //   since 4bd67259ae (game total / entry / rest / gallery brotli; i282-runs/b-bundle): base offset over the 281 pins
  //   +154 / -22 / +176 / +209 (281's gun-collar fix and regen, live in 281). seat-search +1120 / +280 / +840 / +755
  //   (the whole-fleet crew seat fit: fleetFactory, turretSeatPlane and the generated seat tables); gun-collar +75 /
  //   +171 / -96 / -145; the regen -130 / -73 / -57 / 0; every other merge 0 outside the entry. The entry moves -221..+280
  //   on commits that change no bundled source (test-audit +207, version +65): build noise. Sword-tanks' +1.26 KB entry
  //   (owed from 281) is carried to 283. Requests unchanged (166 / 167 / 87); home, docs and notFound hold.
  // 2026-12-10 (integrator 283, Main's re-pin ruling): game and cn re-set to the highest of the three 283 builds that hold
  //   the sword (4df53d17f5, add05186d1, c354edfcf6), no headroom; gallery, home, docs and notFound hold. Per merge (one
  //   build each; requests / gzip / brotli / entry brotli): sfx-coverage, against the 282 pins, 166 / +77 / -73 / -175 (build
  //   noise); sword-combos +1 / +8176 / +7233 / +3381 on game (cn +1 / +8195 / +7211 / +3381): its rules, stances and
  //   moves load with main, and the +1 request is the new swordStreakLook chunk (src/fx/swordStreakLook.ts, imported by
  //   game/swordFx.ts and game/swordBladeVisual.ts); the sword wiring 0 / -2 / -42 / -42 (noise); hit-routes tools only.
  //   This closes the Sword Tanks +1.26 KB entry carried from 282. tools/bundle-budget.json's game and cn gzip pins are the
  //   max of the 4 builds of that source + 32 B: measured spread game 1578382-1578387, cn 1640748-1640753 (5 B); +32 B =
  //   build noise slack, gzip only (Main's ruling after a rebuild of unchanged source came in 2 B over the max).
  // 2026-12-16 (integrator 284, Main's C6 ruling): every row re-set to the measured build of the final 284 tree
  //   (cafcc0c52a), no headroom; two measures of that dist with no rebuild came out identical. Brotli vs the 283 base
  //   87a56ad799 / vs the lane base c7eee52a34 (i284-runs/logs/ckpt-c6): game +13,299 / +10,363, cn +13,349 / +10,336,
  //   gallery +12,691 / +10,146; no single chunk file grows more than +7,484 B vs c7ee. Causes: stowage-kits 40e778b39b
  //   (decorations.ts, +7,155 B in the up-front decorations chunk); russia-ifv bdd8f0deda (new t15X chunks, lazy);
  //   olifant-optimum2-tierx a91437bf36, whose src/vehicles/profiles/olifantOptimum2Armor.ts (1cc1ab96e6, imported by
  //   southAfricaSpecs.ts and centurionFamily.ts) is its own 673 B up-front chunk: the +1 request on game, cn and gallery
  //   (owed post-284: fold profile-sized modules into their importer's chunk); fleetFactory +1,160 from a91437bf36,
  //   south-africa-gt9 7baa85e5f5, 40e778b39b and bdd8f0deda. The entry is re-pinned at its measure 265,118 (+137).
  //   home, docs and notFound were already over their pins at 87a with no source change: their raw bytes are equal in
  //   all three builds, but the content-hashed chunk names they load (i18n, publicNav, publicPages, main) change at a
  //   fixed length, and brotli packs the new names differently (home 30,768 / 30,756 / 30,780 at 87a / c7ee / final).
  // 2026-12-22 (286, Main): game and cn re-set to the larger of two builds of the 286 tree: brotli +1,626 B on 285's pins,
  //   the entry +1,222 B, raw +5,255 B. Cause: translucent-plates-286 in the entry (src/ui/glassPlates.ts, the glass
  //   tokens, medalArt.ts awardTones). The two builds differ by 231 B, the commit stamp alone.
  // 2026-12-22 (287, Main): game, cn and gallery re-set to the largest of three builds of the 287 code (82 B apart, the
  //   commit stamp alone): brotli +2,200 B on game and cn, +2,295 B on gallery, raw +5,964 / +5,659 B. Causes:
  //   draw-batching-287 (tankFactoryCore +3.7 KB raw) and occlusion-cull-287 (the map chunk +9.3 KB raw, less 6.2 KB of
  //   the near-tree cull it replaces). The +1 request is src/engine/pieceFrames.ts, its own 1.5 KB chunk.
  game: { brotliBytes: 1344441, requests: 169, entryBrotliBytes: 266218 },
  cn: { brotliBytes: 1394381, requests: 170, entryBrotliBytes: 266218 },
  gallery: { brotliBytes: 838201, requests: 89 },
  home: { brotliBytes: 30780, requests: 9 },
  docs: { brotliBytes: 40784, requests: 14 },
  notFound: { brotliBytes: 20012, requests: 7 },
});
/** Byte noise between two builds of the same code (chunk hashes in import specifiers); requests have none. The entry's
 *  256 B covers its commit-hash noise, up to 201 B over five builds in round seven (owner approved 2026-11-13, V11). A
 *  page total includes its entry chunk, so the same noise moves it: its slack matches the entry's (owner, 2026-11-13). */
const BUNDLE_SLACK = { brotliBytes: 256, entryBrotliBytes: 256, requests: 0 };

const SLACK = { lcpMs: 150, cls: 0.005, tbtMs: 50, inpMs: 24, shellMs: 24, contentMs: 50, inpP98Ms: 24, longTaskMs: 30,
  droppedFrames: 2, consoleErrors: 0, consoleWarnings: 0, heapGrowthMb: 2, nodeGrowth: 50, canvasViolations: 0 };

/** The screen a recorded press or step belongs to. */
export function surfaceOf(kind) {
  const canvas = /^canvas:([^:]+)/.exec(String(kind));
  if (canvas) return canvas[1];
  const id = String(kind).replace(/^(sweep|pick|memory):/, '$1-');
  if (/^(home|cn-home)/.test(id)) return 'home';
  if (/^(docs|manual|home-to-docs|gallery-to-docs)/.test(id)) return 'docs';
  if (id === 'not-found') return '404';
  if (/^(gallery|home-to-gallery)/.test(id)) return 'gallery';
  if (/^(studio|home-to-studio)/.test(id)) return 'studio';
  if (/^(settings|garage-settings)/.test(id)) return 'settings';
  if (/^(deploy-launch|garage-to-battle)/.test(id)) return 'battle-load';
  if (/^(deploy|garage-battle-setup|battle-setup)/.test(id)) return 'deploy';
  if (/^record/.test(id)) return 'record';
  if (/^(garage-private-lobby|lobby)/.test(id)) return 'rooms';
  if (/^(end-to-garage|battle-end)/.test(id)) return 'battle-end';
  if (/^watch/.test(id)) return 'watch';
  if (/^battle-steady/.test(id)) return 'battle-hud';
  if (/^(game-boot|gate-to-garage)/.test(id)) return 'boot';
  if (/^memory-/.test(id)) return id.slice('memory-'.length);
  if (/^(recover|context-restore|chunk-)/.test(id)) return 'recovery';
  return 'garage';
}

/** The lane a surface's misses go to (UI-LOCKDOWN Owners). */
export function ownerOf(surface) {
  if (['home', 'docs', '404', 'deploy', 'settings', 'record', 'rooms', 'boot'].includes(surface)) return 'premiere-site';
  if (['gallery', 'studio', 'garage'].includes(surface)) return 'premiere-gallery-studio';
  if (['battle-load', 'battle-end', 'watch'].includes(surface)) return 'premiere-battle';
  if (surface === 'battle-hud') return 'perf';
  return 'nav-perf';
}

const quantile = (values, q) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
};
const worst = (values) => (values.length ? Math.max(...values) : null);
const rigOf = (file) => (/\.phone[.]/.test(file) ? 'phone' : 'desktop');
const listJson = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('programs.') && !f.startsWith('boot.')) : []);

/** Every measurable value by class/surface/rig/metric, from nav-timeline and click-timeline run directories. */
export function collect({ nav = [], click = [], bundle = null } = {}) {
  const values = new Map();
  const add = (cls, surface, rig, metric, value) => {
    if (value == null || Number.isNaN(value)) return;
    const key = `${cls}/${surface}/${rig}/${metric}`;
    if (!values.has(key)) values.set(key, { cls, surface, rig, metric, values: [] });
    values.get(key).values.push(value);
  };
  // a built dist's routes (tools/bundle-budget.mjs measureDist*: { route: { brotli, requests, entryBrotli } })
  for (const [route, page] of Object.entries(bundle ?? {})) {
    add('bundle', route, 'any', 'brotliBytes', page.brotli);
    add('bundle', route, 'any', 'requests', page.requests);
    // only the game documents start with an application entry (a public page's first chunk is arbitrary: bundle-budget.mjs)
    if (page.entryBrotli != null && (route === 'game' || route === 'cn')) add('bundle', route, 'any', 'entryBrotliBytes', page.entryBrotli);
  }
  for (const dir of nav) {
    for (const file of listJson(dir)) {
      const step = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      if (step.error || !step.step) continue;
      const rig = rigOf(file), surface = surfaceOf(step.step);
      // runs before 2026-10-25 carry no journey group: a public page by its surface
      const group = step.group ?? (['home', 'docs', '404'].includes(surface) || /^(home-to-gallery|gallery-dossier)$/.test(step.step) ? 'public' : 'game');
      if (Array.isArray(step.consoleErrors)) add('everywhere', surface, rig, 'consoleErrors', step.consoleErrors.length);
      if (Array.isArray(step.consoleWarnings)) add('everywhere', surface, rig, 'consoleWarnings', step.consoleWarnings.length);
      if (group === 'public') {
        add('public', surface, rig, 'lcpMs', step.lcp);
        add('public', surface, rig, 'cls', step.cls);
        add('public', surface, rig, 'tbtMs', step.tbt);
        add('public', surface, rig, 'inpMs', step.inp);
      } else if (group === 'game') {
        add('app', surface, rig, 'contentMs', step.content == null ? null : Math.max(step.content, step.fcp ?? 0));
        add('app', surface, rig, 'inpP98Ms', step.inp);
        add('everywhere', surface, rig, 'cls', step.cls);
      }
    }
  }
  for (const dir of click) {
    for (const file of listJson(dir)) {
      const run = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      if (!Array.isArray(run.samples)) continue;
      const rig = run.profile === 'phone' || rigOf(file) === 'phone' ? 'phone' : 'desktop';
      for (const sample of run.samples) {
        const surface = surfaceOf(sample.kind);
        // (UI-LOCKDOWN A) the canvas rule: each check's violations, from canvasProbe and from --canvas presses
        const canvasResult = sample.canvas ?? sample.census?.canvas;
        if (canvasResult && !canvasResult.error) add('everywhere', surface, rig, 'canvasViolations', canvasResult.violations?.length ?? 0);
        if (/^canvas:/.test(sample.kind)) continue;
        if (/^memory:/.test(sample.kind)) {
          if (sample.error) continue;
          add('everywhere', surface, rig, 'heapGrowthMb', Number((sample.heapDeltaBytes / 1048576).toFixed(2)));
          add('everywhere', surface, rig, 'nodeGrowth', sample.nodeDelta);
          continue;
        }
        if (sample.error) continue;
        const census = sample.census;
        if (census && !census.error) {
          add('everywhere', surface, rig, 'consoleErrors', census.consoleErrors?.length ?? 0);
          add('everywhere', surface, rig, 'consoleWarnings', census.consoleWarnings ?? 0);
        }
        // the recovery probes and the idle windows score their console only; a battle's live frames are the perf lane's
        if (surface === 'recovery' || sample.duration == null || /^battle-steady|^garage-idle/.test(sample.kind)) continue;
        add('app', surface, rig, 'inpP98Ms', Math.round(sample.duration));
        if (sample.shownMs != null) add('app', surface, rig, 'shellMs', sample.shownMs);
        add('app', surface, rig, 'contentMs', sample.doneMs ?? sample.shownMs);
        if (census && !census.error) {
          add('app', surface, rig, 'longTaskMs', census.worstLong ?? 0);
          add('app', surface, rig, 'droppedFrames', census.droppedFrames ?? census.frames33 ?? 0);
        }
      }
    }
  }
  return values;
}

const budgetFor = (cls, metric, rig, surface) => {
  if (cls === 'bundle') return BUNDLE_BUDGETS[surface]?.[metric] ?? null;
  const value = BUDGETS[cls === 'everywhere' && metric === 'cls' ? 'public' : cls]?.[metric];
  return value != null && typeof value === 'object' ? value[rig] : value;
};

/** Scored rows: { key, cls, surface, rig, metric, value, budget, pass, samples, owner }, misses first. */
export function evaluate(values) {
  const rows = [];
  for (const [key, entry] of values) {
    const budget = budgetFor(entry.cls, entry.metric, entry.rig, entry.surface);
    if (budget == null) continue;
    const value = entry.metric === 'inpP98Ms' ? quantile(entry.values, 0.98) : worst(entry.values);
    rows.push({ key, cls: entry.cls, surface: entry.surface, rig: entry.rig, metric: entry.metric, value, budget,
      // canvas rule misses go to the canvas-ui migration (UI-LOCKDOWN A), not the surface's lane
      pass: value <= budget + (entry.cls === 'bundle' ? BUNDLE_SLACK[entry.metric] ?? 0 : 0), samples: entry.values.length,
      // canvas misses go to the canvas-ui migration (UI-LOCKDOWN A); bundle growth to the integrator, who splits it by head
      owner: entry.metric === 'canvasViolations' ? 'canvas-ui' : entry.cls === 'bundle' ? 'integrator' : ownerOf(entry.surface) });
  }
  return rows.sort((a, b) => Number(a.pass) - Number(b.pass) || a.key.localeCompare(b.key));
}

/** --check: misses the known list lacks, and listed misses past their recorded value; and listed ones now passing. */
export function compare(rows, known = {}) {
  const regressions = [], fixed = [];
  for (const row of rows) {
    const was = known[row.key];
    if (row.pass) { if (was) fixed.push(row); continue; }
    if (!was) { regressions.push({ ...row, why: 'new miss' }); continue; }
    // bundle growth holds only under a named ruling, and only up to the bytes that ruling recorded
    if (row.cls === 'bundle') {
      if (typeof was.ruling !== 'string' || !was.ruling.trim()) regressions.push({ ...row, why: 'growth without a named ruling' });
      else if (row.value > was.value + (BUNDLE_SLACK[row.metric] ?? 0)) regressions.push({ ...row, why: `past its ruling's ${was.value}` });
      continue;
    }
    const slack = SLACK[row.metric] ?? 0;
    if (row.value > was.value * 1.25 + slack) regressions.push({ ...row, why: `worse than ${was.value}` });
  }
  return { regressions, fixed };
}

function table(rows) {
  const lines = ['| surface | class | rig | metric | value | budget | samples | owner |', '|---|---|---|---|---:|---:|---:|---|'];
  for (const r of rows) lines.push(`| ${r.pass ? '' : '**MISS** '}${r.surface} | ${r.cls} | ${r.rig} | ${r.metric} | ${r.value} | ${r.budget} | ${r.samples} | ${r.owner} |`);
  return lines.join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2);
  const many = (name) => argv.filter((a) => a.startsWith(`--${name}=`)).map((a) => resolve(a.slice(name.length + 3)));
  const [dist] = many('dist');
  const bundle = dist ? (await import('./bundle-budget.mjs').then((m) => m.measureDistAsync(dist))).measures : null;
  const rows = evaluate(collect({ nav: many('nav'), click: many('click'), bundle }));
  if (!rows.length) { console.error('frontend-budget: nothing recorded (pass --nav=<run>/<label>, --click=<run>/<label> and/or --dist=<dir>)'); process.exit(2); }
  const misses = rows.filter((r) => !r.pass);
  console.log(table(rows));
  console.log(`\nfrontend-budget: ${rows.length - misses.length} within budget, ${misses.length} misses`
    + ` (${[...new Set(misses.map((r) => r.owner))].join(', ') || 'none'})`);
  if (argv.includes('--write')) {
    const kept = existsSync(BUDGET_PATH) ? JSON.parse(readFileSync(BUDGET_PATH, 'utf8')).known ?? {} : {};
    // bundle rows are never written here: each needs its ruling by hand (the ones already ruled are kept)
    const known = Object.fromEntries([...misses.filter((r) => r.cls !== 'bundle').map((r) => [r.key, { value: r.value, owner: r.owner }]),
      ...Object.entries(kept).filter(([key, row]) => key.startsWith('bundle/') && row.ruling)]);
    writeFileSync(BUDGET_PATH, `${JSON.stringify({ note: 'Known frontend budget misses (tools/frontend-budget.mjs --write); each names its owning lane. Remove a row when its surface passes.', known }, null, 1)}\n`);
    console.log(`frontend-budget: wrote ${misses.length} known misses to ${basename(BUDGET_PATH)}`);
  } else if (argv.includes('--check')) {
    const known = existsSync(BUDGET_PATH) ? JSON.parse(readFileSync(BUDGET_PATH, 'utf8')).known ?? {} : {};
    const { regressions, fixed } = compare(rows, known);
    for (const r of fixed) console.log(`  now within budget: ${r.key} (${r.value} <= ${r.budget}); remove its known row`);
    for (const r of regressions) console.log(`  REGRESSION ${r.key}: ${r.value} (budget ${r.budget}; ${r.why}) -> ${r.owner}`);
    console.log(`frontend-budget --check: ${regressions.length ? `FAIL (${regressions.length})` : 'PASS'}`);
    if (regressions.length) process.exitCode = 1;
  }
}
