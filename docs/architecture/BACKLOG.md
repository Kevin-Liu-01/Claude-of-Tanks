# Architecture backlog

Work that converges the codebase on [MAP.md](MAP.md). One task is one verified batch: migrate every caller, delete
the replaced code, remove its lines from `tools/module-boundaries.pin.mjs`, add or tighten a check. Status: `open`,
`next`, `done (<batch>)`, `PENDING CONFIRMATION` (a product decision, protocol or save/replay format change, or a
binding-convention change for the owner, through Main), `blocked (<reason>)`. "Hot" marks files an integration round is
changing; take those after it ships.

## Boundaries and cycles

| Id | Task | Evidence | Risk | Status |
| --- | --- | --- | --- | --- |
| T-graph-1 | One import reader in tools; layer and cycle receipt with a shrink-only pin | 7 resolvers, 5 walkers; no cycle check | none (tools only) | done (arch-1) |
| T-graph-2 | Fold the selftest cache's and changed-only graph's twin resolvers (TypeScript AST, template/glob specifiers) into one module | `tools/selftest-cache.mjs:139`, `tools/changed-only/graph.mjs:207` | receipt selection; changed-only is hot in 279 | DONE arch-16 (`resolveInputPath` in `tools/static-import-closure.mjs`; parity with the frozen twin in `module-boundaries.selftest`; selection and changed-only marks identical before/after) |
| T-graph-3 | Path-blind regen step keys: a file reached only through imports is keyed by its token stream (comments and whitespace dropped), with each import specifier replaced by its target's own token identity, and no path. Files read as data, directories, and files that use their own location (`import.meta.url` outside a Worker URL, `import.meta.dirname`, `__dirname`, `process.cwd()`) keep `file:path:hash` rows | arch-15's move re-keyed 313 ids and 33 maps for 0 output bytes (Main 2026-11-30) | a missed re-key ships stale generated output | DONE arch-18 (`code-tokens.mjs`, graph.mjs rowsOf `pathBlind`, `KEYS_279` and `rekey.mjs --from=279`; receipt `path-blind-keys.selftest`; window 549 commits: 2 diverged, both outputs unchanged). Pass rule, registered before building: (1) the ee01034e2f..61bca5dc3c move, and a planted rename, re-key 0 ids and 0 maps; (2) controls: one constant changed in a fleet-core file re-keys every id that loads it; re-pointing an import between two files in the closure re-keys; moving a file that reads its own location re-keys; a comment-only edit re-keys 0 unless the comment is a bundler annotation (`@__PURE__`, `#__PURE__`, `#__NO_SIDE_EFFECTS__`, `@vite-ignore`, any `@__X__`/`#__X__`), which stays a token: removing one `@__PURE__` from a fleet-core file re-keys every id that loads it; (3) over every first-parent main commit from round 270 through 69a9fdcb55, or the last 200 if that is more, each commit where the old key moved and the new one did not has its committed outputs unchanged or integ's normalized bundle identical; one miss fails the design; (4) a warm planning call stays within 4.1 s and 650 MB plus 10 %; the cold first call is reported (approved by Main 2026-11-30, arch-18) |
| T-graph-4 | `rekey.mjs --recorded=<rev>`: carry a table recorded before a path-only move. The 279 state is computed on a scratch checkout of `<rev>` (named by the caller: the commit the table was recorded on); an entry carries only when its recorded in-key, out-key and roster equal the 279 keys at `<rev>`, its path-blind in-key at `<rev>` equals the one now, and its out-key now equals the one at `<rev>`; anything else stays due. Controls: a planted stale entry stays due; a code edit after `<rev>` leaves the ids that load it due; the arch-15 move replayed between `<rev>` and now carries every entry; a wrong `<rev>` carries none | today a table recorded before a move is stale under the 279 keys, so `--from=279` carries nothing (stale entries stay due, regen-keys.selftest:111) and the move costs a whole-fleet regen | a carried entry skips a regen: every condition must hold | open (build only when a path-only move lands with no fleet-core change beside it; integ/280 owes a whole-fleet regen anyway, Main 2026-11-30) |
| T-lazy-1 | Move `src/app/lazyChunk.ts`, `lazyRuntimeOwner.ts`, `lazyImportRetry.ts` to a foundation leaf; unpins 19 edges | they import nothing outside `src/app` | mechanical; ~25 importers, some hot | DONE arch-15 (`src/lazy/`, rule `lazy-chunk-policy-is-a-leaf`; byte-neutral regen proof owed with T-graph-2) |
| T-shared-1 | Move pure presentation definitions out of `src/game` (`eraActivation`, `weaponHitKind`, `shotCadence`, `killcamScreen`, `playerVisibility`) to a DOM-free shared leaf | imported by fx, audio, ui; no or core-only imports | none | open |
| T-shared-2 | Move `gunshipVisual.ts`, `missionAttachmentVisual.ts` (three.js, caches) to `src/fx` | fx→game, mp→game edges | none | open |
| T-ui-leaf-1 | Move `glacisText`/`glacis.js` to vehicles, `minimapAssetRuntime` to world; split locale/preference leaves (`i18n` `getLocale`, `accessibilityPreferences`, `flagCodes`, `minimapAssetUrl`, `techTree/tiers`) so lower layers stop importing `src/ui`; `engine/lighting.ts`'s `src/dev/debugIntent.ts` read | 18 edges | `materials.ts` is hot | open |
| T-telemetry-1 | A shared telemetry-schema leaf both `src/entry/telemetry.ts` and `server/telemetryRecord.ts` import; the renderer stops bundling the server validator | `entry/telemetry.ts:29-38` copied limits; `engine/blackWorldGuard.ts` imported the 594-line validator | none | done (arch-2) |
| T-mp-1 | Online driver off the local driver: `hostRulesetFor` and the operations table to `src/sim`; `preBattleCountdown`, `appLifecycle`, `couchSeats`, `jevProtocol` to shared leaves | `mp/host/hostRuleset.ts:13` reaches `localStorage` | must-keep authority receipts | open |
| T-tools-1 | Test oracles under `src/` (`*TestOracle.mjs`, `*Test.mjs`) are named outside the receipt conventions; the guard now classes them as test code | | none | done (arch-1, by classification) |
| T-cycles | Cut the 6 file cycles: `sim/auxiliaryState.ts` leaf; `world/rockPieces.ts`; `arcticKit.ts`; the two vehicle profile families | load-safe only by hoisting | generated bytes must stay identical; `damage.ts` hot | open |
| T-lazy-1b | TODO with the next CSP change: `index.html:939`'s inline boot script comment still names `src/app/lazyImportRetry.ts` (now `src/lazy/`). Fix it in the same commit as the next change to that script, then `node tools/contentSecurityPolicy.mjs --write` | its hash `sha256-/E2jY4uUOhsDB3sUCXfSOAUcHS+Iqt00AfENUwJnVK8=` in `vercel.json`'s Content-Security-Policy; a comment-only edit would move it alone | a CSP header change | open (kept on purpose, Main 2026-11-30) |
| T-ui-rule | After T-lazy-1 and T-ui-leaf-1: add rules for `src/ui`/`src/game` → `src/app` and for `src/ui` in `driver-boundaries` `CORE_FORBIDDEN` | | none | open |

