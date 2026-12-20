# Architecture governance progress

One entry per round: what was found, what changed, the checks run and what the pin now holds. The task pool is
[BACKLOG.md](BACKLOG.md); the map is [MAP.md](MAP.md).

## Round 1: arch-1, one import reader and the module-boundaries receipt (2026-11-27)

- Base: origin/main b6c100411f (release 278 live). Release 279 integrating; this round touches only tools/ and docs/,
  none of them in integ/279's diff.
- Phase 1 maps: MAP.md (layers, dependency graph, state ownership, duplicates, technical solutions, standards), the
  task pool, ADR 0001. Four read-only surveys (UI, network and contracts, domain, infrastructure) fed the duplicate
  lists.
- Change: `tools/static-import-closure.mjs` is the one import reader (`importEdgesOf`, `moduleImportEdges`,
  `resolveImportSpecifier`, `parseModule`). Migrated `driver-boundaries.mjs`, `i18n-page-catalogs.mjs`,
  `bundle-budget.mjs` (and its receipt), `local-import-integrity.selftest.mjs`, `src/mp/room/roomWorkerProgram.selftest.mjs`;
  deleted their resolvers and walkers (3 resolvers, 4 edge walkers). Added `tools/module-boundaries.mjs` with 5 layer rules and the cycle check, its pin
  (6 cycles, 60 layer edges) and its receipt (seeded cycle, layer, stale-pin, unresolved and resolver violations).
- Behaviour: no runtime file changed. The canonical resolver resolves a directory specifier to its `index.ts` where two
  old copies returned the directory; no import in the tree names a directory, so every caller's result is unchanged.
- Pin after: 6 cycles; layer edges 60 (foundation 52, online driver 7, services 1); 3 pinned resolvers.
- Found while merging with integ/279: its Field Manual chapters import `tools/media-files.mjs`. The chapters are
  build-time generators, so the rules name them as such (`BUILD_TIME`) instead of pinning: they may use tools, and a
  fifth rule keeps shipped code from importing them. Checked on a scratch merge of this commit into integ/279.
- The repository hygiene receipt forbids a file named `TASKS.md` (transient task notes), so the pool is `BACKLOG.md`.
- Independent review: no code defect; every migrated caller gives identical results on all 6,737 tracked files, and the
  cycle finder matches an independent Kosaraju pass. Its findings, all taken: MAP.md's counts; a seventh resolver (the
  rooms Worker program receipt, now on the reader); test files counted as runtime and one shipped `.browser.ts` excluded
  (classification fixed, which also retires the test-oracle pin line); unresolved imports dropped silently (now reported);
  the services rule's `src/pad` exception written down.

## Round 2: arch-2, the telemetry schema leaf (2026-11-28)

- Base: arch-1 (5264d79b02), on origin/main b6c100411f. No file in integ/279's diff.
- Found: the page's beacon (`src/entry/telemetry.ts`) copied the record's schema version, timing and note limits and the
  stage-column list from `server/telemetryRecord.ts`, with nothing checking they matched; the render guard
  (`src/engine/blackWorldGuard.ts`) imported the services' 594-line validator for its record encoding, so the renderer
  bundled it. `src/entry` held only the beacon, which imports nothing, yet the layer rules filed it as composition.
- Options weighed: an equality receipt over the copies (keeps two definitions); moving the beacon out of `src/entry`
  (churn, no gain); one import-free schema leaf beside the beacon plus the encoding beside its only writer (chosen).
- Change: `src/entry/telemetrySchema.ts` (version, limits, stage slots), imported by the beacon and the record;
  `src/engine/blackWorldRecord.ts` (the encoding, moved whole), imported by the guard and the report tool. The beacon's
  receipt now pins "imports only its schema leaf, which imports nothing". `src/entry` is a layer-0 leaf with its own rule
  (`telemetry-beacon-is-a-leaf`).
- Behaviour: none. The record bytes are unchanged (same constants, same encoder); the renderer's bundle loses the
  validator.
- Pin after: 6 cycles; layer edges 56 (foundation 48, online driver 7, services 1).
- Independent review: no defect (the moved encoding is byte-identical; nothing still imports a moved name from the
  services' record). Taken: the services may import the schema but not the beacon itself (the services rule names
  `src/entry/telemetry.ts`); the inline boot watchdog in `index.html`, which cannot import, is held to the schema version
  by the beacon's receipt (a planted `v: 3` fails it).
- Checks: typecheck clean; test:lane 204 receipts, the one own red is the TEST-AUDIT regeneration for the integrator;
  `media-freshness` and `gpu-reset.browser` inherited, `changed-only/fresh` flaky.

## Round 3: arch-3, the random-source census (2026-11-28)

- Base: arch-2 (00b0f7d01c). integ/279 edits `src/sim/spotting.ts` (migration capture/restore) and `src/main.ts`, but
  not the lines this round changes.
- Ruling: T-rng-1 (one shared `mulberry32`) declined; §1.4 keeps verbatim copies. T-rng-1b instead.
- Found: 134 functions step `0x6D2B79F5`. Their text differs (seed hashing, layout), so byte-equality would mean
  regenerating hash-pinned modules. The census runs each copy's step on 7 seeds and compares its stream to §1.4's
  (Main accepted output equality). 127 draw it exactly; 7 seeded variants are pinned with a reason each. Five other
  sources sat in sim/fx/world/vehicles. Three were `Math.random` defaults: spotting, the bot route planner and
  `resolveMapId`. Every simulation caller already passed a seeded stream, so none ran in the step, but a new caller
  that left the argument out would compile and draw `Math.random` silently.
- Change: `tools/prng-census.mjs` and its receipt. The three defaults are deleted, and the stream is a required,
  checked argument. The compiler then found two page ports in `main.ts` that relied on the map default; they now
  pass the page's `Math.random` explicitly (a solo pick, outside the step). Four receipts that leaned on the
  fallback pass a fixed draw. The two remaining sources are pinned: the paint painter's texel LCG and modern2's
  stowage Park-Miller, both fixed-seed and off the step, and converting either regenerates hash-pinned output.
- Behaviour: none. Every runtime caller passed its stream before, and still does.
- Controls: a drifted constant (61 to 63), `Math.random`, an LCG, a named generator, stale pins, and the spotting
  fallback restored (the census fails) are all caught. Spotting, routes and map picks throw without a stream.

## Round 4: arch-4, one seat-secret rule (2026-11-28)

- Base: arch-3 (08e90a9a1f). No file in integ/279's diff except the one left alone (`src/mp/host/migrationState.ts`).
- Found: nine modules judged whether a seat or host secret was long enough by their own `length < 16` / `>= 16`: the
  Node signer, the browser host's signer, the rooms Worker (its own `seatSecretUsable`), the rooms service entry, the
  match service, the local room service, the browser host's boot, the match session's host-secret pick and the migration
  state. Nothing tied them together. The browser host's Web Crypto signer had no caller but its own receipt; the host
  only verifies tokens, and the room is the one signer.
- Options weighed: an equality receipt over the copies (keeps nine); one constant only (each module still writes its
  own comparison); one predicate beside the claims, `isUsableSeatSecret`, every module asking it (chosen); and deleting
  the dead web signer instead of migrating it.
- Change: `SEAT_SECRET_MIN_CHARS` and `isUsableSeatSecret` in `server/match/seatClaims.ts` (a leaf); eight modules ask
  it. The Worker's copy and the web signer are deleted, and the web verifier's receipt signs its bad-claims token by
  hand. The match service's `controlSecret` (the admin bearer, its own bound) and the migration state (279 rewrites
  it) are pinned shrink-only with reasons.
- Behaviour: none. Same bound and same messages; token bytes come from the one Node signer as before.
- Receipt: `server/match/seatSecretRule.selftest.mjs`. The rule at 15, 16 and non-strings; the signer at the bound; a
  census of every `<secret>.length` compared to a number across services, the Worker and the page (3,093 modules).
  Planted copies (a name and a member) are caught, a non-secret length is not, and restoring `server/rooms/main.ts`'s
  old check fails it.

## Round 5: arch-5, one reconnect schedule (2026-11-28)

- Base: arch-4 (9c5e517054). integ/279 touches only `src/pad/padPhoneHalf.selftest.mjs` near here.
- Ruling: T-mp-3 approved by Main, with numbers first: the pad's first retry moves from 500 ms to 250 ms ±20 %, and
  multiplayer must come out unchanged.
- Found: the multiplayer transports kept the reconnect policy in `src/mp/transport/transport.ts`. The phone pad's
  pairing link and lobby each kept their own doubling (500 ms to 8 s, a `>` window check, no jitter). The pad never
  reaches `src/mp`, so it could not import the policy where it lived.
- Change: `src/reconnectBackoff.ts`, a leaf: the policy, `reconnectDelayMs` and `createReconnectSchedule`
  (`next()` or null after the window, `reset()` on open). The transports import the policy and delay from it, with
  the same values and the same `>=` window, and the barrel re-exports them. Both pad loops use the schedule and gain
  injectable `random` (and the lobby `now`). The module-boundaries rule `reconnect-backoff-is-a-leaf` keeps it
  importing nothing.
- Behaviour: multiplayer none (the policy object is pinned value for value). The pad retries sooner (250 ms ±20 %),
  jittered, and gives up at 60 s by `>=` rather than `>`, under 1 ms apart.
- Receipt: `src/reconnectBackoff.selftest.mjs` pins the policy and checks retries 1 to 8 at draws 0, 0.5 and
  0.999999 inside ±20 % bands with the 8 s cap. It drives the WebSocket transport, the pad link and the pad lobby on a
  fake socket and clock through eight drops each: the same delays and a give-up at 60 s on all three. A census of
  hand-rolled backoffs (a delay grown by its own factor or a power) covers 95 pad and multiplayer modules. Planted
  doublings are caught, a scaled jitter is not, and restoring the old `padLink.ts` fails it.

## Round 6: arch-6, test-audit --check means what it says (2026-11-28)

- Base: arch-5 (b1e5a1950e). integ/279 does not touch `tools/test-audit.mjs`.
- Found (Main): on integ/279, `node tools/test-audit.mjs --check` passed while five registered receipts had no
  row. The tool never read `--check` at all: it printed the summary and exited 0 whatever the page held.
- Change: `--check` builds the page exactly as `--write` would (the stated run times kept) and compares it with the
  file through the exported `pageDrift`. It names each registered receipt with no row, each row for an unregistered
  receipt, each rewritten row and how many other lines (counts, totals, notes) moved, then exits 1.
- Behaviour: tooling only. In a lane that adds receipts, `--check` now fails until the integrator runs `--write`,
  the same signal `selftest-tiers` already gives.
- Receipt: `tools/test-audit.selftest.mjs` plants each drift on the real page (a missing row, an extra row, a
  rewritten decision that always differs, a moved total) and checks the page against itself is clean. On this branch
  `--check` names the four receipts this lane registered, and after a scratch `--write` (reverted) it exits 0.

## Round 7: arch-7, dead seams in the room and host code (2026-11-28)

- Base: arch-6 (f85b6b2c37). No file in integ/279's diff; its `docs/MULTIPLAYER-V2.md` hunks are past line 2513, and
  this round edits lines 359, 895 and 1590.
- Found:
  - The rooms Worker reached its match host through `cloudflare/rooms/src/matchHost.ts`, a module that only
    returned `createP2pMatchHost()`.
  - `src/mp/host/inProcessHost.ts` sat in the runtime graph although only receipts and tools import it.
  - Two different modules were both named `localRoomService.ts` and exported `LocalRoomService` and
    `createLocalRoomService`: the room protocol (`server/rooms`) and the match service's own registry (`server/match`).
  - `server/dedicatedWorldCollisionBrowser.ts` had no caller but one receipt, which `worldCollision.selftest` covers.
- Change: the Worker calls `createP2pMatchHost` itself and the pass-through is deleted, so the Worker's closure goes
  from 56 files to 55. `inProcessHost.test-support.ts` (20 importers updated) leaves the runtime graph. The match
  service's registry is `server/match/serviceRooms.ts` (`ServiceRooms`, `createServiceRooms`, `ServiceRoom*`). The
  browser collision adapter and its receipt section are deleted. Docs follow.
- Behaviour: none.
- Dead-tool census: the only unreferenced tools are 16 media-r5 scene scripts, left for Main as media provenance;
  `mp-soak.mjs` is live.

## Rounds 8-14: the stack rebased onto 279, and the post-279 batches (2026-11-28..30)

- arch-8: lanes leave `docs/TEST-AUDIT.md` to the integrator; the media-r5 scene scripts stay as provenance.
- arch-10: rebase onto 279. The PRNG census runs a stream that keeps its state on itself (279's `next.state`) through
  its one-parameter factory; a drifted one stays unrun. Two pins dropped.
- arch-11: `deriveMigrationKey` asks `isUsableSeatSecret` (T-auth-1's last copy).
- arch-12 + arch-14: a tier run that drops a named receipt fails and names it; an `--only` entry matching no registered
  receipt fails closed (T-tools-check-2).
- arch-13: T-config-1 + T-config-2. `src/deploymentPolicy.ts` is the one host policy (`src/officialHost.ts` deleted) and
  `src/roomsAddress.ts` the one rooms/pad resolver. Behaviour: a misconfigured `VITE_ROOMS_URL` fails the build;
  `?roomsPort=` and `?padService=` are honoured on loopback, RFC1918 and `.local` hosts, never a public one.
- Lesson (r14): a comment edit in `tools/media-r5/paths.mjs`, inside the icons tool's import closure, re-keyed all 313
  icons. Any byte in a step tool's closure counts; run `npm run tank:changed -- --explain` before a path sweep touches
  tools/. The comment there still names `src/officialHost.ts` until the batch that takes the fleet regen slot.

## Round 15: arch-15, the lazy-chunk policy is a leaf (T-lazy-1, 2026-11-30)

- Found: `lazyChunk.ts`, `lazyRuntimeOwner.ts` and `lazyImportRetry.ts` import nothing outside themselves, yet sat in
  `src/app`, so 18 foundation modules and one online-driver module reached up into the composition layer (19 pins).
- Change: the three modules and their four receipts move whole to `src/lazy/` (`git mv`, names kept); every importer,
  the Vite `turretSeatPlane` group, the receipt registrations and the docs follow. No re-export is left in `src/app`.
- Receipt: `module-boundaries` gains `lazy-chunk-policy-is-a-leaf`; the pin goes 56 → 37 layer edges. Planted: a
  `src/lazy` module importing `src/ui/i18n.ts` is caught, an import within `src/lazy` is free, and a foundation module
  importing `src/app` is still caught.
- Behaviour: none. Owed: `check:bundle` unchanged request counts (build under the render lock), and the byte-neutral
  fleet+world `tank:regen:changed --verify` shared with T-graph-2.
- Left: `index.html`'s inline boot script still says `src/app/lazyImportRetry.ts` in a comment. Any byte there moves its
  CSP hash in `vercel.json` (`contentSecurityPolicy.selftest`), so the comment waits for the next real edit to that script.

## Round 16: arch-16, one named-input resolver (T-graph-2, 2026-11-30)

- Found: the receipt cache (`tools/selftest-cache.mjs`) and the changed-only graph (`tools/changed-only/graph.mjs`) each
  held a byte-identical `specifierPath`/`resolveSpecifier` pair, differing only in the root list each passes; the
  lazy-chunk census kept a third resolver and a regex reader of static imports.
- Change: `resolveInputPath(root, from, value, { required, rootDirs })` in `tools/static-import-closure.mjs`, body moved
  verbatim; both twins call it with their own root list (graph.mjs exports its list as `ROOT_DIRS`). The census takes
  its static edges from `moduleImportEdges` and resolves with `resolveImportSpecifier`; its `import(` scan stays textual
  (memo and sheet checks need the positions). The chain receipt's declaration names `static-import-closure.mjs`.
- Receipt: `module-boundaries.selftest`: the resolver pin is empty and the census sees a planted twin; a parity block
  runs the old body, frozen as an oracle, against `resolveInputPath` over every receipt's collected inputs under both
  root lists, required and not (30,884 values). Planted: dropping the `.mjs` candidate from `resolveInputPath` fails it.
- Selection: `run-selftests all --plan --changed=<7 sample paths>` and `tank:changed --explain` before and after are
  identical but for cache bookkeeping (12 receipts that reach the cache or graph gain one input). The census graph
  (479 KB dump) is byte-identical.
- Behaviour: none. Owed: the byte-neutral fleet+world `tank:regen:changed --verify` shared with arch-15.

## Round 17: arch-17, the stale CSP comment named (T-lazy-1b, 2026-11-30)

- `index.html:939` still names `src/app/lazyImportRetry.ts`; its inline script's hash is in `vercel.json`'s
  Content-Security-Policy, so the comment is kept until the next real edit to that script (Main's ruling). BACKLOG names
  the hash.
- r16 receipts for arch-15..17: `tank:regen:changed --verify` byte-neutral (0 generated paths moved); tanks, world, ui,
  browser and fx PASS; fleet's 10 reds and media's fleet-coverage red reproduce at ee01034e2f (inherited); build,
  `check:bundle` and `check:frontend` PASS with request counts unchanged (game 166, cn 167, Gallery 87).

## Round 18: arch-18, path-blind regen keys (T-graph-3, 2026-11-30)

- Found: a changed-only key hashed every file by path and bytes, so arch-15's move of three lazy-chunk modules (import
  lines and comments in the fleet core) re-keyed every step on all 313 ids and 33 maps: hours of regen for 0 output bytes.
  A bundle hash of each step's closure (the roster-growth and integ proofs) cost 56 s and 5.4 GB per planning call and
  still keyed paths (esbuild's `__esm` labels and file-named identifiers).
- Change: `tools/changed-only/code-tokens.mjs` reads a module as the TypeScript parser's tokens with comments and
  whitespace dropped, bundler annotations (`@__PURE__`, `#__PURE__`, `#__NO_SIDE_EFFECTS__`, `@vite-ignore`, any
  `@__X__`/`#__X__`) and line breaks kept, and each import specifier a slot; a page's inline scripts are read the same
  way. `graph.mjs rowsOf({ pathBlind })` keys a file reached only through import slots by that code, each slot filled with
  its target's code (or the path of a target outside the set), with no path; a file any key member names by path (taken
  over every key of the tree in a first pass), a directory, and a module that reads its own location keep their path
  rows. `KEYS_279` keeps the old formula for `rekey.mjs --from=279` (the new keys key a part of what 279's keyed). The
  graph's overlay adds and deletes files, so a receipt replays a move.
- Receipt: `tools/changed-only/path-blind-keys.selftest.mjs` (must-keep): arch-15's move replayed backwards and a rename key
  0 ids and 0 maps (279's keys: 313 and 33); a core constant, a re-pointed core import and a removed `@__PURE__` key every
  id; moving `tools/media-r5/paths.mjs` (it reads its own location) keys its steps; a comment keys nothing; on a fixture,
  swapping two files a tool reads by name or two imported modules' contents moves the key; the token stream equals the
  parser's leaves on all 1,628 key modules; the 279 re-key leaves nothing due. Planted: path-blind off fails it at the move.
  `chain.selftest` and `regen-keys.selftest` controls that "moved" a file with a comment now move it with code.
- Window (rule 3): all 549 first-parent main commits 72addd0635..69a9fdcb55 (round 270 to 280), both formulas on each
  tree with the same rows: old keys moved on 177 commits, path-blind on 176, never where the old did not; 2 commits
  diverged (a9e345313d improve-tooling-272-r2, 35b210acfc thrust-flips-277: seats on 313 ids and the 3 world steps on 33
  maps) and neither changed a seats or world output file. 0 misses.
- Cost: a warm planning call (`tank:changed`) 2.4-3.3 s and 662-674 MB (before: 4.1 s and 651 MB); in process the keys
  take 517 ms against 277 ms for 279's formula (two passes). The first call after the change rebuilds the graph store:
  28.8 s wall, 19.5 s CPU, 1.0 GB.
- Stays path-keyed (reads its own location), so moving one re-keys its steps: 16 tools, listed by the receipt.
- Behaviour: none; no generated byte. Integration: `node tools/changed-only/rekey.mjs --from=279` on the merged tree
  re-keys release/fingerprints.tsv without a regen (this tree: every step carried, the gate already due on the roster).

## Round 19: arch-19, T-graph-4 written down (2026-11-30)

- Found: `rekey.mjs --from=279` already leaves an entry due unless its recorded in-key, out-key and roster equal the 279
  keys on the current tree (`fingerprint.mjs rekeyManifest`; the stale plant in `regen-keys.selftest`). A table recorded
  before a path-only move is therefore wholly stale and costs a whole-fleet regen.
- Change: BACKLOG row T-graph-4, `rekey.mjs --recorded=<rev>`, with its design and four controls; Main deferred it until a
  path-only move lands without a fleet-core change (integ/280 owes a whole-fleet regen anyway). Docs only.

## Round 20: arch-20, the full soak runs again; dead `new URL()` targets checked as a class (T-tools-3, 2026-11-30)

- Found: `npm run test:net:v2:soak` spawned `server/match/main.ts` by default, deleted with the parked match container in
  the multiplayer cutover (509170998d, 2026-09-29), so the full soak failed to start for two months ("match service
  exited early (1)", MODULE_NOT_FOUND); the short receipt ran in-process and stayed green. A `new URL()` target feeding a
  child process, a fetch or a file read is invisible to the type checker and the bundler.
- Change: `tools/mp-soak.mjs` hosts the match service in its own process only. The child mode, `--server` (now refused with
  a pointer), the wall-clock acknowledgement gate (kept as the diagnostic beside the tick gate) and every
  `loop ?`/`actor ?` branch left. `docs/MULTIPLAYER-V2.md`'s module layout drops `main.ts` and the Dockerfile.
- Receipt: `tools/url-targets.selftest.mjs` over `tools/url-targets.mjs`: every `new URL('<literal>', import.meta.url)`
  the parser finds in code (not comments or strings) resolves, query and hash stripped, to a tracked file or directory;
  receipts and their support are left out (their fixtures name missing files on purpose). 137 sites in 4,038 files; 1
  missing and pinned (aimflow-probe's gitignored output directory, which it makes); the pin only shrinks (ceiling 1).
  Controls: mp-soak's old URL planted back fails naming `server/match/main.ts`; HEAD's mp-soak read through the census
  reports it.
- The first full run in-process (28 clients, 14v14, 300 s, winter, load1 25-33) overflowed the stack: `Math.max(...)` over
  about 500,000 acknowledgement samples, a path no full run had reached (they ran the child). `maxOf` loops instead (the
  pose excess and tick cost maxima too). Then the full run reaches its verdict: FAIL on pose continuity alone (sampler
  excess max 2.674 m, 473 backwards steps over 3,851,330 samples, 1,180 more set aside as the machine's); welcomed, cadence,
  ack lag (p95 3 ticks, bound 6), input ring, events, backpressure, tick p95 3.68 ms, memory (+2.4 %), half leave, creator
  killed and tick rate (p05 60.0 Hz) pass; the tick-cost child passes (worst CPU p95 2.74 ms). A finding for Main, not
  chased here.
- Question for later (BACKLOG T-tools-5): the soak's service shares the authority core with the browser host that ships
  but not its runtime or transport; the shipped stack's soak is `test:net:v2:p2p:soak`.

## Round 21: arch-21, the regen chain checks its git-ignored inputs before it runs (T-tools-6, 2026-11-30)

- Found (Main): integ's whole-fleet regen ran 16 minutes, then died in fills-part2 on ENOENT
  the `merkava4_barak_x_source` model; the arch lane, leo2a7 and roster-growth hit the same
  miss that week. The graph keys a public/models file by its path alone, so a key reads the same without the file, and
  nothing opened it before the step did. The Barak sha also had two owners (`barak-source-openings.mjs` and
  `oracle-pins.mjs`).
- Census before building: of 306 tank-step input files, 14 are git-ignored (the Barak source in fills, 13 oracles in the
  opt-in gate, which already runs without an absent one); the 615 world-step files and the 21 `reads`-glob files hold
  none. A missing named file with an extension stays a graph node, so the preflight sees it under any folder.
- Change: `tools/changed-only/preflight.mjs`: the graph's own input files of the planned steps, filtered by one `git
  check-ignore --stdin` batch (node_modules left to the toolchain check; a root that is no work tree has nothing ignored).
  Absent or not its pin: a problem, naming the path, both hashes and the store's copy. A step with a `stamp` (the gate)
  has its misses reported, not failed. Unpinned: exists, listed. The Barak source is needed only when its id runs (a
  lane's `--ids=t72` fills run needs no GLB, as today). The chain checks the whole plan before anything runs (exit 2, a
  refusal) and each step again before it starts (a step due later). One sha, one owner: `oracle-pins.mjs`'s Barak row
  reads `BARAK_SOURCE_CONFIGURATION.source.sha256`; the other direction would have put `oracle-pins.mjs` in the fills key
  (seven edits this month, each a whole-fleet fills run), this one moves no fills key.
- Receipts: `tools/changed-only/preflight.selftest.mjs` on a real git work tree (absent and altered bytes fail naming
  path, hashes and store; a non-model ignored input; a tolerant step's miss reported, and a strict step sharing the file
  makes it a problem; unpinned listed; id scope; no work tree; one Barak sha). `chain.selftest` §14: on a git-initialised
  fixture an absent ignored input refuses a plain chain and `--check` before any step (exit 2, no runs, the log naming it);
  present, the chain runs with the file listed unpinned and seats' absent file reported as tolerated. Controls: without
  the up-front call §14 fails ("the absent input refuses it"); with tolerated misses dropped the unit receipt fails at (6).
- Independent review: no input slips past and no lane run is falsely refused (it ran the real resolve: whole fleet one
  input, `--ids=t72b3` none, the gate's 9 misses tolerated). Taken from it: a `--dry-run` now reports what a run would
  refuse and goes on (it opens no input; the install check spares it too); git runs as an awaited child through the
  chain's groups (the chain starts no synchronous child); the `--ids` roster check and the up-front plan share one rows
  read; `rowsReadStop.selftest` counts the up-front read (four reads, the 20 s stand-in still on the final resolve); and
  §14 gained the step-time case (a file deleted after a clean run, then a controls edit: controls runs, fills is refused
  before it starts, exit 1) and the dry run's. Control: without the step-time call §14 fails ("a step due mid-chain is
  refused before it starts"). Left as known gaps: the core key's files, `reads` globs (an absent file a glob would find
  is invisible to any key), aggregates, the rig bootstrap and the dependents are not preflighted (none is git-ignored
  today).
- Keys: a plain dry run after the change resolves 0 changed on every step (the gate, opt-in, reads "full 313 (roster)" at
  HEAD already). Cost on a whole-fleet `--all`: 1 file hashed, 4.2 MB, 2 ms; with the gate named, 5 files, 29.5 MB, 15 ms.

## Round 22: arch-22, renders backfill past a blocked timing head (T-tools-7, 2026-11-30)

- Found (Main): a timing ticket at the head waited out integ's whole-fleet regen (a `with-capture-lock` render at a
  240-minute cap), and FIFO between the classes held every render behind it too, with a render slot free: four lane
  renders idle for up to four hours. Two holes in the first rule, found before building: a bound resting on holders
  running to their caps is no bound (holders end early), and a cap is enforced only at `checkpoint()`, which a
  `with-capture-lock` command never calls (past the cap it is logged, not stopped).
- Rule (approved by Main): the head's reservation T_H is the latest `startedAt + cap` among the holders (an exclusive head
  waits for all of them). A render behind a blocked timing or legacy head takes a free slot when its ticket is `bounded`,
  every ready ticket between them is a render and fewer eligible renders queued before it than free slots, and
  `now + cap + 4 min <= T_H`. Bound: the head starts no later than the holders' release plus one backfilled cap and the
  4-minute stop grace. A holder with no known start or cap (an older copy's) allows no backfill; older copies never
  write `bounded` and keep FIFO.
- Change: `tools/capture-backfill.mjs` `backfillDecision` (the pure policy, its own module: capture-lock.mjs is past the
  1,500-line ratchet) and its admission in `tools/capture-lock.mjs`'s acquire loop, the grant's hold-log
  line (`backfill`: who passed whom, cap, end, reservation, holders' ends) and `heldBackfilled`; `withCaptureHold`'s
  `backfill` option queues bounded and stops a backfilled work at its cap, waiters or not (its existing budget stop; the
  lock goes within 3 minutes), logging `backfill-stop`; `with-capture-lock --backfill` re-runs a cut command once from
  the start at its own ticket's stamp, without backfill; `runInCaptureHold`'s `bounded` hands the work what is left of the
  hold's cap, and the regen chain's GPU chunks and checks take it as their child's limit (it ran from the child's start).
- Receipt: `tools/capture-backfill.selftest.mjs`. The real decision on 400 seeded traces: holders that end early delay
  the head on 66 (worst 18.3 min, every one within one backfilled cap plus the grace); the 100 that run to their caps
  delay it not at all; without backfill the head starts at the release. Unbounded renders, a cap ending past the
  reservation, a second timing ticket, an unknown holder and a render head never pass. Real locks: a 10-minute render
  hold, a timing head, an unbounded render (as an older copy's) that never passes, and a `--backfill` command that
  passes, overruns, is stopped at its 3 s cap and re-runs behind the head; an older copy's lock allows none; the bound
  re-read from the hold log alone. Controls: a decision without the reservation test fails it (and on a chain trace the
  head starves, 8 renders deep); without the hard stop the command is never cut.
- Independent review: the rule held (no bound failure at the lock, no starvation, older copies unaffected; each later
  backfill must end before the earlier one's reservation, so none chains past the first). Fixed from it: a nested chain
  (the regen under `with-capture-lock`, integ's case) has no cap of its own, and `secondsLeft` gave every GPU child 1 s;
  it now keeps the fixed 20 minutes. A cut command's own children outlived it (a shell's renderer drawing beside the
  timing head): a backfill run now leads its own process group and the stop signals the group. The grace gained a minute
  of slack (4 min: late timers, the lock's synchronous stalls). A release ticket at the head is never passed. A backfill
  only joins a render group that holds (once the holders left, the head goes next). The receipt's log check now rebuilds
  the reservation from the holder's own hold line and measures the head against the actual releases, and the capless
  holder has a positive control (with its cap, a 3 s render passes). Controls, each failing its assertion: the 1 s nested
  limit, no process group, an unknown cap guessed as an hour, no reservation test, no hard stop. Known, unchanged: a
  stopped (SIGSTOP) holder is never cut, as before backfill.

## Round 23: arch-23, the roof-pocket ledger is a regen step (T-gen-1, 2026-11-30)

- Found (Main, from the object292 lane): `docs/geometry-gate/roof-pockets.json` binds each tank's hull, turret and gun
  digests from the fleet geometry ledger, but no regen step refreshed it, so a gun edit left `roof-pocket-census.selftest`
  red until a lane or integ re-bound it by hand (integ ran `--update --all` on 11-27 and 71 ids on 11-28). Decided by what
  the census reads: the turret soup is every mesh under `rig_turret`, the gun at rest among them, so the gun digest stays
  in the key and the fix is a step, not a looser binding.
- Change: `TABLES.roofPockets` and a `roofPockets` step after the ledger and gun lines, on the gun lines' precedent:
  `rowReads: ['geometryLedger']`, the census's dynamic reads declared and pinned (the fleet ledger `covered`, keyed per id;
  the ledger's `generator` string `namesOnly`). Shrink-only stays: `--update` refuses a class that grew, and its line now
  names the lane's re-baseline (`--allow-growth=<id>`, by hand, never through the chain) and the re-run. A failed step's
  last output lines now follow the chain's failure line, so the refusal and its way out are on the chain's own output.
  Measured on this tree: the whole fleet in 114 s at load 13-15 (`--jobs=4`, about 1.5 s of CPU an id, about 2 GB a job):
  gb 8, perIdS 2, timeoutS 1800. The committed ledger came out byte-identical.
- Receipts: `tools/changed-only/roof-pockets-step.selftest.mjs` on the real rows: a ledger-row move on m1a1 marks
  roofPockets on it and the three ids built on it alone (as it marks the gun lines); another census's row marks none; the
  same step without rowReads misses the edit (control; planted on the real step, the receipt fails). On the tree: t80's
  binding made stale turns the census receipt red, `--ids=t80 --steps=roofPockets` re-binds it in 4 s and the ledger is
  byte-identical; challenger3 with a class planted smaller fails the step (exit 1) with the REFUSED line and its
  `--allow-growth` command on the chain's output, the row not written.
- Bootstrap (Main's (a)): the step's rows are recorded by its first whole-fleet run, integ's next regen; until then
  `fresh.selftest` reads roofPockets "never recorded" on every id, which that run clears.
- Also: zsh's `$?` after `$(...)` in an echo is the substitution's status. Three of this round's and the last round's
  ad hoc receipt loops printed rc 0 that way; every receipt they ran is re-checked from the uncached pre and core logs
  (all PASS) or re-run with `rc=$?` first.
- Independent review: the key is complete (each id's ledger row whole, the build and roof-pocket.mjs in the closure, a hand
  edit to the settings frame or a `real` ruling read as an output edited outside the chain), the declaration holds and the
  budget fits (about 470 s of CPU a whole fleet against 2,420). Taken from it: the receipt pins the run to `--update` and
  the check form to `--check` on the table's own file (a run that only measured would record new keys over a stale
  ledger); a whole-fleet `--update --all` drops the rows of retired ids (the roster change's whole-fleet run; before, the
  census receipt's "no row for a retired id" waited on a hand edit: shown with a planted retired row, dropped, the ledger
  byte-identical after); the failure tail reads the last 64 KB; the REFUSED line says the re-run re-measures the id. Known,
  inherited from the gun lines: their census keeps retired ids' rows too.

## Round 24: arch-24, one writer for the census ledgers, retired rows pruned in it (T-gen-2, 2026-11-30)

- Found (arch-23's review; Main asked for the class fix, not the one-liner): gun-junction-census never dropped a retired
  id's row, roof-pocket-census did only on `--all`, and both census receipts fail "no row for a retired id" after a roster
  removal. The cause is the class: gun-junction, roof-pocket and gun-barrel-align each wrote their ledger with their own
  copy of one formatter (sorted rows under the ledger's fields), so a rule had to be copied three times.
- Change: `tools/census-ledger.mjs` `writeCensusLedger(path, book, { roster })`, the one writer: the same bytes as the
  formatter, and a row whose id is not in the roster dropped on every write (scoped or whole-fleet: a retired id is retired
  either way), each said once. The three censuses cut over; roof-pocket-census's own prune is deleted. One guard found
  while building it: `specs.ts` imported alone lists 5 ids (the fleet registers the rest as it loads), so a tool that read
  ALL_TANK_IDS before importing the fleet would wipe its ledger; a write that would drop more than min(10, a tenth) of the
  rows is refused naming that cause (`allowDrop` with the count passes a real roster cut that large).
- Receipt: `tools/census-ledger.selftest.mjs`: both committed ledgers written back byte for byte; a planted retired row
  dropped and the rest byte-identical; control: the same id in the roster keeps its row; an unregistered roster refused;
  the three censuses import the writer and pass the roster, and no tool keeps a copy of the formatter (git grep). On the
  tree: retired rows planted in gun-junction.json and roof-pockets.json, `--ids=t80 --steps=gunLines,roofPockets` drops
  both (two `retired ... dropped` lines) and both ledgers are byte-identical; with the prune bypassed both rows survive
  (control); the whole-fleet `--all --steps=gunLines,roofPockets` drops both and leaves both byte-identical (gunLines 231 s,
  roofPockets 395 s at load 36-43).
- Cost for integ: the two censuses' code moved, so their keys did: integ's next regen runs gunLines and roofPockets on
  the whole fleet (roofPockets was due whole-fleet anyway: arch-23's bootstrap).
- Independent review: no blocking defect (each census reads a full roster when it writes, the merge path included; the
  bytes match the old formatter in every case). Taken from it: roof-pocket-census had the full roster only through an
  indirect import (roof-pocket.mjs's test-support helper loads the factory), so it loads the fleet itself before reading
  it; the guard's way out is a flag on every census (`--allow-drop=<count>`), not only a function option. Known, left:
  the receipt's formatter grep matches the literal (a reworded copy passes it), and a row for an id outside the roster
  is now dropped where the old gun-junction writer kept it (no ledger holds one).

## Round 25: arch-25, no receipt reads a partial tank roster (T-roster-1, 2026-11-30)

- Found: `src/vehicles/specs.ts` evaluated alone lists 5 ids; the spec packs push the rest and fleetRegistration.ts seals
  the roster (`finalizeFirstPartyRoster`). A static census of the 312 files naming a roster export, then three read-only
  audits of the 69 whose static closure lacks the fleet (computed imports and callers followed), found 4 that read the
  partial roster on every run: `src/game/teamArrangement.selftest.mjs` (every fleet nation an option, over 4 nations),
  `tools/photo-reference-policy.selftest.mjs` (its concept control `undefined`), `tools/spawn-points-probe.mjs` (the widest
  of 5 hulls) and `tools/deploy-objectives-bake.mjs` (its bot pool). No player path: the browser registers at boot.
- Ruling (Main): B. The four register the fleet first (the receipts gained non-vacuity asserts and pass on the whole
  fleet: no hidden defect). `tools/roster-read-guard.mjs`, preloaded by run-selftests into every receipt child and what it
  starts, rewrites only this checkout's specs.ts as it loads (nothing that ships changes): the roster exports become views
  (one per array, so aliases stay the same object) that, until `finalizeFirstPartyRoster` seals the roster, let only
  registration code through (a module under src/vehicles that is no receipt: packs register whenever they are imported,
  often outside fleetRegistration's order) and throw for any other reader, naming it. Opt-out: a line
  `roster-guard: partial roster on purpose` in the file (decorationsEquipment's baseline sweep). A, the same guard in shipped
  specs.ts, is deferred to a release that moves the fleet core anyway (it re-keys every step).
- The first design marked the registration with an import at the top of fleetRegistration.ts: 148 receipts tripped (packs
  imported directly register before that mark); sealing at finalize with the caller check trips none wrongly. A second
  miss, caught by `rosterPolicy.selftest`: a view per export broke `TANK_CATALOGS.bots === PRODUCTION_TANK_IDS`; one view per
  array keeps it.
- Spawn probe, fixed (41,926 points, 33 maps x 14 modes x 3 seeds): widest hull 5.83 m (4.97 before); blocked, overlap and
  crushable 0 before and after; facesAway in infected mode 267 (280 before), an existing finding.
- Receipt `tools/roster-read-guard.selftest.mjs`: a planted read of specs.ts alone fails naming the cause and the reader;
  registered first every export reads the whole roster and the catalogs alias; a lone pack registers and only a reader
  after it fails; the opt-out reads 5; control: without the preload the planted read passes on 5; the rewrite refuses a
  moved declaration or finalize. Uncached pre and core with the guard: no receipt trips but the opt-out one.

## Round 26: arch-26, generated files are chain-owned or checked (T-gen-3, 2026-12-01)

- Census (three read-only agents over public/, docs/, src/ and server/): about 20 generated families already held by a
  fresh-run receipt, the chain's tables and dependents; ungated and cheap: the Deploy objectives (stale three weeks), the
  street-row plans, the brand SVG masters, the verdant draft (hand-edited since, so not generated any more), the civic
  census (read by nothing); partial: the sitemap (its --check only in a manual step), the fleet wall, the garage atlas and
  the hero cards (strict checks never run); heavy (GPU, browser, whole fleet): the fleet freeze snapshot (94 ids short),
  the building and horizon tables, the riding-parts manifest and the media renders; orphans: brand/og (kept, Kevin) and
  the capture-recipes stub (a live input of the docs page; its generator is broken).
- Rule (Main): an artifact whose inputs come from tank or world outputs is chain-owned; the default-tier receipt holds only
  what no tank lane routinely moves (a strict atlas row there would turn every tank lane that re-renders an exhibit
  readout red over a file not its own: the r9 lesson the atlas tool's own header records).
- Change: the world step `deployObjectives` (a `json` world table, per map; the bake's `--check`; its reads and fleet use
  declared; `public/minimaps/objectives.json` a world output): a matchPlacement.ts edit marks all 33 maps, an unrelated
  edit none, and the 10-26 file reads stale on exactly its 11 maps. The dependent `garageAtlas` after icons: the strict
  check as a CPU child, the write inside a bounded render hold (`tools/changed-only/dependents.mjs`; runInCaptureHold takes
  a lock class). `tools/generated-freshness.selftest.mjs` runs each row's own check (sitemap, fleet wall, brand SVG masters,
  both street-row plans; new `--check` modes for plan-street-rows and brand-marks), lists the chain-owned files with their
  owners (asserted present) and the not-regenerable ones with why. The hinterland draft's template carries no date;
  verdant.ts says it was seeded on 10-14 and then edited by hand. Commits of their own: the civic census retired
  (8f0b1f3149), the garage atlas regenerated (d2f1415fb7: its exhibit readouts moved in 279's regen; same 94 rects).
- Receipts and controls: `deploy-objectives-step.selftest` (above); `dependents.selftest` (a render dependent writes in a
  bounded render hold, the others as niced CPU children; control); on the tree an exhibit readout swapped in turns the
  strict check red and the chain's write runs in a render hold (hold log: hold and release, lockClass render, 1.6 s) and
  green again, while a non-exhibit readout swapped leaves the check green and the atlas byte-identical (checked, not
  keyed: a dependent runs after icons and rewrites only when its check fails); `generated-freshness.selftest`: the sitemap
  edited by hand fails naming it, the clean tree passes. The heavy files are T-gen-4.


## Round 27: arch-27, a room's hit events are held to their closed sets at the client (T-ui-1 part a, 2026-12-01)

- Census of hand-built HTML (three read-only audits, every site traced to where its values come from): 399 sites in 83
  files (src/ui a–l 191, m–z 130, outside src/ui 78); about 30 escaper copies (10 in src/ui, 16 in src/docs, 3 in
  presentation, 1 in pad), three of them partial (replayBar `& < >`, tutorialRunner without `'`, icon escapeAttr `& " <`).
  The site the card named, replayBar's aria-label, takes only t() catalog strings: hygiene. One security bug elsewhere:
  a hit's `zone` reached the shot log's innerHTML raw (src/ui/shotInfo.ts). A room's authority runs in the host player's
  browser and writes `shell_hit.zone`; battlePresentation copied the payload unchecked onto `shell:hit`; zoneLabel passes
  an unmatched word through as `{part}` and t() never escapes values. A modified host could write markup into every other
  player's shot log. The other zone renders were already safe (the end screen escapes its best-shot line; the killcam's
  X-ray label and shot card set textContent).
- Ruling (Main): split. Part a (280) fixes the class at the wire, in two layers. Part b (281) is the one-escaper
  migration, 12 OURS-WEAK sites and a lint row; it waits on roster-growth's hud.ts merge.
- Fix: `src/mp/presentation/hitEventAdoption.ts` is the client's first trusted copy of `shell_hit` and `tank_destroyed`.
  Every closed member is held to its set there, before any consumer sees it.
  - Per the struck tank's finalized armour: zone (a plate, a module, `gun_barrel`, a seam), plate kind, ERA plate, ERA
    activations, crew hit. The zone set walks every plate and module volume reachable from the armour, whichever list
    holds it, and recomputes after a finalize.
  - Fixed sets: outcome (damage.ts), impact frame (armor.ts), shell type, material and screen material, munition,
    modules hit and their states, support source, kill cause.
  - One rule for a value outside its set: a member the sim always writes reads as null, one it writes only sometimes is
    removed, an outcome reads as nonpen, a list keeps its members in the set. `targetName` and `targetSpecId` are replaced
    by this client's own record of the struck tank.
  - The shot-log row (now `shotLogRowMarkup`) also escapes its zone.
  - Validation only: the wire layout, WIRE_VERSION and PROTOCOL_VERSION are unchanged.
- Census of string fields in the hit and kill payloads:
  - shell_hit, closed and now held: kind, zone, plateKind, eraPlate, eraActivations[].plate, impactFrame, shellType,
    material, screenMaterial, munition, attackerSource (held since ac130-fx-228), modulesHit[].module and .newState,
    crewHit[], targetName, targetSpecId.
  - tank_destroyed, closed and now held: cause, source (source held since ac130-fx-228).
  - Not held: the ids (shooterId, attackerId, targetId, id, killerId) are the room's own players, looked up and never
    rendered raw. shellName is the shooter's weapon's name, including aerial-support rounds the client does not
    enumerate; every sink escapes it (shotInfo, the end screen). It is noted for part b.
- Receipt `src/mp/presentation/hitEventAdoption.selftest.mjs`, pass rules written first:
  - The planted zone `"<>&'` with an onerror img is adopted as null, and the shot-log row holds no element. Each layer
    alone is inert: the adopted hit through the row, and the raw hit through the escaped row.
  - Control: the old row, with zoneLabel straight into the markup, builds the img.
  - No real zone is dropped. Rays from all round through traceTank (drone screens included) on a sample that holds every
    armour source: 10 tanks, 2,934 trace hits, 364 zones struck, 24 of them outside the plate lists, none dropped. With
    `--fleet`, run once by hand: 313 tanks, 92,470 trace hits, 11,340 zones, 395 outside the plate lists, none dropped.
    Those 395 are the control: a set built from the plate lists and module ids alone would drop them.
  - The fixed sets equal their sources, and a planted outcome the set lacks is seen.
  - battlePresentation.selftest: a host-written zone, target name and kill cause never reach the bus, and the struck
    tank's own plate stands. Control: on the pre-fix battlePresentation.ts it fails ("a host-written zone and target name
    never reach the bus").
  - `shotLogRowMarkup` lives in `src/ui/hitEventFormat.ts`, beside zoneLabel, and shotInfo calls it. Moving the row
    there, and passing the struck actor straight to the adoption, keeps both files within their size-ratchet records
    (battlePresentation 1,908 of 1,912, shotInfo 2,260 of 2,267), so no record was bumped.
- Bundle (A/B production build against 96227a7d16, under the render lock, measured before the row moved to
  hitEventFormat): battlePresentation's chunk, which loads lazily with a battle, grew 2,566 bytes raw (961 gzip); the hud
  chunk grew 15 bytes (9 gzip). The entry `main-*.js` stayed 938.25 kB with only its hash changed. index.html and
  matchHostWorker are unchanged.
- Checks: the default receipt tier was run uncached on the final sources. The new receipt, battlePresentation.selftest,
  size-ratchet and unused-exports pass. Four reds are pre-existing on the base sources or owed to integ:
  - selftest-tiers: TEST-AUDIT.md is stale by the new receipt's row; integ writes it.
  - media-freshness and og-images ("brand: no card named brand").
  - changed-only/fresh: the fingerprints are stale for every id.
  A cached confirm run reached 1,975 of 1,983 with no new red; its last browser receipts timed out waiting for the
  capture lock while integ held it. They had passed in the uncached browser run. mp-client-soak's 1.233 m misprediction
  is pre-existing and is on the pose-continuity card.

## Round 28: arch-28, the battle's lifetime is a leaf below every layer (280.1, 2026-12-01)

- Red: the 280 gate's module-boundaries found `foundation-layers-import-no-shell: src/engine/lighting.ts ->
  src/game/battleScope.ts`. roster-growth (011943a988) ends lighting's near-hull and static-cache casters with the battle
  through `deferOncePerBattle`. The same reach was already pinned for `engine/blackWorldGuardInstall.ts`.
- The class: the battle's scope is read by every layer, the renderer included, but it was filed under the local driver
  (src/game), which the foundation layers may not import. Every foundation module that needs its slots to end with the
  battle hit the same rule.
- Ruling (Main): fix the class, not the import, with no layer-rule exception.
- Fix: `src/game/battleScope.ts` moves to the root leaf `src/battleScope.ts`, its code unchanged (it imported nothing).
  Its 12 runtime importers, 9 receipts and a fixture follow, with the comments that named it. The new rule
  `battle-scope-is-a-leaf` keeps it importing nothing, so every layer may import it. The pinned `blackWorldGuardInstall`
  edge goes with it: 37 pinned layer edges become 36, and nothing new is pinned. MAP.md lists it with the layer-0
  leaves.
  - The other option, lighting receiving the deferral as a parameter, would have fixed lighting alone and left the
    guard's pin.
- Receipt: module-boundaries.selftest seeds the leaf rule (the scope importing `game/appLifecycle.ts` is caught) and a
  foundation module importing the leaf (allowed). module-boundaries over the tree has 0 violations; on the base, the
  gate's red.
- Bundle (A/B production builds of the tip and a16d76d9e2 under the render lock): every one of the 1,853 JS files is the
  same set at the same raw size, 0 bytes in all. The battleScope chunk is byte-identical (the same name and hash,
  1,723 B raw); the entry `main-*.js` is 939,752 B in both, with only its hash moved; index.html is unchanged.
- Checks: module-boundaries 0 violations; typecheck PASS; the scope's 11 Node receipts PASS; battle-retention PASS
  (world-verdant collected at world-winter's settle, 0 of 1,177 arrays alive); second-solo PASS (revealed in 47.6 s,
  the Leave resolved); test:recommend's sims and its fleet, world and ui `--only` checks PASS. The default tier
  uncached: all 15 browser receipts PASS; of 1,980 Node receipts, 3 reds, none reading the change and all under
  public/media or tools/marketing-shots (og-images and media-freshness as on the base; media-library's thumbnail lock,
  which integ's 280.1 media-library commit owns).

## Round 29: arch-29, one HTML escaper and decoder (T-ui-1 part b, 281, 2026-12-01)

- Census, from the tool that now guards it (`tools/html-escape-copies.mjs`): 79 encoder and decoder lines in 50 files.
  About a third were partial:
  - three characters (replayBar, the docs fleet grid, the og images);
  - four, with no apostrophe (11 docs chapters, the manual search, publicShell, tutorialRunner, home-premiere);
  - attributes only (icon, garageConsumables, endScreen's medal labels, responsivePicture, tankShareMeta, localizedHtml);
  - numeric entities (the pad, keyPrompt, the drawing labels).
  Twelve decoders read some of them back (the chapters' plain(), the search index, localizedHtml, home-premiere's links).
- Ruling (Main): one leaf, no re-export (dom.ts and the component kit stop exporting an escaper, every caller imports
  the leaf), the tools whose output ships in scope, and two commits so a bisect can separate them.
- Commit 1, the one escaper: `src/htmlEscape.ts` holds escapeHtml (`& < > " '`, nothing else; null reads '') and
  unescapeHtml (those five back, and `&apos;`, in one pass). It is a root leaf with the rule `html-escape-is-a-leaf`.
  The lint `tools/html-escape-copies.mjs` fails on any other encoder, decoder or re-export across the runtime and every
  tool. Seven tools whose entity work never ships (local review pages and read-only readers) are listed with reasons,
  as follow-up T-ui-1c. Commit 1 pinned that day's copies shrink-only.
- Commit 2, the migration: every copy deleted and its call sites moved to the leaf (61 files), the pin emptied and
  deleted, and the superseded `src/ui/htmlEscape.selftest.mjs` (security-audit-240) folded into the leaf's receipt. The
  partial copies are fixed by being gone. featureVideos' `data-i18n-vars` is double-quoted and escaped rather than
  single-quoted with only `'` replaced.
- The weapon's name (shellName, which a host's browser writes) already reached markup only escaped or as textContent: the
  shot info row and the end screen's final blow through escapeHtml, the killcam card as text. The site audit now holds it.
- Receipts, pass rules written first (in each file):
  - `src/htmlEscape.selftest.mjs`: every one of the 65,536 UTF-16 units, the hostile corpus, 4,000 seeded round trips.
    Control: the census's four partial copies each fail.
  - `tools/html-escape-copies.selftest.mjs`: the tree clean. Planted encoder, decoder, numeric encoder and re-export are
    caught; a stale harness entry is caught.
  - `src/htmlEscapeSites.selftest.mjs`: 7 sites x 4 hostile values. Each render equals the plain-token render with the
    token replaced by the escaped value. The weapon's name is escaped at every template sink. Control: sites built on
    the partial copies fail.
- No player-visible change: the docs prerender and the landing regenerate, and 18 generated files change only entity
  spelling (an apostrophe as `&#39;`) and attribute quoting. A one-off equivalence proof parses each file's text runs and
  attribute values, decoded, against the base: all 18 read the same. Its first run caught a real change, so it bites:
  the rename had turned the controls chapter's `{ esc: … }` placeholder key into `escapeHtml:`, leaving `{esc}` unfilled
  in 7 locales and their search indexes. That was fixed before the commit. The sitemap's own check passes unchanged.
- Five receipts read a moved copy and were repointed to the leaf in commit 2:
  - garageFleetTake: the panel's dots, plus a pin that garage.ts imports the leaf;
  - components: the attribute assertion;
  - topics: the fleet tile name, decoded by unescapeHtml;
  - referenceTakes: the `data-vehicle` source pattern;
  - mediaPlayer section 11: responsivePicture and mediaPlayer may import only the leaf.
- Results, uncached, split into Node and browser runs. Core, pre and the suites run with no outer hold (the runner
  leases the GPU per browser receipt):
  - Default tier: every Node receipt passes, and all 15 browser receipts pass. Two yielded to integ-280 mid-run and
    passed on the rerun.
  - The sims and world suites pass, and so do the browser (replay-ui-flow rerun) and ui suites.
  - module-boundaries, size-ratchet and generated-freshness pass, and the equivalence proof reads 18 of 18 the same.
- Reds this branch does not touch. Each reproduces with the same message on the base 3fda7bc666, or comes from inputs
  this branch leaves alone:
  - selftest-tiers: TEST-AUDIT.md owes `node tools/test-audit.mjs --write` (integ's);
  - og-images: "brand: no card named brand";
  - media-freshness: media references are off the current rounds;
  - media-library: thumbnails await a library rebuild;
  - the media suite's fleet-coverage: a backlog of 92 items;
  - fleetPassHigh: circularCapOverlap;
  - fleetPassDefault: tankAssets, workingPintleCradle leclerc_s2 (0.00 mm at 37.7°) and combatAnatomy merkava2b optics.
- Bundle bytes after commit 2, tip against base, built back to back under one render hold:
  - JS overall: +464 B raw, +50 B gzip.
  - Entry (main.js): +14 B raw, −37 B gzip.
  - Lazy, across 355 chunks: +450 B raw, +87 B gzip.
  - dom.js −137 B, serviceRecordDialog −70 B, fonts −67 B, reference −59 B and tutorialRunner −56 B lost their copies.
  - The leaf built as a chunk of its own, `htmlEscape.js` (140 B raw, 138 B gzip). Each of 142 pages preloaded it: one
    more request per page (each page's HTML +79–83 B).
- Commit 3 (Main's ruling: no request for a 0.1 KB leaf) puts the leaf in the `fonts` chunk group. That group already
  holds the kit's escape helper, the leaf's first importer, and every one of the 142 pages boots it. It takes exactly
  this module, the way the fleet's leaf layout tables were settled. check:bundle, tip against base:
  - Requests are back at base on every page: game 166, cn 167, gallery 87, pad 15, docs 14, home 9, 404 7. The tip
    dist holds no `htmlEscape` chunk.
  - Brotli: game and cn −291 B, pad −69, gallery +49, 404 +25, home +11, docs −2. The budget check passes.
  - Nothing player-visible.

## Round 30: arch-30, a step that builds no tank is keyed on its rows alone (281, 2026-12-01)

- The class, measured by seat-search-279 on 280's tools: one re-seat marked every per-id step, the GPU steps included, on
  all 313 tanks. Each step keys every table the fleet's build reaches (fingerprint.mjs `buildReadTables`), and the crew
  seats sat in the anatomy rows. The fit itself (about 460 CPU-min over the fleet) builds no tank, yet it was keyed on
  the shared core and every builder group on the id's chain.
- Ruling (Main, 2026-12-01). The seats get their own table and step, which the seat lane builds. Arch builds the key
  machinery, under four conditions: runtime proof, not only static; the declared rows alone; the roster and the spec
  chain kept; and the mode joins the step definition, with the rekey bootstrapping the step.
- Mechanism (tools/changed-only):
  - `keys: 'rows'` (steps.mjs ROWS_ENTRY_EXPORTS): inKey = H(schema, toolchain, tool', roster, rows).
    - tool' walks the tool through the shared core and stops at the fleet entries and loaders.
    - rows are its rowReads and the spec rest row, over the spec chain.
  - A tool that imports more than a listed data lookup from an entry is refused and keyed as a builder step, with the
    reason in `rowsRefused`. So is one that reaches a group file or an unnamed table, or runs with no spec rows.
    - Main's wording was "run on every id". Builder keys are the same fallback, sound and narrower.
  - `rowReads` may name a projection, `{ table, omit }`, a denylist. rows-child hashes it in the table's own convention.
  - TABLES `rowReadsOnly`: a build-read table that keys only the steps naming it, the SPEC_COMBAT pattern.
  - `keys` joins the step definition. KEYS_273/274/279 key every step with its builders, so `rekeyManifest` leaves a rows
    step due on every id (its bootstrap).
  - The runtime proofs live in `rows-trace.mjs`:
    - `--coverage`: once the tool calls `fleetLoaded()` (fleet-loaded.mjs, v8.takeCoverage), every function that runs
      must lie in tool' or a keyed table. This catches what a static walk cannot, such as a builder function an entry
      registered in a core registry.
    - `--rows=<table>[:fields]` moves every non-integer number in the table (rows-perturb.mjs). A step whose rows follow
      must key what moved. `--rows=crewSeats` is the seat trace, and `--rows=unnamed` moves every table a rows step does
      not key.
- Receipts, pass rules written first (~/cot-lanes/arch-governance/r30/PASS-RULES.md):
  - `rows-keys.selftest` (R1–R12) runs on a fixture fleet whose rows come from rows-child itself:
    - a plateFits or eraPlates edit marks no crew id (control: reading the whole row, it marks a1 and a2);
    - a turretRing edit marks a1 and a2, the ids built on it;
    - a builder edit marks no crew id, and a core edit inside tool' marks every id, outside it none;
    - a crew edit marks no other step (rowReadsOnly);
    - control: keyed on the tool alone, the turretRing edit is missed;
    - every refusal falls back to builder keys and names its cause;
    - the rekey bootstraps the step.
  - `rows-trace.selftest` (R14–R15) has planted controls:
    - a builder hook run through a registry, and a tool that never marks, both fail;
    - an omitted field moves nothing, while a planted read of it fails;
    - the seat trace fails a builder step that follows the crew rows unnamed.
    - It also checks that the listed entry names are data.
  - `fleet-partition.selftest` holds every rows step to its mode on the real tree. It is vacuous on main, which has no
    rows step yet.
- Proven on the seat branch (item/seat-search-279 5b3fff95bf), merged onto a detached probe and thrown away:
  - As committed (`rowReads: [SPEC_COMBAT]`), the partition clause refuses crewSeats, naming `auxiliaryRoofGuns` and
    `combatAnatomy`. The tool's entry imports pass the allowlist (the tankFactory load and `ALL_TANK_IDS`).
  - With `rowReads: [{ table: 'combatAnatomy', omit: ['plateFits', 'eraPlates'] }, SPEC_COMBAT, 'auxiliaryRoofGuns']`
    and crewSeats `rowReadsOnly`, the mode holds on all 313 ids.
  - With a `fleetLoaded()` mark added to gen-crew-seats, coverage on m1a1 finds nothing outside tool'.
  - Moving every plateFits and eraPlates number (769,654) leaves m1a1's seats unchanged. Moving turretRing moves them,
    and they are keyed.
- Owed by the seat lane, before its bootstrap records keys:
  - the rowReads above, `rowReadsOnly` on crewSeats, and the `fleetLoaded()` call;
  - `rows-trace --rows=crewSeats` over the CPU steps on a sample;
  - `--rows=unnamed --coverage` for crewSeats.
- Results, uncached:
  - `npm run test:lane`: 68 of 69 receipts pass. The one red, selftest-tiers, wants `node tools/test-audit.mjs --write`
    for the two new receipts, which integ runs at merge.
  - Every changed-only receipt passes. `fresh.selftest` reads all 11 steps × 313 ids as current against the committed
    fingerprints, so no existing key moved.
  - The warranted manual checks pass: `test:heavy -- fleet --only=balance-keys` and
    `test:heavy -- world --only=destruction-slab-kinds`.
  - Typecheck and oxlint are clean.

## Round 30b: arch-30 follow-up, rows keys read what is read, and the rows proof reaches the page (281, 2026-12-01)

Two items from the seat lane, relayed by Main. The first blocked the seat lane's bootstrap; the second is a proof gap.

1. Data the core only names, keyed as a rows step's inputs.
   - On the seat branch (302710d6e5), `tank:regen:changed --dry-run` refused crewSeats at preflight. Three source GLBs
     named in docs/references/source-assemblies/20260919/object695_x.json were "absent (needed by crewSeats)"; none of
     them exists anywhere.
   - Cause: the rows walk goes through the shared core and kept every file a core module names. The builder keys leave
     those out (`coreSet` drops mention-only data, source models among them), because a fleet module cannot read a file.
   - Fix: a rows step keys a file the tool reaches only through the core exactly when the core key would (`coreSet`).
     What the tool itself names stays its input.
   - `rows-keys.selftest` R16: a core module naming a missing source model leaves it out of the crew step's inputs.
     Control: the rows tool naming it keeps it. The receipt fails on arch-30's keys, naming the GLB.
   - On the seat branch with this `fingerprint.mjs`, the dry run's preflight finds 0 problems, and crewSeats reads
     "full 313 (never recorded)", its bootstrap.
2. The rows proof stopped at the tool's process, and at table rows.
   - `rows-perturb.mjs`, a Node load hook, moved a table only inside the tool's process. A GPU step's page, served by Vite
     from the files, never saw the move, so centering and icons read "does not follow" whatever the table.
   - It also compared table rows only, while icons writes public/icons/**.
   - On the seat branch the icons do follow the seats: m1a1's crew anchors and its _crew_side and _modules_side images
     moved.
   - Fix (cutover; rows-perturb.mjs deleted): `rows-move.mjs` rewrites the table's file for the moved run and puts it
     back byte for byte. The same self-contained shift is written into a module table, and a json table is rewritten.
     So the tool, its children and a page read the same moved rows.
   - rows-trace judges what a step writes: its table rows, and the bytes of its files and `writes`. Those are
     snapshotted once and restored after every run.
   - A GPU step runs inside a render hold. `--rows=unnamed` covers json tables too.
   - `rows-trace.selftest` R17: a step whose drawing happens in a child the tool's hooks never reach (a clean
     environment, standing for the page), writing public/icons/<id>.json from the crew rows, fails until its rowReads
     name crew. Control: named, it passes. Its files and the table are put back. On the same planted step the old trace
     moved 0 numbers and passed.
   - With this, rowReadsOnly tables are proven for GPU steps as they are for CPU steps: the seat trace (`--rows=crewSeats`)
     can now catch icons, which the seat lane is adding crewSeats to.
- Results:
  - `npm run test:lane` passes 60 receipts with 0 own reds. selftest-tiers is inherited from arch-30, which also owes
    TEST-AUDIT.
  - fresh.selftest reads 11 steps × 313 ids current, so no builder step's key moved.
  - test:recommend's `fleet --only=balance-keys` and `world --only=destruction-slab-kinds` pass.
  - Typecheck and oxlint are clean.

## Round 31: arch-31, generated records nothing re-ran (T-gen-4, first batch, 2026-12-01)

- The class: committed records a tool wrote once, which no step, receipt or suite ever re-ran. They went stale without
  anyone seeing. The BACKLOG's T-gen-4 top three waited on integ's whole-fleet regen (0c5c78c173), which has landed.
- The fleet freeze retired, a cutover:
  - `docs/FLEET-FREEZE-CURRENT.json` held 219 of 313 ids. DEVELOPMENT.md already called it unmaintained, and nothing but
    the id codemod and a manual check read it.
  - Its two fingerprints are held elsewhere:
    - The chain's geometry ledger hashes each build's world and instance matrices (fleet-geometry-digest.mjs).
    - Each asset row carries the browser build's `geometryHash`.
  - Deleted: the ledger, `tools/fleet-freeze-snapshot.mjs`, `tools/fleet-freeze-probe.html` and
    `npm run tank:freeze(:check)`.
  - Removed: its id-caps row, the codemod's path and the rename table's class.
  - DESIGN, FEATURES, INDEX and DEVELOPMENT now point at the geometry ledger. The dated history docs are left as written.
- The two report pages, regenerated and held:
  - `docs/HORIZON-ENVELOPE.md` (10-14) had no hinterland rows for the maps migrated since. Caldera's ring, titan_gorge's
    skyline and others had moved.
  - `docs/BUILDING-DETAIL.md` (10-17) differed on 134 lines.
  - Both are regenerated by their own `--md`.
  - `tools/report-doc.mjs` `sameReport` compares a page with today's, forgiving the "Generated by" date alone.
    `report-doc.selftest` (default tier) holds it, with controls.
  - The tools gained a check mode: `horizon-envelope --check=`, and `building-detail-census --check-md=`, since its
    `--check` is already the baseline ratchet.
  - `tools/report-docs-fresh.selftest.mjs` runs each page's own "Generated by" command as a check. It is a new manual
    suite, `reports`, of about 11–25 min: the building census builds every battlefield in Node. `test:recommend` names
    it when the tools' inputs move.
- Pass rules (~/cot-lanes/arch-governance/r31/PASS-RULES.md), measured:
  - Control: the check fails on the committed horizon page, naming line 12 (desert's eye median, 8.05 then and 7.96
    now).
  - The regenerated pages pass a fresh re-measure (679 s), so the tools are deterministic.
- Results:
  - `npm run test:lane`: 141 of 144 pass. The own red is selftest-tiers, which wants TEST-AUDIT.md regenerated for the
    new receipts and suite; that's integ's run at merge. og-images and media-freshness are inherited, failing the same
    way on the base.
  - `test:heavy -- fleet --only=balance-keys` passes, and so does the world subset test:recommend named.
  - The rename table, codemod, scans and suites receipts pass.
- Next (arch-32): the capture recipes. Their base catalog is an empty stub, and its generator throws on the retired
  showcase-r1 manifest. The live recipes are the production manifest's 33.

## Round 32: arch-32, the capture recipes read one source (T-gen-4, 2026-12-01)

- The defect: the docs page and the media archive fetched two catalogs for the Scene Studio recipes.
  - The base catalog `public/media/capture-recipes-r1.json` had been an empty stub since the site fifty retired the
    showcase on 10-12.
  - Its generator `tools/marketing-shots/build-capture-recipes.mjs` threw on the missing showcase-r1 manifest.
  - The live recipes are the production batch's (`public/media/production-r1/manifest.json`, 33 recipes over 99 media).
- Cutover:
  - `src/presentation/captureRecipes.ts` reads the batch's manifest alone. A missing, offline or HTML-fallback batch reads
    as no recipes, never an error. Until now the required stub's failure rejected the load, but no source is required now.
  - Deleted: the stub, its generator and `npm run showcase:recipes`. `showcase:publish` keeps the publisher.
  - `retire.mjs` drops its stub branch, and media-freshness drops the stub's allowlist row. The media-281 lane was told
    first, through Main, and confirmed no collision.
  - SHOWCASE-LIBRARY no longer cites it. The dated history docs are left as written.
- Pass rules (~/cot-lanes/arch-governance/r32/PASS-RULES.md), in `optionalProduction.selftest`:
  - The catalog is exactly the batch's media and recipes, in one fetch.
  - A planted capture-recipes-r1.json is never requested and its recipe never served.
  - A missing batch reads as none.
  - Control: the two-source loader fails the same judge, on the stub read and on the extra fetch.
- Equivalence (r32/equivalence.mjs): origin/main's loader over the committed stub and this checkout's batch gives the
  same catalog as the new one, 99 media and 33 recipes. Fetches go from 2 to 1.
- Results:
  - `npm run test:lane` passes 184 receipts with 0 own reds. The three reds are inherited from the base: selftest-tiers
    (TEST-AUDIT, owed at merge), og-images and media-freshness's rounds.
  - test:recommend's world subset and `browser --only=replay-ui-flow` pass, and so does typecheck.

## Round 33: arch-33, the match actor plays the ruleset it is handed (T-matchactor-1, landed on 286, 2026-12-20)

- First made READY on 281 (42845cfa99, never merged). This round re-applies the ruling to 285's code instead of
  forcing the old diff; the call sites added since (sword_tanks among them) are moved too.
- The defect: `server/match/matchActor.ts` took a `mode` and an optional `ruleset`, and played `matchRulesetFor(mode)`
  whenever the ruleset was absent or its mode differed from `mode`, with no error:
  - a zone "First to 100" ruleset (`hostRulesetFor`) handed over with `mode: 'capture_the_flag'` played Capture the
    Flag's defaults; with no `mode` it played Standard;
  - the match service's control port and rooms route played Standard for any unknown mode string
    (`zone_contrl`, `tdm`, `Zone_Control`: 201, plain Standard).
  hostRuleset.ts records the 09-30 case this default hid ("First to 100" played to 750). The browser host and the LAN
  helper pass `hostRulesetFor`, so no live match fell back.
- Ruling (Main, 2026-12-01): remove `mode`, and make the ruleset the one owner of the mode.
- Cutover:
  - `MatchActorOptions.ruleset` is required and `mode` is gone. createMatchActor throws on an absent ruleset, on one for
    no known mode, and on a `mode` option. The actor makes no ruleset of its own.
  - The control port and rooms route say `matchRulesetFor(mode)` themselves, and refuse an unknown mode with 400.
    `ServiceRoomOptions` takes a ruleset.
  - Call sites: the 281 AST codemod over 285's tree moved 48 files; by hand, 5 more (a spread base, an options object,
    the service-room calls, mp-client-soak, mp-soak) and the service calls in actorEnds and matchActor.selftest; the
    browser host and the LAN helper drop their `mode`. Before any `mode` was dropped beside a ruleset, an
    instrumented base actor ran the 52 receipts that build one: 650 actors, 0 whose ruleset's mode differed from the
    `mode` given, and every given mode a known id, so each drop keeps what the receipt played.
- Pass rules (~/cot-lanes/arch-33-286-notes/RULES.md, written before measuring):
  - R1–R3 are `server/match/actorRuleset.selftest.mjs` (default tier): the three refusals and an arrangement played as
    given; an AST census of the 53 files that build an actor (planted controls); the control and rooms routes refuse an
    unknown mode and play a known mode's plain rules.
  - R4, no behaviour change: a parity probe ran all 18 modes, seeded, 3 v 3 bots, 600 ticks, hashing a frame each
    second. It is byte-identical on 285 and the tip (sha1 71936627af), and across two base runs.
  - R5: on 285 the three silent cases play the wrong rules; on the tip they throw, and the ruleset-only call plays the
    zone arrangement (100). The route probe gives the same 201 and the same rules for every real mode and an absent
    one (38 of 38 rows), and 400 where 285 played Standard for an unknown one.
- Rooms Worker: none of the 57 files in the Worker's import closure changed, so this needs no Rooms deploy.
  `PROTOCOL_VERSION`, the ruleset wire, saves and replays are unchanged.

## Round 34: arch-34, the riding-parts manifest joins the regen chain (T-gen-4, 281, 2026-12-01)

- Found: `src/vehicles/ridingPartsManifest.generated.ts`, the option sets the riding-parts worker prefetches for each tank,
  was stale. It held 110 tanks and 111 sets; the fleet builds 178 tanks reading 141. Nothing re-ran it, and its whole-fleet
  `--check` builds every tank twice (301 s).
- The class fix: a regen-chain step, `ridingParts` (CPU, after the settled builds). It has a table of one row per tank,
  a declared dynamic read (its own output under `--check`) and `--ids`, so the chain re-measures only the tanks whose
  builds moved.
- Revised before landing: `ridingPartsWorker.ts` is a fleet-core file (the partition names it through
  `new Worker(new URL(...))`), and editing it would re-key every step on every id. So the manifest keeps the worker's shape,
  an index list into one array.
  - A scoped run (`tools/riding-parts-rows.mjs`) keeps the committed list in place, appends the sets it newly needs and
    leaves a hole (null, which the worker already skips) where a set is no longer read. It moves only its tanks' rows.
  - A whole run compacts the list.
- Receipts and proofs (~/cot-lanes/arch-governance/r34):
  - `tools/riding-parts-rows.selftest.mjs` (default tier):
    - a scoped re-seat moves one row; control: a whole write renumbers others;
    - a scoped run over current rows writes the whole run's text, and its rows read back;
    - no hole after a whole run; empty and retired ids drop; every committed index names a set.
  - R2: the whole run's text equals what the old tool wrote from the same reads, apart from the list's annotation
    (string | null).
  - The regenerated manifest passes `--check`, whole (319 s, so the tool is deterministic) and scoped on three tanks (16 s).
- Results:
  - `npm run test:lane` passed 604 of 606. The own reds:
    - fresh.selftest reads ridingParts "never recorded" on every id and nothing else stale. That is arch-23's precedent:
      integ's next whole-fleet regen records it, and it also shows the core key did not move.
    - selftest-tiers wants TEST-AUDIT.md regenerated for the new receipt.
    - media-freshness is inherited.
  - test:recommend names fleet, tanks and world because it counts 175 tanks' manifest rows as changed. Only the browser
    worker reads the manifest, and the changed-only keys (fresh.selftest) find no build input moved, so those suites
    were not run.
  - Typecheck is clean.
- Hero cards and the technical drawings leave T-gen-4: tank-photos-281 made them chain dependents after icons
  (d1096cf36e, `picture-dependents.selftest`).

## Round 35: arch-35, the heavy generated files pinned to their inputs (T-gen-4, 281, 2026-12-02)

- The class: renders and browser-made files whose inputs nothing recorded, so no check could tell an old one from a
  current one. Main's order was digest pins first, with the minimaps a cheap dependent gated on measurement (r36) and
  media renders left to the media lanes.
- Pins, each a browser-free `--check` that generated-freshness holds:
  - Brand rasters (2/n): the manifest records the digest of the SVG each raster was drawn from. `brand-marks --check`
    rebuilds the manifest, the OG card, both favicon.ico (from the committed PNGs) and browserconfig.xml in Node.
    - Regenerated: social-avatar-400.png was stale. Two renders agree, and 37 rasters reproduced exactly.
    - Control: a planted digest is named.
  - Brand motion (3/n): each scene records the digest of its page, frames and encodes.
    - The encodes are not byte-deterministic, which is why the pin is on inputs. A second render reproduced the
      committed mp4 and gif, so the loops stand.
    - Control: a planted title-card edit is caught.
  - Aircraft assets (5/n): each airframe is built in Node and held to the geometryHash its files were rendered from (all
    five reproduce the page's), and each file to its sha256. Control: a planted hash is named.
  - Field guide (6/n): each shot records its scene's own recipe digest. The whole-file pin read 10 of 13 scenes stale
    after one scene's edit. The 13 shots predate the pin, so the row joins generated-freshness with the next recapture
    (a render).
- Also in this round:
  - (1/n) Main's TESTS-OWED item: `ridingPartsWorkerPrefetch.selftest` drives the real worker over the committed manifest.
    141 sets are built once, the asked-for tanks' first, and held sets are skipped (control: all but two).
  - (4/n) The og-images red every lane inherited since 11-18 ("brand: no card named brand"): /brand shares the brand
    set's own wordless card by design, and the receipt now holds that exception.
- Left:
  - The minimaps, as a dependent after the world steps (r36 pass rules G1–G3, registered). The gates need renders, held
    until disk is back over 40 GB.
  - og card pins: the cards' sources may sit on Blob outside a checkout, so the pin keys the card row, the source path,
    the template, the lockup and the font.
  - Map art and media renders go to the media lanes.
  - The world and fleet a render stages are the deferred GPU world keys class (TESTS-OWED).
- Results: `npm run test:lane` (base arch-34) passed 97 of 100. The own red is selftest-tiers (TEST-AUDIT, owed at
  merge). fresh (arch-34's ridingParts never recorded) and media-freshness are inherited. og-images now passes.
  Typecheck is clean.

## Round 36: arch-36, the renders arch-35 left: minimaps, share cards, field guide (T-gen-4, 281, 2026-12-02)

- The class, continued from round 35: renders and browser-made files no check could tell stale from current. Round 35
  pinned the ones a Node check could hold; this round ran the renders the disk had held (Main's ping at 53 GB).
- Minimaps (2/n, 3/n), on Main's gates, written before measuring (r36 PASS-RULES G1–G3):
  - The bake had not run since 11-21: it built its own Vite server with `configFile: false`, so the cot-i18n plugin never
    loaded, and the page 500ed on `virtual:cot-i18n-fleet` before the first plate. It now takes the page-booting tools'
    shared options (`mapProbeServerOptions`). `game-page-servers.selftest` keeps any tool from serving the game page that
    way again (control: the bake as it stood).
  - G1: two bakes of one tree agree byte for byte on all 33 plates. G3: a full bake holds the render lock 261–295 s.
  - G2: a plant inside one map's square (the Cinder Cone knoll) moves that plate alone. Three earlier plants missed the
    plate's inputs (two sat in the map's `horizon` block, outside the square the capture frames; one in the fallback
    palette), so G2 is judged on the fourth.
  - The dependent: `public/minimaps/plates.json` stamps each plate with its bytes and the collision step's in-key for its
    map. `bake-minimap-assets --check` (no browser) lists the stale plates; `--stale` bakes those maps alone and writes a
    plate only when its bytes changed. DEPENDENTS gains `minimaps` (after collision, render hold, phase `world`), and the
    chain runs world-phase dependents after the world steps.
    - Receipts: `minimap-plates.selftest` (D1, D2, with controls); chain.selftest D3 (a world-phase dependent ends
      current with the world step's output; planted: run before the world steps, it is left stale).
  - The committed plates (10-15..10-22) differed from today's world on every map (steppe 29 % of pixels): all 33 are
    re-baked and indexed, and `MINIMAP_RASTER_REVISION` moves to `north-up-v25-world281`.
- Share cards (1/n): `og-cards.pins.json` keys each of the 44 renders to its HTML (title, framing, lockup, font), its
  source's recorded digest (`mediaDigest`, so no staging folder is read) and the render code. `--check` holds every card
  with no browser (O1, O2 with controls). The first pinned render found docs-battlefields stale since the 11-30 map
  re-shoot (8 % of pixels); all 44 are re-rendered, since only that makes the pins true.
- Field guide (4/n): the 13 photographs re-taken on their per-scene pins; the row joins generated-freshness.
- arch-30b (2/n, ae50a89c7b, on its READY tip): the rows proof compares written JSON with its `generatedAt` stamps
  masked (R18, control: a stamp under another name reads unstable), the TESTS-OWED ledger item.
- Left:
  - Per-plate cache versions: a partial re-bake keeps the shared raster revision, so a changed plate reaches a visitor
    within the hour's max-age and the day's stale-while-revalidate. A per-map version (the index's sha) is a runtime
    change, proposed to Main.
  - The renderer, materials and textures a plate, card or photograph draws with are not keyed (GPU world keys,
    TESTS-OWED).
  - Pre-existing: origin/main reads centering and icons due for all 313 ids (their tool keys), before this round.
- Independent review (6/6): no high-severity defect. Taken: a `--no-gpu` chain opened a render hold for the plates (their
  trigger, collision, is a CPU step), so a rendering dependent is now checked and left stale there (planted: without the
  guard the chain receipt fails); `--check --no-world` skips the world-phase checks; `--stale` bakes no map without a
  recorded world key; the B1 control holds the pre-fix server text instead of reading a commit; the D3 control now runs the
  page before the world steps (it reads current then, and stale after). Noted: a failed plate bake is retried only from a
  `--check` (as the atlas is), and a toolchain move re-keys collision, so all 33 plates re-bake (about 4.5 min) to the same
  bytes, which are not rewritten.
- Results: `npm run test:lane` (base arch-35), 194 receipts. Own reds: selftest-scans (minimap-plates.mjs undeclared,
  fixed in 5/n and passing) and selftest-tiers (TEST-AUDIT, owed at merge). fresh and media-freshness are inherited. The
  warranted manual checks (`test:recommend` on arch-35: fleet, ui, browser, world, each `--only`) pass; typecheck is clean.

## Round 37: arch-37, each minimap plate's URL carries its own digest (T-gen-4, 281, 2026-12-02)

- The class: a cache key shared by files that change one at a time. Round 36 made the plates a dependent that re-bakes
  only the maps whose world moved, but every plate's URL still carried one `MINIMAP_RASTER_REVISION`: a partial re-bake
  left it alone, so a changed plate reached a visitor only after the hour's max-age and the day's stale-while-revalidate,
  and a bump would have refetched all 33. Main ruled it a correctness bug and approved the cutover (2026-12-02).
- The fix: `minimapAssetUrl` reads `public/minimaps/plates.json` (the bake's own index) and puts the first 12 hex of each
  plate's sha256 in its `?v=`. `MINIMAP_RASTER_REVISION` and its changelog are deleted (git keeps the history); there is
  nothing left to bump. A map with no row has no `?v`; an explicit version (capture fixtures) still wins. The HUD
  editor's preview drops its hand-written `/minimaps/verdant.webp` for the same owner.
- Receipts, pass rules written first (r37 PASS-RULES V1–V3, C1): `minimapPlateVersion.selftest` holds every map's URL
  to its row and the 33 versions distinct (V1); on a temp copy of the plates, one changed byte moves exactly that map's URL
  and the same bytes placed again move none (V2; control: a shared revision bumped moves all 33 and the judge rejects
  it). Planted: the old shared revision restored in `minimapAssetUrl` fails V1. C1: the index and the modules that import
  the URL owner are in no regen step's key, and a planted index edit leaves the chain's due set unchanged.
- Bundle: the index first built as a chunk of its own (one more game and cn boot request, `check:bundle` red); it now rides
  in the `vehicleActions` group with `minimapAssetUrl` (vite.config.ts), and `check:bundle` passes at 166 game requests.
- Results: the touched receipts and the warranted manual checks (`test:recommend`: fleet, ui, world, each `--only`) pass;
  typecheck and oxlint are clean; `npm run build` passes. The warranted browser check (`replay-ui-flow`) waits for
  Main's release of the render holds (paused for 280.2).
- Independent review (2/2): no defect that breaks the game today. Taken:
  - A bake that failed partway left re-written plates under their old rows until the end-of-run index write, so their
    URLs kept the old version. The bake now writes the index with each plate.
  - The receipt built its URLs and its control without the product code. V1 now also holds every row to its plate's
    bytes. V2 loads copies of the real URL module, each reading a temp index the bake's own placePlate and writePlates
    wrote. The planted shared revision is a copy of that module with the pre-arch-37 line (it fails V1, and its bump
    moves all 33). Planted by hand: a wrong row fails V1.
  - V4 (new): no module under src/ writes a plate URL by hand (control: a literal and a template read as hand-written, a
    comment does not; planted: the HUD editor's old literal fails V4). The modes chapter is listed as pending Main.
  - Noted: the whole index (world keys too, 3.7 KB) rides in the vehicleActions boot chunk, so a re-bake also re-hashes
    that chunk for returning players.
- The client's copy (3/n, Main 2026-12-02): the boot chunk carried the whole index (3.7 KB, world keys too), so a world-key
  move over the same bytes re-hashed it. `writePlates` now also writes `src/ui/minimapPlateVersions.generated.json`, each
  registry map's 12-hex digest and nothing else (0.9 KB); `minimapAssetUrl` and the vehicleActions chunk group read that.
  `stalePlates` reads a client version off its row, or one for a retired map, as stale. Receipts: V1 holds the file to
  digests alone; V2 now also places every plate's own bytes under moved world keys and finds the client file's bytes
  unchanged (planted: whole rows in the client file fail V2); D1 gains the client cases. C1 again: the file is in no
  regen step's key. `check:bundle` on this commit waits for Main's release of the render holds.
- The Field Manual (4/n, Main 2026-12-02; r37 PASS-RULES F1–F4):
  - The modes chapter's plate images go through `minimapAssetUrl` (mars and verdant, in site/docs-modes.html and the six
    locales' topicPrerender files; nothing else in them moved). V4's pending list is empty, and V5 holds every plate URL
    the Field Manual prerenders to the owner's (control: the old unversioned markup fails).
  - `docsPrerender` and `publicShell` now run after the world steps (phase `world`). The prerender's triggers are icons,
    `deployObjectives` and `minimaps`. The objectives trigger was missing before: the modes chapter imports
    `public/minimaps/objectives.json`, which that world step writes, so a map that moved its spawns left the diagrams stale
    with nothing to rerun them.
  - `--check --no-world` used to skip every world-phase dependent; it now skips only one whose triggers are all world-side
    (`worldOnlyDependent`: the plates), so the Field Manual is still checked.
  - Receipts: chain.selftest F2 (a world-phase page reading a tank page and the world page ends current; planted: in the
    fleet phase it runs before the world page is rewritten and is left stale); dependents.selftest pins the order, the
    triggers and F3 (control: a fixture table where a page after a world-only page is world-only and one with a fleet
    trigger is not).
- Independent review of 3/n and 4/n (5/n): no ordering defect. Taken:
  - A chain that failed between a step and its pages (a world step or the plates' bake failing after icons ran) left the
    Field Manual stale for good: the steps are stamped as they end, so the rerun ran none and triggered no page. 4/n
    widened the window that the plates already had after collision. A chain now reads the newest earlier writing chain's
    summary, and if that chain did not finish, its moved steps (and those it inherited) trigger this chain's pages too; their
    checks write only what is stale. Receipt: chain.selftest's resume case (the plates' bake fails; the rerun runs no step,
    inherits seats and collision, and both world pages end current). Planted: without the failed chain's record, the rerun
    checks no page and both stay stale.
  - V2's planted whole-rows writer is now in the receipt (a copy of the bake's writer as it shipped before 3/n); it had
    been run by hand only.
  - The phase assertion in dependents.selftest passed for any world-phase entry; it now fails a fleet-phase page that
    follows a world-phase one (and reads a missing phase as fleet).
- check:bundle on 3/n: PASS at 166 game requests, the game page 2,979 bytes lighter than with the whole index, and no world
  key in the vehicleActions chunk.

## Round 38: arch-38, receipts judged by the time they had, and suite slots (281, 2026-12-02)

- The class (Main 2026-12-02): on the shared 18-core Mac, 8 lanes ran core, pre or heavy suites at once (load 81-90 and
  up to 600), and receipts whose verdict hangs on a fixed number of wall seconds failed for the machine, not the
  product (TESTS-OWED's load class). Plan approved by Main: a census of those receipts with a shrink-only ledger, one
  shared wait over the starvation meter, conversions in batches, and (measured first) a suite-slot lock.
- The census (1/n; r38 PASS-RULES CE1-CE4): `tools/wall-clock-census.mjs` lists every receipt where a fixed wall limit
  decides the verdict: K1 a watchdog timer, K2 a deadline (`now() - start > limit`, or a wait bounded by a wall
  deadline), K3 a spawned child's `timeout:`, K4 Promise.race against a rejecting timer, K5 an assert on a wall time
  the file measures. String literals and comments are blanked first (a receipt's fixture source is not its own wait).
  106 receipts: 90 owed, 16 browser receipts kept (a GPU child's wall limit bounds its capture hold).
  - Precision, read by hand on 25 seeded lines: 22 real verdicts; the three false shapes (a fake timer's method, two
    loops that only let time pass) are excluded since. It is a lower bound: widening K5 to any `*Ms < N` assert flagged
    50 more receipts, most of them logical clocks (a battle clock, a fake clock's age), so a time measured in another
    process (capture-lock-reentry) is not counted.
  - `tools/wall-clock-census.json` declares each; `wall-clock-census.selftest` holds detection and ledger equal
    (planted: a new receipt with a watchdog, a declared one gaining a form, a converted one left in the ledger).
- The wait (1/n; W1, W2): `tools/receipt-wait.mjs` (waitFor, within, settles, watchdog) bounds a wait by the time the
  receipt had: wall minus the starvation tools/starvation-meter.mjs measured in the span. An idle hang still spends its
  budget and fails; past a hard cap of wall with the budget not had, the verdict is STARVED (exit 75). Its controls run
  under `tools/receipt-starver.mjs`, which SIGSTOPs and SIGCONTs only the process group it started: the old copy-pasted
  wait fails under it, the same fixture on receipt-wait passes, a hang still fails. (The old form's quiet run is printed,
  not judged: at load ~130 it failed with no starver at all, which is the class.)
- src/mp's copy-pasted wait (2/n; W3): the 16 receipts whose `until(predicate, label, timeoutMs)` threw after fixed wall
  seconds now wrap `waitFor` with the same budget and poll (one line each), and the four whole-receipt watchdogs among
  them use receipt-wait's `watchdog` (STARVED past its wall cap). receipt-wait also turns a StarvedError left uncaught at
  a receipt's top level into the STARVED exit, 75 (an `uncaughtExceptionMonitor`; any other error stays red; control in its receipt).
  - All 16 pass unchanged at load 287. Under the starver, roomClientLeave's old form passed too (it ends in about 1 s,
    inside its 3 s deadline), so the failure does not reproduce on a receipt that fast; the generic control is
    receipt-wait.selftest's. The per-receipt starver runs of the slower ones wait for the transcreate trial's pause.
  - The ledger shrinks to 92 receipts (76 owed). CE2 now holds the named forms as they stood (embedded), since the
    receipts change as they convert.
- The gauntlet wait (3/n; Main named it: photo-mode-gauntlet's `__GAME_READY` wait, which ran out its 900 s holding the
  render lock 10:27-10:53 at load 40-88 on 280.2's live smoke, where production reaches it in 7-8 s). It stays a kept
  browser wait, made honest in tools/capture-hold.mjs:
  - a ready timeout is STARVED (exit 75 through receipt-wait's monitor) when the page's main thread had under 30 s of CPU
    in it (puppeteer's TaskDuration) while the starvation meter saw the machine withhold at least 20 % of the span;
    a page that had its CPU, or idled on a quiet machine, stays red;
  - a page re-warmed inside the hold waits at most the cap's time left (the lock's heldCapMs), and is not re-warmed with
    under 30 s left, so it cannot hold the lock past the cap unseen.
  - Receipt: capture-hold-ready.selftest (G1 the verdict; G2 fake never-ready pages: an idle one STARVED under the
    starver, a busy one red at any load; planted: without the STARVED branch the starved idle page is red; G3 the cap
    bound on a fake lock).
- The rest of the copy-pasted waits (4/n; W3): ten receipts outside src/mp's first batch. roomClient, roomServiceLimit and
  the four src/pad receipts' `until` wrap `waitFor` (same budgets and polls); resumeHoldClocks' `settleUntil` (which only
  ends its wait, the assertions after it judging) waits on `waitFor` with its own settle step and swallows only a red;
  hostStopRace, hostHeadroom and predictionStructureYield's whole-receipt watchdogs use `watchdog` (predictionStructureYield
  stops its guard where it cleared the timer).
  - All ten pass quiet (load 52-61) and under the starver (250 of every 300 ms stopped; 3-28 s). The old forms of
    padTour, padLink and roomServiceLimit also passed under that starver (their 3-8 s deadlines are far above what they
    need), so the failure does not reproduce on these; the generic control stays receipt-wait.selftest's.
  - roomClient keeps one owed row: K5, its assertion that an unreachable room gives up inside the 5 s request timeout
    rather than the 60 s reconnect window (a product latency bound, not a wait). The ledger shrinks to 83 (67 owed).
- A receipt's child bounded by its tree's CPU (5/n; RC1-RC3, W3): `tools/receipt-child.mjs` `spawnBudgeted` is spawnSync
  with its wall `timeout` replaced by `budgetS`, the CPU seconds the child's tree may spend (the old timeout's seconds),
  through the changed-only chain's own runner (tools/changed-only/childBudget.mjs: stopped past its budget, or after
  `hangS` of wall with no CPU progress), so callers keep reading { status, stdout, stderr, error }. Receipt:
  receipt-child.selftest (RC1 the shape, a wall timeout refused; RC2 a spinner past its budget and an idle child past
  its hang cap stopped, status 1, the verdict on stderr; RC3 a child needing 0.4 s of CPU under the starver passes on a
  5 s budget; planted, the same child fails spawnSync's 1 s wall timeout).
  - The 14 default-tier receipts whose spawnSync carried a wall `timeout:` now run their child through it (GC re-runs,
    the nation-index and rekey checks, the census tools, CLI refusals): all pass quiet at load 44-57.
  - Not converted: collisionManifestCodec and assert-graph-guard run their child with an empty PATH, where the runner's
    `ps` fails, every sample is skipped and the child would run unbounded; they wait for childBudget to read /bin/ps.
    The manual-suite K3 receipts (tanks, fleet, world, perf) wait for their owners' runs.
  - The ledger shrinks to 69 (53 owed).
- B, the suite-slot measurement (registered before measuring; ~/cot-lanes/arch-governance/r38/PASS-RULES.md): the 152-
  receipt core subset (seed 38), four runs per arm, cache off. C: all four at once on the default 2 workers; S: three at
  once on 6 workers (the slot formula's three slots of floor(18/3)), the fourth queued. Order C, S, C, S on 46da92138f.
  - C1 284 s, S1 225 s (0.79); C2 248 s, S2 209 s (0.84). Arm-start load 44, 63, 53, 54 with 5-7 other suites running.
  - Every run had the same single red (selftest-tiers: docs/TEST-AUDIT.md waits for the integrator's write) and none
    STARVED. S passes (<= 0.9 x C in both pairs, no new red), so the slots (A) are built next. The known limit: core has
    no browser-leasing receipt, so B says nothing about suites waiting on the GPU lock.
- The review's fixes (6/n; an independent reviewer read 1/n-5/n):
  - The census ledger missed receipt-child.selftest's planted wall timeout (the census lists tracked files, and it was
    not yet tracked when checked): a kept row. Census false positives: a regex's `.exec(`, a page's `goto` timeout and
    an unref'd abort timer are no longer read as verdicts (planted, the old detector flags all three).
  - capture-hold read the page's CPU from puppeteer's TaskDuration, which is wall time inside tasks: a starved busy page
    passed the 30 s floor and stayed red, the case 3/n targets. It now reads CDP's ThreadTime (puppeteer filters it out;
    a probe showed 2.0 s after 2 s busy, 0.002 after 3 s idle). Planted, a page whose tasks take wall but little CPU is
    STARVED now and red on the old code.
  - receipt-wait's clock samples every 50 ms, not 5: the meter grants an idle thread at most its period per sample, so
    an idle hang whose wake-ups ran 45 ms late was credited a tenth of its wall and ran into STARVED (planted in W1: the
    same hang is red at 50 ms and STARVED at 5). hadSince samples first; the hard cap is at most 30 min over the budget
    (a 600 s watchdog could hold a starved receipt 100 min); within() rejects on a falsy reason.
  - Two catches that swallowed a StarvedError into a red (matchSessionLiveHostFailure, padLobbyResume) rethrow it.
  - childBudget's runner reads /bin/ps: with PATH '' a bare ps failed, every sample was skipped and the child ran
    unbounded (planted: still running at 20 s). collisionManifestCodec and assert-graph-guard convert; the ledger is 68
    (51 owed). Every receipt on receipt-wait, the chain's own receipts and typecheck pass.
- core and pre uncached on 6/n (7/n; Main asked before the push): pre PASS (344, 12 min). core showed three reds of
  arch-38's own, fixed here:
  - the cache's import inspector counted a receipt as spawning (`spawns`, a broad key) only when it imported
    node:child_process, so the 15 receipts 5/n moved onto receipt-child stopped keying on the tools they run (a stale
    PASS could be reused; selftest-scans saw world-residency-probe drop out of every run set). Importing receipt-child or
    childBudget now counts as spawning (planted in selftest-cache.selftest: the old inspector fails it);
  - chain.selftest's declared inputs gain receipt-wait, starvation-meter and selftest-verdict (capture-hold imports them);
  - a PROGRESS line named exit 75 without STARVED (lease-exit's doc check).
  The rest were not arch-38's: selftest-tiers (TEST-AUDIT.md waits for the integrator), changed-only/fresh (arch-31's
  browser-id-caps row re-keyed icons and centering for all 313, and arch-34's ridingParts has no manifest rows: both
  owed to arch, relayed by Main), media-freshness (boot-r1 stills on no current round, from main), and mp-soak STARVED.
- The slots are held (Main 2026-12-03): 8/n and 9/n stay on branch arch-38-slots-held, not routed. A-live was a MISS,
  and a shared lock every lane's runs pass through is a new moving part whose case (speed) was not shown, while it
  raised peak processes and memory pressure. Both B and A-live changed workers and slotting together (6 workers a run
  against 2), so neither isolates the slot: if the slots return, that is a new experiment, slotting the only variable.
  arch-38 continues from 7/n; its next commits are numbered from 10/n.
- Census precision (10/n): a fake timer's own `setTimeout(fn) {` method written inside an object literal, mid-line
  (studioRecording), is a stand-in, not a watchdog; the method rule now matches after a comma or brace with bare-name
  parameters, so `setTimeout(function () {` still counts (CE1 holds both; planted, the old detector flags the method).
  Three receipts are kept with reasons: lazyChunk and battleHudAccess (a stand-in loader rejecting after 5 ms to
  simulate a failure) and shallowWater (a busy loop that only spends a stand-in's cost). The ledger is 67 (47 owed).
  - (11/n) 10/n's inline-method control lacked the stand-in's throw that made the old detector misread studioRecording,
    so the old detector passed it too; it now carries one (the old detector reads it K1, the new one nothing). Run
    against the old detector, CE1 also fails first on `setTimeout(function () { process.exit(1); }, 5000)`: the old
    line-start method rule matched `setTimeout(function () {` and dropped a real watchdog, which the new rule keeps.
- src and server waits (12/n; W3): ten receipts. `receipt-wait` gains `holdsWithin(predicate, budgetMs)`: the copy-pasted
  bounded wait that only ends (`for (const end = now() + cap; !done() && now() < end;) await sleep()`) and lets the
  assertions after it judge, true or false on the time had, STARVED past the hard cap (W1, planted: a holdsWithin that
  swallowed StarvedError returns a quiet false and fails it). service (its settle and its connect limit, now a
  `watchdog` stopped at open or error), localPadService, farHullDraw's two and farLod's step-and-check loops (the
  predicate steps a frame each poll) and horizonPanorama's settle use it; lanServices, playMenuAdapter and
  armorPaintPanels' far-build wait use `waitFor`; matchHostCore's and preparedAuthorityGround's watchdogs use
  `watchdog`. battleEntryReveal is kept: its 1200 ms lets three of the product's own wall-time abandon ceilings pass,
  so wall time is what it tests.
  - All ten pass quiet (1-15 s). Under the starver the old forms of armorPaintPanels (20 of every 400 ms run) and
    matchHostCore (10 of every 1000 ms; 163 s against its 60 s watchdog) still passed, so the failure does not
    reproduce on these; the class's control stays receipt-wait.selftest's W2. The ledger is 57 (36 owed).
- tools waits (13/n; W3): browser-launch's, capture-lock's and visual-census-lock's `until` wrap `waitFor` (same
  budgets, polls and messages); rowsReadStop's `until` (the form Main first named, CE2) is `holdsWithin` and still
  answers true or false, so its stop-in-time checks judge as before. All four pass quiet (3-48 s), with
  run-selftests.selftest (declarations) and typecheck. visual-census-lock's old form under the starver (20 of every
  400 ms run) stretched 3 s to 6 s and passed, so the failure does not reproduce; the class control is W2's. The
  ledger is 53 (32 owed).
- The races (14/n; K4, W3): `receipt-wait` gains `outcomeWithin(promise, budgetMs)`: where a promise stands once it
  settles or the receipt had its budget, { resolved, value } / { rejected, error } / { pending } (the copy-pasted
  `Promise.race([promise, sleep-then-'pending'])`), STARVED past the hard cap, never a quiet pending (W1). It answers a
  settled promise in its settling turn, as the race did: a first version polled a millisecond later, and workerClients'
  next promise rejected unhandled in that gap (planted in W1: the polled version leaves 'second' unhandled).
  sharedInstall, structureGroundOcclusionFallback, browserComposition (twice), workerClients, frame-budget-probe and
  test-commands-exit use it; shotSchematic's and selftest-process-groups' deadline helpers use `within`;
  garage-picker-images uses receipt-wait's `settles`; selftest-process-groups' survivor poll uses `holdsWithin`.
  matchBuild is kept (its race bounds `rooms.close()`, a cleanup that decides nothing). All nine pass quiet with
  typecheck. The ledger is 44 (22 owed).
- The waits beside the elapsed asserts (15/n; W3): mp-p2p-decline's and mp-p2p-stepdown's `until` (their failure still
  appends the scenario's `describe()`; STARVED passes through untouched) and capture-backfill's `until` wrap `waitFor`.
  All three pass quiet. mp-p2p-decline is kept (what remains is `server.close()` and `rooms.close()` bounded by a
  sleep: cleanups). What is left in mp-p2p-stepdown and capture-backfill is a K5, an assert on measured wall time,
  which goes to Main receipt by receipt with roomClient's, matchSessionP2p's, wireFuzz's, memory-capped's and
  capture-hold-phases'. The ledger is 44 (21 owed: those 7 and 14 in manual suites).
- capture-hold-phases' child wait (16/n): its 60 s race for the re-queued child to close is `outcomeWithin` (no timer
  left open, the receipt's red unchanged; passes quiet, 9 s). Its other race (line 134) only paces a shoot; the
  assert after it, `Date.now() - started < 380` (a non-checkpointing shoot is stopped at its cap), is an elapsed bound
  the census's K5 rule misses (it reads named variables only), and goes to Main with the K5s.
- The K5 rule reads the inline form (17/n; Main 2026-12-03): an assert whose own line compares a `Date.now()` or
  `performance.now()` difference (`assert.ok(Date.now() - started < 380)`) is K5; before, K5 read only a named elapsed
  variable, so these were missed (planted in CE1: the old detector fails both inline cases). It finds 10 more asserts
  in 9 receipts. Lower bounds are kept (load only lengthens them): browser-launch (>= 6 s), chain (> 2 s), session-mutex
  (> 0). Upper bounds are owed under Main's K5 principle (assert the reason the product exposes; time had only where it
  exposes none): capture-hold-phases (two), studioSceneShare, roomClientSignals, wreckWorkerFallback (two),
  capture-lock-reentry, garage-picker-images. The ledger is 52 (26 owed).
- roomClient's give-up (18/n; Main's K5 ruling: assert the reason the product exposes, not the time): its admission
  against a dead host already asserts `transportReason === 'timeout'`, the request-timeout path; the reconnect window's
  own give-up reads `exhausted` (TRANSPORT_CLOSE.EXHAUSTED). `tookMs < 5000` is dropped, and a planted control runs in
  the receipt: a client with no request timeout and a 1.5 s window gives up as `exhausted`, so the reason tells the two
  paths apart. Passes quiet; under the starver (10 of every 1000 ms run) both the old and the new form passed (327 s,
  334 s): the old bound measured two timers of the same process, which stretch together.
- wireFuzz's budget (19/n; Main's K5 ruling: a compute budget): the 20 000-frame decode is judged on its own thread CPU
  (starvation-meter's threadCpuMs), the same 20 s; the wall time is printed, never judged. Planted, under the starver
  (2 of every 1000 ms run): the old form fails (52 s of wall against its 20 s), the new one passes (127 ms of CPU in
  59 s of wall). Quiet: 103 ms of CPU, 389 ms of wall.
- matchSessionP2p's link window (20/n; Main's K5 ruling): the reason first, the session's `lost` detail
  (`no connection for N ms`: the link window, not a boot failure or a match end); the window's lower bound stays on
  wall time (load only lengthens it), its upper bound reads a receipt clock's time had. Passes quiet. Under the starver
  (10 of every 1000 ms) both forms failed alike on a later assert, "it re-offered before giving up": at 1 % CPU the
  product's own 1.5 s wall-time window closes before a second offer leaves. That is the product's wall rule meeting
  extreme starvation, not this receipt's measure, and the old form's 5 s bound passed there too, so no planted
  failure of the old form reproduces.
- capture-backfill's cap stop (21/n; Main's K5 ruling): the receipt already waits for the reason, holdCommand's
  "stopped at its cap after a backfill" line, which is logged only for a hold its cap stopped (error.backfillStopped),
  never for a command that ran out its own 20 s; `cutAfter < 15` is dropped. Passes quiet; under the starver (10 of
  every 1000 ms) both forms passed (34 s, 31 s), so no planted failure of the old form reproduces.
- mp-p2p-stepdown is kept (22/n; Main's K5 ruling): its K5 is a lower bound, the election waited out the grace, which
  load can only lengthen, so it cannot false-red; what else it has bounds close() cleanups.
- memory-capped's cap stop (23/n; Main's K5 ruling): exit 137 and the tool's "stopped at the cap" on stderr (both
  already asserted) name the cap stop, where the allocator's own end is exit 0 after 30 s; `seconds < 25` is dropped.
  Main read the child timeouts as redundant with the reason; they stay as a hang guard, on the tree's CPU instead of
  wall (spawnBudgeted, 60 s and 30 s), so a hung tool still ends the receipt. The receipt's own reverted control
  (COT_MEMORY_CAPPED=<the 275 tool>) keeps the reason's teeth. Passes quiet; under the starver (10 of every 1000 ms)
  both forms passed (22 s, 31 s): no planted failure of the old form reproduces.
- capture-hold-phases' stops (24/n; Main's K5 ruling): the non-checkpointing shoot asserts its signal's reason, the
  cap's own stop ("hold cap … with N waiting, and no checkpoint"), not `< 380 ms`; the unwinding child's "not at the
  bound" is the order assert that follows (its finally ran through the release to the report; an exit forced at the
  bound cuts that short), so its `< 20 s` is dropped. Passes quiet. Under the starver (10 of every 1000 ms) both forms
  fail alike at block (i), "closed before the release": that block races the hold's own wall-time timers (a 120 ms
  budget, a 50 ms grace, a 400 ms cap) against each other, and at 1 % CPU their order breaks. That is the product's
  timing, not a receipt wall verdict (as battleEntryReveal's ceilings); a fake clock for createHoldPhases would make it
  load-proof, owed to arch. The ledger keeps the receipt (its one race paces a shoot).
- The size ratchet (25/n): core on 24/n found 14/n had grown browserComposition.selftest (over 1,500 lines) by 4
  unrecorded lines. Its helper folds to one line (+2: the import and the helper), recorded as a bump with its reason
  (tools/size-ratchet.mjs --bump). size-ratchet.selftest and browserComposition pass.
- Which planted controls bit, 17/n-25/n (Main asked that it be recorded as written): only wireFuzz's old form failed
  under the starver while the new one passed. For the others the old bounds measured timers of the same process,
  which stretch together, or the product's own timers broke first in both forms (matchSessionP2p's 1.5 s link window,
  capture-hold-phases block (i)). The in-receipt reason controls (roomClient's `exhausted`, memory-capped's reverted
  COT_MEMORY_CAPPED) carry the teeth. Main accepted memory-capped's child timeouts kept as a CPU hang guard: they claim
  that the receipt ends, not a time.
- capture-lock-reentry's refusal (26/n; Main's ruling on the K5s 17/n found): the refusal's reason is asserted alone
  ("already holds", never "lock timeout"), and `< 450 ms` is dropped. Planted in the receipt: another instance that
  waits behind the hold runs out as "lock timeout", so the two messages tell refused-at-once from waited-out apart.
- garage-picker-images' own timeout (27/n): the failure's message names its own timeout ("never settled in 60 ms"),
  not the protocol's 180 s, which section 2's old wait shows; `< 1000 ms` is dropped. Planted: a 120 ms timeout names
  120 ms, so the message reports the timeout that fired.
- wreckWorkerFallback's one timeout (28/n): counted, not timed. One timed-out warning for the two wrecks that fell back
  (one worker, two fallbacks), and one silent prefetch worker with none of the build's own; both `< 2000 ms` are
  dropped. Under the starver at 1 % CPU (10 of every 1000 ms) the old form failed on its own bound ("one timeout in
  all"), but the new form failed too, on an uncaught "Wreck worker timed out": the receipt hands the client a 60 ms
  wall-time timeout, which an ok fixture worker misses under load. At 5 % (20 of every 400 ms) both forms crash that
  way, twice each. That short product timeout is the receipt's remaining load class, one the census cannot see (a
  parameter, not a form): owed to arch.
- roomClientSignals' relay budget (29/n; (b), no reason to read): a relay request on its own 30 ms budget and one on
  the ordinary request timeout reject alike (RoomError 'internal', "<type> timed out"), so the `< 900 ms` bound reads a
  receipt clock's time had. Planted under the starver (10 of every 1000 ms): the old form fails ("well inside the
  ordinary request timeout"), the new one passes.
- studioSceneShare's bomb (30/n; Main's ruling: a compute budget as wireFuzz's): the decode's CPU, the same 2 s, read
  from the process, not the thread: Node's DecompressionStream inflates on the libuv threadpool, which a thread clock
  never sees. Passes quiet; under the starver (2 of every 1000 ms, ~31 min a run) both forms passed. Finding: a full
  inflate of the 12 MB bomb costs 6.5 ms of CPU, so no 2 s bound, wall or CPU, can tell "abandoned early" from "inflated
  it all"; the claim needs the bytes the inflate produced (a count from the product's readCapped), proposed to Main.
- studioSceneShare's bomb, counted (31/n; Main approved the product edit): a 'too-large' inflate refusal carries
  `inflatedBytes`, the bytes it had inflated when it stopped (readCapped reports them; no test-only seam). The receipt
  asserts the cap plus at most one 1 KB slice's output (deflate's ~1032:1 ceiling) and drops 30/n's CPU bound, which
  could not tell (a full inflate of the bomb is ~7 ms). Planted twice: a reader that drains the bomb reports all
  12 000 000 bytes, past the bound; and with the product's reader patched to drain before it checks the cap, the
  receipt fails ("the bomb is abandoned early (12000000 bytes inflated)"). Typecheck and the three other receipts on
  the module pass.
- wreckWorkerFallback's answering workers (32/n; Main approved the receipt-only fix over a clock in wreckBakeClient,
  which would have re-keyed four world steps on all 33 maps): the harness's worker timeout is 60 ms only where a silent
  worker must run it out, 30 s where every worker answers; section 7's manual worker gets 1.5 s (its pause stays twice
  the timeout, 3 s). The silent paths keep their 60 ms and 40 ms, and 28/n's count still asserts one timed-out warning.
  Under the starver (20 of every 400 ms) the old form crashed twice on an uncaught "Wreck worker timed out" (the manual
  worker's 200 ms, run out by a stretched first wait), and the new one passes twice (62 s, 66 s).
- The regen's GPU holds are renders (33/n; Main 2026-12-03): tank-regen-changed's runGpuStep and its GPU check named no
  lockClass, so they defaulted to timing, which is exclusive: a lane's --ids regen waited behind any whole-fleet regen
  hold and FIFO-blocked the render queue behind it (it idled render slot 1 behind integ's regen). Its GPU steps
  (centering, icons, the geometry gate) draw deterministic stills and measure silhouettes, voxels and rasters; none
  reads a clock (presentation-centering, genIcons and geometry-gate checked). Both holds now name 'render'
  (GPU_STEP_LOCK_CLASS); a future GPU step that measures time takes its own timing hold. tools/changed-ids.mjs is
  unchanged by the edit (no step re-keyed); chain, fleet-partition, rowsReadStop, timing-gate, chain-lifecycle and
  typecheck pass.
- Capture holds name their class (34/n; Main 2026-12-03): tools/capture-class-census.mjs lists every runInCaptureHold,
  withCaptureHold, runWarmHold and openCaptureHold call whose arguments name no `lockClass` (the default is exclusive
  timing); tools/capture-class-census.json holds the 84 such calls in 82 files found today, and only shrinks, so a new
  unnamed holder fails (CC1-CC3). Classing all 84 is an audit of its own (each tool's measures read), left as the
  ledger's to shrink. Planted: an unnamed call of each hold is found and a named one is not; a new, a grown and a named
  file are caught; the regen's two old holds are found, and the regen at 6e050035da run against the census fails it.
  Its receipt joins docs/TEST-AUDIT.md's rows at the integrator's next write.
- The census reads the difference-form deadline loop (35/n; Main's (a)): `while (Date.now() - started <= limit)` with a
  test inside is K2, as `while (Date.now() < end)` was; core at load 85 had shown cpu-burners' goneWithin, this form,
  going red unseen. Planted in CE1: the old detector misses the snippet. It finds 7 more waits, all real (each ends
  quietly and the assert after it judges): cpu-burners, hostKernelsFetch's within, hostStopRace's and hostHeadroom's
  welcome waits, matchHostCore's ready wait and until (owed), and two in replay-ui-flow.browser (kept with its row).
  The ledger is 47 (19 owed).
- cpu-burners' goneWithin (36/n; Main's (b)): the wait for the burners to go is `holdsWithin` on the time had, and the
  wall it took is still reported. Planted under the starver (10 of every 1000 ms): the old form fails ("the helper's
  burners outlived their parent's SIGKILL by 1.5 s"), the new one passes. Quiet: 0-43 ms.
- The quiet waits 35/n found in src/mp (37/n): hostKernelsFetch's `within`, matchHostCore's ready wait and `until`, and
  hostStopRace's and hostHeadroom's waits for a welcome or the match end quietly and let the assert after them judge:
  each is `holdsWithin` (the two helpers still answer true or false). All four pass quiet with typecheck. Under the
  starver (10 of every 1000 ms) hostStopRace's old form also passed (185 s), so no planted failure reproduces on these;
  the class control stays W2's. The ledger is 42 (14 owed, all manual-suite K3s).
- The runner arms before it spawns (38/n; Main's (c)): core at load 85 had selftest-process-groups fail "SIGTERM: the
  runner reports the interruption (143)" with empty output. runSelftestFile spawned the receipt and only then armed its
  signal handlers; a receipt can say it exists (its pids) at once, and a runner descheduled between the two lines died of
  the signal's default action, silent. The handlers are now armed before the spawn; a signal that comes before the child
  exists is forwarded the moment it does, and a spawn that throws disarms them. Receipt (deterministic, in
  selftest-process-groups): a runner signalled in the same turn as its spawn still reports 143. Planted twice: a
  stand-in runner armed after its spawn dies of the signal, silent; and the old runSelftestFile under the same signal
  fails the receipt with empty output. run-selftests, selftest-cpu-pool, selftest-cache, selftest-scans and typecheck pass.
- battleRestartReset's page stand-in (40/n; Main's (2)): section 5's `globalThis.document` stub carries no-op
  add/removeEventListener and `hidden: false`, so the presentation's paint work, still yielding under load when it
  appears (core at load 58-131 on 54076229e7), finds a page it can listen on. Passes quiet; under the starver (20 of
  every 400 ms) both forms passed twice, so the load race does not reproduce at that duty and no planted failure of the
  old form is claimed. The product half (Main's (1), frameScheduler's cleanup tolerant of a listener-less document, its
  planted control proven: the old cleanup reports "removeEventListener is not a function" in place of the setup's own
  error) is held: src/engine/frameScheduler.ts sits in the world steps' key, and the edit re-keys wreckPlan, collision,
  trenches and deployObjectives on all 33 maps (tools/changed-ids.mjs); the patch is saved for Main's call.
- frameScheduler's cleanup tolerates a listener-less document (39/n, committed after 40/n; Main's (1), routed to 282's
  --all regen): waitForPaintOpportunity's cleanup, which also runs from its setup's catch, removes the visibility
  listener only when the document has removeEventListener, so the setup's own error surfaces. Receipt in
  frameScheduler.selftest: a document with no listener methods makes the wait reject with "addEventListener is not a
  function". Planted: the old cleanup fails it, reporting "paintDocument?.removeEventListener is not a function" in
  place of the first error. It RE-KEYS the world steps on all 33 maps (frameScheduler.ts is in their key: wreckPlan,
  collision, trenches, deployObjectives), which 282's whole-fleet --all regen carries. frameScheduler,
  battleRestartReset, terrainWetLayer, worldBuildCoordinator, driver-boundaries, the other importers and typecheck pass.
- chain.selftest's planted parts race writes whole (41/n; Main's go): core at load 108 on 2fa11e641a failed P3 on a
  torn read. The fixture's COT_FIXTURE_PARTS_RACE mutant wrote the shared fills table with a plain write, the other
  part's JSON.parse read it half-done and died, and the chain failed "fills failed (exit 1)" in place of the race it
  plants. The mutant now writes the table to its own part directory and renames it into place, so the planted race is
  the write the chain names, never a torn read. (A temp name built from process.pid added a dynamic site the input
  analysis cannot resolve, and fills then ran every id: "ran *". The part directory is a site the fixture already has.)
  Planted with the mechanism alone under the starver (20 of every 100 ms): a reader parsing a table rewritten 400 times
  saw 21 torn reads in 1063 with plain writes and none in 961 with temp-and-rename
  (~/cot-lanes/arch-governance/r38/torn-read-plant.mjs). chain.selftest passes (144 s).
- priority-yield counts a free render slot (42/n; Main 2026-12-03): site50-finals' --keep-place yield waited 39 min for
  nothing. priority-yield read the capture lock as free only when its directory was gone, and a render group's
  directory stands while any member holds: integ's 98-minute regen held slot 0, slot 1 sat idle, the queue was empty.
  A held lock with a render slot free and no ticket waiting now counts as free (capture-lock's new renderSlotFree: the
  path free, or a render group with a slot free; an exclusive hold has none), under the free-lock minute an empty lock
  gets. Receipt in priority-yield.selftest on its fake clock: a long slot-0 hold with a slot free and nobody queued goes
  on after the minute; controls: the slots full, or a ticket waiting, wait on to the 10-minute stop. Planted: the old
  rule fails it. On a real lock renderSlotFree reads a free path and one render member as a free slot, two members or a
  timing hold as none. changed-ids is unchanged; the capture-lock receipts and typecheck pass.
- The ratchet on 42/n (43/n): core on d9b6f75b3e found 42/n had grown capture-lock.mjs (over 1,500 lines) by 7
  unrecorded lines. renderSlotFree folds to a doc line and a one-line function (+2), recorded as a bump with its reason.