## Domain

| Id | Task | Evidence | Risk | Status |
| --- | --- | --- | --- | --- |
| T-loop-1 | One core step for `state.ts simStep` and `authoritativeMatch.ts step`, in phases: end-of-step fire/repair/destruction, impact pricing, ram, clock preamble first | ARCHITECTURE §1.6 named follow-up; divergence table in MAP | deterministic output; parity receipt covers only a Verdant 1v1 | open (extend parity coverage first) |
| T-rules-1 | Move duplicated rule constants to one owner each (`FIRE_TICK_S`, `RAM_PAIR_COOLDOWN_S`, impact thresholds, `ramPairKey`, smoke cap 84 and life 18, zone/flag timings in `matchModes.ts`) and add a duplicate-constant check over the two loops | `state.ts:683`, `authoritativeMatch.ts:534`, `migrationState.ts:503` | byte-neutral; `state.ts` likely hot | open |
| T-rng-1 | One `sim/rng.ts` `mulberry32` replacing 46 copies | ARCHITECTURE §1.4 says copy it verbatim and create no shared file | byte-neutral | DECLINED by Main (2026-11-28): §1.4 stays |
| T-rng-1b | A census that every mulberry32 copy draws §1.4's sequence and that sim/fx/world/vehicles hold no other random source | Main's replacement for T-rng-1; strict text equality would regenerate hash-pinned modules, so the check is output equality (Main accepted) | none; spotting, bot routes and map picks now require their stream | DONE arch-3 |
| T-scalar-1 | `sim/scalar.ts` and `sim/detAngle.ts` with named variants; migrate byte-identical bodies only | 72 `clamp`, 7 `wrapAngle` variants | `-0` and rounding differences change bytes if mixed | open |
| T-state-1 | `strikeViewState` gets one writer (the air-support HUD) and a battle scope | two writers | none | open |
| T-matchactor-1 | Make the match actor's ruleset argument required (it silently falls back to plain mode rules) | `server/match/matchActor.ts:516` | hash-pinned authority | open |

## Contracts, config, auth, network

| Id | Task | Evidence | Risk | Status |
| --- | --- | --- | --- | --- |
| T-config-1 | One rooms-address leaf: `isLocalNetworkHost`, port 8792, `VITE_ROOMS_URL`; pad and play menu read it | 2 resolvers that differ; port in 4 places | misconfigured builds behave alike | DONE arch-13 (Main 2026-11-28: a misconfigured `VITE_ROOMS_URL` fails the build; one runtime resolver with the official/LAN fallback; `?roomsPort=` and `?padService=` on local-network hosts only) |
| T-config-2 | Deployment policy out of `api/_lib/policy.ts` into a shared leaf; delete the `src/officialHost.ts` re-export; analytics uses the policy's host check | 3 bypassing importers | none | DONE arch-13 (`src/deploymentPolicy.ts`; host-literal census in `deployment-policy.selftest`) |
| T-mp-2 | Delete `server/dedicatedWorldCollisionBrowser.ts` (only its receipt used it) | `worldCollision.selftest` already checks the fetched loader | none | DONE arch-7 |
| T-mp-3 | Pad reconnect loops use `reconnectDelayMs` | `padLobby.ts`, `padLink.ts` | the pad's first retry 250 ms ±20 % (was 500 ms); multiplayer unchanged | DONE arch-5 (approved by Main 2026-11-28): one leaf `src/reconnectBackoff.ts` |
| T-mp-4 | `inProcessHost.ts` to test support; delete `cloudflare/rooms/src/matchHost.ts` pass-through; rename the two `LocalRoomService` types | | none | DONE arch-7 (`inProcessHost.test-support.ts`; the match service's registry is `server/match/serviceRooms.ts` `ServiceRooms`) |
| T-mp-5 | The physics-module fetch and the `?simKernels` flag parsed once | 2 loaders, 2 parsers | none | open |
| T-auth-1 | `seatClaims.ts` exports the secret minimum and the usable-secret check; drop the test-only web signer | length in 4 places | token bytes unchanged | DONE arch-4; `src/mp/host/migrationState.ts` arch-11 (after 279) |
| T-b64-1 | `src/game/studioSceneShare.ts` keeps its own base64url codec beside `src/mp/match/base64url.ts` | two codecs for one encoding | scene links unchanged | open (studio is a hot shell; check 279 first) |
| T-worker-1 | Worker clients on `src/workerCalls.ts`, the two identical pools as one; census receipt over `new Worker(` | 8 hand-rolled | fallback paths | open |
| T-cache-1 | One bounded-map leaf for the 21 hand-rolled evictions | | none | open |

## UI and design system

| Id | Task | Evidence | Risk | Status |
| --- | --- | --- | --- | --- |
| T-ui-1 | One HTML escaper (`components/escape.ts`); fixes the `replayBar` attribute gap | 32 copies | none visible | open |
| T-ui-2 | One `formatClock` | 12 copies; "1:60" and 0:59/1:00 disagreements | player-visible (fixes) | PENDING CONFIRMATION |
| T-ui-3 | One reduced-motion leaf honouring the in-game setting | 3 copies ignore it | player-visible (fixes) | PENDING CONFIRMATION |
| T-ui-4 | Element builders, tab roving, dialogs on the kit | 8/7/3 | focus and stacking | open |
| T-ui-5 | `unused-exports` mode that ignores receipts and tools; delete test-only code it finds | `gallery/overlays.ts`, `recordFocusWrap` | none | open |
| T-storage-1 | One storage leaf with a key registry; census receipt | 49 direct callers, 9 accessors | none | open |
| T-storage-2 | One typed reader of `cot.settings.v1` | 4 parsers, 3 default copies | defaults must not drift | open |
| T-ui-6 | Canvas colours into the style-literal census; numbers in `t()` through `formatNumber` | | locale-visible | open |
| T-ui-7 | Retire the `uiIconSVG` shim (327 calls) for typed `icon()` | | mechanical | open |

## Tools and toolchain

| Id | Task | Evidence | Risk | Status |
| --- | --- | --- | --- | --- |
| T-tools-2 | Ratchets: free-port finders onto `bindFirstFree`; Vite servers onto `toolServerOptions`; `sleep`/`sha256` helpers | 5, ~110, 116 | none | open |
| T-tools-3 | `tools/mp-soak.mjs` spawns the deleted `server/match/main.ts`: repoint it at the rooms service or retire it with its receipt and npm script | live: npm script, receipt, the documented known-red | none | DONE arch-20 (the in-process service is the soak's only server: the child mode, `--server` and the wall-clock ack form left; receipt `url-targets.selftest`: every `new URL('<literal>', import.meta.url)` in code names something in the tree, `?query`/`#hash` stripped, receipts left out, a shrink-only pin of 1 with its reason). Pass rule, registered before building: (1) `npm run test:net:v2:soak -- --duration=30` fails today (match service exited early) and reaches a verdict in-process at full roster after; the full run's verdict and numbers reported, STARVED a finding; (2) `mp-soak.selftest` passes before and after with the same gates; (3) no child-mode code or doc line left; (4) the class receipt with its control: mp-soak's main.ts URL planted back fails naming it (approved by Main 2026-11-30) |
| T-tools-5 | QUESTION, nothing to build yet (Main 2026-11-30): does `npm run test:net:v2:soak` load-test what ships? Found (arch-20): production multiplayer is a player's browser hosting the match (`src/mp/host/matchHostCore.ts` in the host's Worker) over WebRTC data channels; the Cloudflare Rooms Worker (`cloudflare/rooms/src/room.ts`: `RoomActor`, `createP2pMatchHost`) only admits, elects the host, signs seats and mints TURN, and runs no simulation. The soak's `server/match/service.ts` (also the LAN helper `server/rooms/serve.ts` and the receipts' host) and the browser host share the authority core: `createMatchActor` (`server/match/matchActor.ts`), its fixed-step `loop.ts`, `inputBuffer.ts`, `entityRows.ts`, the wire codec. They differ in what wraps it: ws over TCP on Node's main thread vs data channels from a browser Worker (`HostPort`), `verifySeatToken` vs `verifySeatTokenWeb`, `serverWorldKernels` vs `loadCollisionWorld`/`loadWorldKernels`, `hostRulesetFor`, migration keyframes. So the soak measures the shared authority's tick cost, ack and pose gates under load, not the shipped host's runtime or transport; that is `npm run test:net:v2:p2p:soak` (`tools/mp-p2p-soak.mjs`: headless Chrome, real WebRTC, the browser host's Worker, migrations, §13.8 budgets), manual. Open: keep both (authority core vs shipped stack), or retire the wire soak's full run in favour of the P2P soak and keep only its short receipt | the soak's server is not the shipped host | a soak result read as the shipped stack's | open (question for Main/owner) |
| kept-media | The 16 unreferenced media-r5 scene scripts (home-stills, near-records, site-sheet, site50-*, versus/v6 vs01-vs10) | kept: media provenance (Main 2026-11-28) | none | kept |
| T-tools-4 | Gate library code out of `gate.mjs` into `red-receipts.mjs` | `lane-reds.mjs` imports a CLI entry | none | open |
| T-tools-check-1 | `test-audit --check` fails whenever `--write` would change docs/TEST-AUDIT.md | Main 2026-11-28: it passed on integ/279 with five rows missing | tooling only | DONE arch-6 |
| T-tools-check-2 | `run-selftests` partial tier: fail when a tier run silently drops registered receipts, naming them | Main 2026-11-28 | tooling only | DONE arch-12, arch-14 (an entry matching receipts only in another tier fails, named; one matching no registered receipt fails closed, Main 2026-11-29) |
