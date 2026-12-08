// The changed-only step table: the single declaration the resolver (tools/changed-ids.mjs), the chain
// (tools/tank-regen-changed.mjs), the parity check and the selftests read. First-party tooling: Kevin B. Liu.
//
// A step is one fleet generator. Each declares its tool, its canonical flags (part of its key: a flag edit marks every
// id), how to run it on the whole fleet, on some ids and as a check, the per-id tables it writes and the files it writes
// whole. Nothing here is inferred at run time except the import graph; a tool's dynamic reads (directory reads, child
// processes, computed imports) must be declared below and pinned to the exact call sites that make them, or the
// resolver runs that step on every id.

import { browserIdChunks } from '../browser-id-chunks.mjs';
import { ICONS_PAGE_PUBLIC } from '../icons-page-public.mjs';
import { GATE_PAGE_PUBLIC } from '../gate-page-public.mjs';
import { ICONS_PAGE_CATALOG_KEYS } from '../page-catalog-keys.mjs';

/**
 * The i18n string catalogs (267): a step that declares `catalogKeys` keys those keys' values in each catalog it reaches,
 * instead of the catalogs' bytes. (279) Every `src/ui/i18nCatalog.<locale>.json`, by its name: 267 listed the two
 * catalogs it had, and the five locales 274 added (de, es, ja, pt-BR, ru) were keyed whole, so any string edit marked
 * centering and icons on every id. A new locale's catalog is one by its name, with no list to keep.
 */
export const isCatalogFile = (path) => /^src\/ui\/i18nCatalog\.[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,4})?\.json$/.test(path);

/** The fleet's entry modules. Tools reach every builder through these. */
export const FLEET_ENTRIES = Object.freeze([
  'src/vehicles/tankFactory.ts',
  'src/vehicles/fleetFactory.ts',
  'src/vehicles/specs.ts',
  'src/vehicles/fleetRegistration.ts',
]);

/** Files whose imports of a group entry module register that group's builders (eager and demand-loaded). Any other
 *  import of a group module pulls it into the shared core, so it marks every id. */
export const LOADER_FILES = Object.freeze([
  'src/vehicles/tankFactory.ts',
  'src/vehicles/fleetFactory.ts',
  'src/vehicles/profiledProcedurals.ts',
]);

/** fleetFactory.ts holds GROUP_LOADERS: group name -> the modules that build that group's ids. */
export const GROUP_LOADERS_FILE = 'src/vehicles/fleetFactory.ts';

/**
 * Per-id tables. `module` tables are read by importing the file(s) and taking `exportName`; `json` tables by parsing
 * the file and following `path`; `jsonRow` tables hold one id's row per file, the file named <id>.json (266: the tank
 * asset manifest, tools/tank-assets-store.mjs). A row is the stable JSON of one id's entry ("absent" when it has none).
 * `idsOnly` (267): only the files named for a roster id are rows; the directory's other files belong to other tools.
 * `inputField` (267): the field of an id's row naming a file the step writing the table reads for that id, as
 * { path, sha256 } (path as a page fetches it, under public/): keyed per id by tools/changed-only/fingerprint.mjs, from
 * the file when it is in this checkout, else from the recorded sha256.
 * `canonical` (267): a ledger whose order means nothing, read by a step per id (its rowReads) instead of whole: each row
 * is hashed as canonical JSON (keys sorted), and its frame (the fields beside the rows: a tolerance) is keyed whole into
 * each reading step's tool key, canonically too, so re-serializing or reordering the file moves no key.
 * `rowReadsOnly` (arch-30): a table the fleet's build reaches that keys only the steps naming it in their rowReads, as
 * SPEC_COMBAT does (BALANCE). Without it every step that builds a tank keys each id's row of every table the fleet
 * reaches. Prove it with tools/changed-only/rows-trace.mjs --rows=<table>: every float in the table moved, and a step
 * whose rows follow without naming the table fails.
 */
export const TABLES = Object.freeze({
  auxiliaryInventory: { kind: 'module', files: ['src/vehicles/auxiliaryInventory.generated.ts'], exportName: 'AUXILIARY_INVENTORY' },
  auxiliaryRoofGuns: { kind: 'module', files: ['src/vehicles/auxiliaryRoofGuns.generated.ts'], exportName: 'AUXILIARY_ROOF_GUNS' },
  inertDrawnWeapons: { kind: 'module', files: ['src/vehicles/inertDrawnWeapons.generated.ts'], exportName: 'INERT_DRAWN_WEAPONS' },
  decorInStationArcs: { kind: 'module', files: ['src/vehicles/decorInStationArcs.generated.ts'], exportName: 'DECOR_IN_STATION_ARCS' },
  garageAuxiliarySummary: { kind: 'module', files: ['src/ui/garageAuxiliarySummary.generated.ts'], exportName: 'GARAGE_AUXILIARY_SUMMARY' },
  interiorFills: { kind: 'module', files: ['src/vehicles/interiorFillGroups/*.generated.ts'], exportName: 'INTERIOR_FILLS' },
  movingClearanceAir: { kind: 'json', files: ['docs/geometry-gate/moving-clearance-air.json'], path: ['tanks'] },
  missionAttachmentSeats: { kind: 'module', files: ['src/sim/missionAttachmentSeats.generated.ts'], exportName: 'MISSION_ATTACHMENT_SEATS' },
  missionDockSeats: { kind: 'module', files: ['src/sim/missionDockSeats.generated.ts'], exportName: 'MISSION_DOCK_SEATS' },
  spareTrackLedger: { kind: 'json', files: ['docs/geometry-gate/spare-track.json'], path: ['rows'] },
  spareTrackSeatPlan: { kind: 'module', files: ['src/vehicles/spareTrackSeatPlan.ts'], exportName: 'SPARE_TRACK_SEAT_PLAN' },
  combatAnatomy: { kind: 'module', files: ['src/vehicles/combatAnatomyGroups/*.generated.ts'], exportName: 'COMBAT_ANATOMY_CALIBRATIONS' },
  // 281: the crew and module seats, their own table (tools/gen-crew-seats.mjs). The fleet's build reaches them
  // (combatAnatomyCalibration(id) joins them), yet only the steps naming them key them (rowReadsOnly): the seat trace
  // (rows-trace --rows=crewSeats) holds every other step's rows still under moved seats
  crewSeats: { kind: 'module', files: ['src/vehicles/crewSeatGroups/*.generated.ts'], exportName: 'CREW_SEATS', rowReadsOnly: true },
  markingSeats: { kind: 'module', files: ['src/vehicles/vehicleMarkingSeatGroups/*.generated.ts'], exportName: 'VEHICLE_MARKING_SEATS' },
  geometryLedger: { kind: 'json', files: ['docs/references/fleet-geometry-ledger.json'], path: ['tanks'] },
  presentationAnchors: { kind: 'module', files: ['src/vehicles/presentationAnchors.generated.ts'], exportName: 'TANK_PRESENTATION_ANCHORS' },
  presentationProjections: { kind: 'module', files: ['src/vehicles/presentationAnchors.generated.ts'], exportName: 'TANK_PRESENTATION_PROJECTIONS' },
  tankAssets: { kind: 'jsonRow', files: ['public/icons/tank-assets/tanks/*.json'] },
  gunJunction: { kind: 'json', files: ['docs/geometry-gate/gun-junction.json'], path: ['tanks'] },
  // arch-23 (T-gen-1): the shrink-only roof-pocket ledger, one row per id bound to its fleet-ledger digests
  roofPockets: { kind: 'json', files: ['docs/geometry-gate/roof-pockets.json'], path: ['tanks'] },
  // arch-34 (T-gen-4): the option sets each tank's build reads for the riding-parts worker's prefetch, one row a tank
  ridingParts: { kind: 'module', files: ['src/vehicles/ridingPartsManifest.generated.ts'], exportName: 'RIDING_PARTS_BY_SPEC' },
  // 267: the sim-floor ledger the anatomy step checks each id against (tools/anatomy-floor-ledger.mjs); keyed per id
  simFloors: { kind: 'json', files: ['docs/geometry-gate/sim-floors.json'], path: ['rows'], canonical: true },
  // 267: the geometry gate's records, one per measured id beside the other steps' ledgers; each names its oracle
  geometryGate: { kind: 'jsonRow', files: ['docs/geometry-gate/*.json'], idsOnly: true, inputField: 'oracle' },
});

/** Index and loader maps that import every shard of a table. Their bytes depend only on which shards exist, so they
 *  count as shared core: a change marks every id (and the roster rule already covers a new or retired group). */
export const AGGREGATES = Object.freeze([
  'src/vehicles/combatAnatomyCalibrations.ts',
  'src/vehicles/combatAnatomyLoaders.generated.ts',
  'src/vehicles/crewSeats.generated.ts',
  'src/vehicles/crewSeatLoaders.generated.ts',
  'src/vehicles/vehicleMarkingSeats.generated.ts',
  'src/vehicles/vehicleMarkingSeatLoaders.generated.ts',
  'src/vehicles/interiorFillLoaders.generated.ts',
]);

/**
 * Dynamic reads, per file: what the file's directory reads, child processes and computed imports touch beyond its
 * static imports, and the pin (sha256/16 of the normalised call sites, tools/changed-only/graph.mjs dynamicSites) the
 * declaration was reviewed against. A changed call site breaks the pin, and every step that reaches the file runs on
 * every id until the declaration is reviewed and re-pinned (tools/changed-only/fleet-partition.selftest.mjs prints the
 * new pin). `reads` globs are hashed into the reaching step's key. `modeOnly` names paths the file reads only in modes the
 * chain never runs (a --check audit): the edge to them is dropped. `covered` names paths the file reads that the fleet keys
 * already cover (with the reason beside it): the edge to them is dropped from the step's own key. `verdictOnly` globs
 * name files the tool reads in the chain's mode whose contents reach only its verdicts (printed problems), never a
 * written row: not keyed; the runtime read trace (tools/changed-only/trace-check.mjs) accepts them. `namesOnly` globs
 * name paths the file only names, never reads (route strings, URLs): the edge to them is dropped (266). `scheduleOnly`
 * names modules the file loads whose values decide only how the work is scheduled (ids per browser), never what a run
 * writes: the edge to them is dropped, and the read trace accepts the load (266).
 */
export const DECLARED_DYNAMIC = Object.freeze({
  'tools/vehicle-controls-inventory.mjs': {
    pin: 'be5322b0ec07460b',
    reads: [],
    note: 'reads its own five generated files (the --ids merge and --check; 275: whether the decor table exists before a scoped run; host-fleet-bytes-278: a scoped run imports the compact inventory back through its decoder)',
  },
  'tools/barak-rear-bay-fill-policy.mjs': {
    pin: '4fd2707a1d932bbd',
    reads: [],
    note: 'reads BARAK_SOURCE_CONFIGURATION.source.path, the literal public/models/community-candidates/merkava4_barak_x_source.glb in tools/barak-source-openings.mjs, which the fills key already holds as a named input (and checks its sha256)',
  },
  'tools/moving-clearance-air.mjs': {
    pin: '8bfcaa7c14405742',
    reads: [],
    note: 'reads and merges the clearance record it is given: the fills step\'s own docs/geometry-gate/moving-clearance-air.json (or a part\'s scratch copy)',
  },
  'tools/gen-mission-attachment-seats.mjs': {
    pin: '4db346525b73f24e',
    reads: [],
    note: 'reads a --hints file only when the flag is passed; the chain refuses --hints in step flags (its contents would not be keyed)',
  },
  'tools/fleet-geometry-digest.mjs': {
    pin: 'e82a768b0c8ebc28',
    reads: [],
    note: 'reads the ledger step\'s own docs/references/fleet-geometry-ledger.json (partial updates, comparisons)',
  },
  'tools/gen-interior-fills.mjs': {
    pin: '7ad1c72d6da8aede',
    reads: [],
    note: 'readdirSync/import of its own interiorFillGroups shards (the --ids merge and stale-family moves) and of the chain\'s own --merge-from parts (records this step measured with the same flags); git rev-parse/show and the data: import run only with --uniform-from, which the chain never passes',
  },
  'tools/mission-dock-seats.mjs': {
    pin: '216ec533c50b350d',
    reads: [],
    note: 'the computed import and the reads run only when the file is executed as a CLI (they read the seats generator\'s own outputs); the generator imports it as a library',
  },
  'tools/spare-track-placement-check.mjs': {
    // 229 re-pin: the new site is --rekey's read of the ledger (the step's own output); the chain never runs --rekey.
    pin: '28903754d573a67d',
    importHelper: 'imp',
    reads: [],
    // The run classifier reads the source lines of the stack frames that built each id's parts (src/<frame file>): code
    // the id's own build ran, so already in its builder key (core and its spec chain's groups). The lint reads
    // src/vehicles/profiles/*.ts and changes only --check/--gate verdicts, never an --update output.
    covered: ['src', 'src/vehicles', 'src/vehicles/profiles'],
    // What the lint reads (every profile, sourceLint): its findings go to the problems list only, never to the ledger
    // rows or the seat plan (tools/changed-only/trace-check.mjs accepts these reads as verdict-only).
    verdictOnly: ['src/vehicles/profiles/*.ts'],
    note: 'imp(<literal>) imports repository modules (followed as edges); node_modules imports are covered by the lockfiles; src source-line reads are covered (see covered)',
  },
  'tools/gen-combat-anatomy.mjs': {
    pin: 'd59d402d211d9b75',
    reads: [],
    note: 'readdirSync and reads of its own combatAnatomyGroups directory and index (stale shards, --check); 268: '
      + '--check --jobs spawns itself on --ids parts of the same tree (reads nothing new)',
  },
  'tools/gen-crew-seats.mjs': {
    pin: 'd59d402d211d9b75',
    reads: [],
    note: 'readdirSync of its own crewSeatGroups directory (stale shards); --check --jobs spawns itself on --ids parts of the same tree (reads nothing new)',
  },
  // 282 (seat-search-279): a part's journal (gen-crew-seats). Undeclared, it keyed crewSeats on every id for any edit
  // (balance-keys: a combat lever on one id marked crewSeats on all 316).
  'tools/changed-only/part-journal.mjs': {
    pin: '58d17a234f8b2008',
    reads: [],
    note: 'reads and appends rows.jsonl in the part\'s own --out-dir; a journal already there is taken only under the generator\'s --resume, which no chain step passes (part-journal.selftest.mjs), and throws otherwise, so a chain part reads nothing the key misses',
  },
  // 268: the parallel parts of a step (the chain's --jobs)
  'tools/changed-only/parts.mjs': {
    pin: 'bb0efc46ca9f9553',
    reads: [],
    note: 'readPartRows reads the --merge-from part directories the chain passes (rows this step\'s own parts measured with the same flags and tree); sharedDigests, which the chain alone calls, reads the step\'s own outputs around its parts',
  },
  'tools/gen-vehicle-marking-seats.mjs': {
    pin: '435bca1cb685e50d',
    reads: [],
    note: 'readdirSync and reads of its own vehicleMarkingSeatGroups directory and index (stale shards, --check)',
  },
  'tools/presentation-centering.mjs': {
    // 229 re-pin (R4c): the Vite server comes from toolServerOptions (127.0.0.1, strictPort false); the page origin
    // from boundOrigin and its first load from loadReadyPage (tools/tool-page-load.mjs): where it serves, never what.
    // 266 re-pin: --sync-assets reads the manifest through tools/tank-assets-store.mjs instead of one JSON file.
    // 266 re-pin: under --update the server serves only the public directories tools/icons-page-public.mjs names.
    pin: 'fd2a6ec92b5b7c3f',
    reads: [],
    // public/icons is read only by --check (the exported-icon audit) and --sync-assets; the chain runs --update, which
    // renders live builds and writes the anchors file alone.
    modeOnly: ['public/icons'],
    note: 'a Vite dev server (configFile false) over the repository root serves tools/icons-page.html to Chrome; under --update the page loads only the public directories tools/icons-page-public.mjs names (the step\'s declared reads; any other public file is refused and fails the run); file reads are its own anchors file, and public/icons only under --check/--sync-assets (the chain runs --update)',
  },
  'tools/genIcons.mjs': {
    // 229 re-pin (R4c): the Vite server comes from toolServerOptions (127.0.0.1, strictPort false); the page origin
    // from boundOrigin and its first load from loadReadyPage (tools/tool-page-load.mjs): where it serves, never what.
    // 264 re-pin: 253 (bfb7e709e2) hashes the technical diagrams' label sidecar it has just written (technicalLabelsRecord):
    // its own output in outDir, like the images.
    // 266 re-pin: the manifest is a row file per tank, read and written through tools/tank-assets-store.mjs (declared
    // below); genIcons' own remaining reads are the images and sidecars it has just written.
    // 266 re-pin: the server serves only the public directories tools/icons-page-public.mjs names.
    pin: 'feb59bcc894b093e',
    reads: [],
    note: 'a Vite dev server (configFile false) over the repository root serves tools/icons-page.html to Chrome; the page loads only the public directories tools/icons-page-public.mjs names (the step\'s declared reads; any other public file is refused and fails the run); file reads are its own manifest (through tools/tank-assets-store.mjs), images and technical-label sidecars',
  },
  'tools/tank-assets-store.mjs': {
    // 266: the per-tank asset manifest. It names no repository path: every read and listing is under the icons
    // directory its caller passes, which is genIcons' own output in the icons step and presentation-centering's
    // --sync-assets input (a mode the chain never runs).
    pin: '011ee8c31cb47e59',
    reads: [],
    note: 'lists and reads <icons>/tank-assets/ (index.json, tanks/<id>.json) for the caller\'s icons directory: the icons step\'s own output; centering reaches it only under --sync-assets',
  },
  // 229: genIcons passes each published picture through the optional local master filter (owner attribution, 228).
  'tools/media-r5/master-filter.mjs': {
    pin: '9cc38542568f79c4',
    reads: [],
    // Not keyed: the filter is a machine-local executable (COT_MASTER_FILTER, read by name, or the untracked
    // shots/media-r5/master-filter) that rewrites the published images. Their bytes are the icons step's GPU output,
    // which is never an input key (rendered bytes differ across GPUs and drivers); keying a file most worktrees lack
    // would mark every id in every lane that has none (229, critic r2).
    note: 'an optional machine-local post-process of the published images (GPU output bytes, never keyed)',
  },
  // 274: master-filter.mjs imports SHOTS from here. Its folders are join(SHOTS, '<name>') under shots/media-r5, the media
  // lane's gitignored scratch; the graph resolves the bare segment against this file's directory, and tools/media-r5/motion
  // (tracked motion scripts no icons run reads) put every brand motion edit into the icons key (273.1: all 311 ids).
  'tools/media-r5/paths.mjs': {
    pin: 'e3b0c44298fc1c14',
    reads: [],
    namesOnly: ['tools/media-r5/motion', 'tools/media-r5/kit', 'tools/media-r5/final', 'tools/media-r5/features'],
    note: 'names shots/media-r5 folders (SHOTS, FINAL, MOTION, KIT, the survey dumps); it reads none, and none is under tools/media-r5',
  },

  'tools/gun-junction-census.mjs': {
    pin: '63939167b6ebdff6',
    reads: [],
    // the fleet ledger is read at each measured id's row: keyed per id by the step's rowReads, never whole
    covered: ['docs/references/fleet-geometry-ledger.json'],
    note: 'reads its own ledger (the step\'s output, to keep the other ids\' rows) and each measured id\'s fleet-ledger row, keyed per id by the step\'s rowReads (geometryLedger)',
  },
  // (arch-26) the deployObjectives world step
  'tools/deploy-objectives-bake.mjs': {
    pin: 'ab9f41e398b719ab',
    reads: [],
    note: 'reads its own output (public/minimaps/objectives.json) to merge a --maps run and to compare under --check: a world output, never an input',
  },
  'server/collisionManifestLoader.ts': {
    pin: 'bc4646191365756f',
    reads: [],
    covered: ['server/world-collision-manifests'],
    note: 'reads each map\'s collision shard and the index: the collision and trench steps\' outputs, moved only by what a world step keys per map (its config, the world core, the fleet, its wreck donors); a change to the collision tool alone does not re-key a reader',
  },
  // arch-23 (T-gen-1): the roofPockets step's census, as gun-junction-census above
  'tools/riding-parts-manifest.mjs': {
    pin: 'bf962a40a0f75613',
    reads: [],
    note: 'reads its own manifest (the step\'s output) under --check, to compare; every other row it keeps is the step\'s own',
  },
  'tools/roof-pocket-census.mjs': {
    pin: '9d874a6546bc952e',
    reads: [],
    // the fleet ledger is read at each measured id's row: keyed per id by the step's rowReads, never whole
    covered: ['docs/references/fleet-geometry-ledger.json'],
    // the ledger's `generator` field names the command that wrote it, a string, not a file
    namesOnly: ['tools/roof-pocket-census.mjs --ledger'],
    note: 'reads its own ledger (the step\'s output, to keep the other ids\' rows and the settings) and each measured id\'s fleet-ledger row, keyed per id by the step\'s rowReads (geometryLedger); --jobs spawns itself on id chunks and reads their --json under tmpdir',
  },
  // 229 (guards): gen-combat-anatomy checks each measured tank against the sim-floor ledger.
  'tools/anatomy-floor-ledger.mjs': {
    pin: '6d4a299856dae1bf',
    reads: [],
    // the floor ledger decides whether a regen passes (a drift exits 3 after the rows are written), never what the
    // generated anatomy rows hold; its accepts carry their own reason trail
    verdictOnly: ['docs/geometry-gate/sim-floors.json'],
    // 267: keyed per id by the anatomy step's rowReads (TABLES simFloors, canonical) and its frame, never by its bytes
    // (the 266 Brazil merge reordered rows and re-ran anatomy on all 276 ids for identical content)
    covered: ['docs/geometry-gate/sim-floors.json'],
    note: 'reads the anatomy step\'s own outputs (src/vehicles/combatAnatomyCalibrations.ts and its combatAnatomyGroups files, as data) and the sim-floor ledger (verdict only); writes the ledger\'s rows for new and retired tanks',
  },
  'tools/fleet-geometry-ledger.mjs': {
    pin: '1c72be85b54a8dbf',
    reads: [],
    note: 'spawns itself (--worker) for --jobs shards; the shards run this same closure',
  },
  // 264: the browser steps (centering, icons) launch through the guarded launcher (eee1c02179, 259) and queue on the
  // machine's capture lock; neither reads a repository input.
  'tools/browser-launch.mjs': {
    pin: '87d9d82caf048471',
    reads: [],
    // 266: the capture lock it imports (to release a killed browser's holds) only schedules, so a lock edit re-runs no
    // step (tools/capture-lock.mjs's own declaration)
    scheduleOnly: ['tools/capture-lock.mjs'],
    note: 'runs ps over the launched browser\'s process tree for its memory watchdog: process state, never a file a step keys',
  },
  'tools/capture-lock.mjs': {
    // 266 re-pin: release priority reads the queue's tickets to name a release ticket and to see one waiting (scheduling)
    // 2026-11-04 re-pin (sm-fix tools-chains, audit S4): the owned lock directory and its tomb, the session mutex and its
    // pid file, a holder's ppid walk and start time, the place stamps: lock state and process state (scheduling)
    // 2026-11-26 re-pin (practice audit 10): --status reads the hold log at ~/Library/Logs and the pre-audit /tmp one (the meter)
    pin: '2096e831c1f16754',
    reads: [],
    note: 'reads and writes the machine-wide /tmp/cot-shots.lock and queue (owner, tickets) and the hold log (~/Library/Logs/cot-shots.log), and runs ps on their holders: scheduling only, never what a step writes',
  },
  // World steps (WORLD_STEPS).
  'tools/capture-world-collision-manifests.mjs': {
    pin: '5ab42aa148cd82b8',
    reads: [],
    note: 'agent-browser runs only in the session capture mode (the chain runs --node); the reads are its own outputs: the index (a variant run keeps the other maps\' entries) and committed shards (--check)',
  },
  'tools/worldCollisionManifestFiles.mjs': {
    pin: '1ff7a5e33e9ec5ca',
    reads: [],
    note: 'reads its own outputs: the index and the sibling shards\' checksums before a partial capture rewrites the index',
  },
  'tools/headlessWorldCollision.mjs': {
    pin: '583b288273f86e49',
    reads: ['src/world/props-models.bin.gz'],
    note: 'serves the file: URL the props model store fetches (src/world/props-models.bin.gz) from disk',
  },
  'src/world/propsModelStore.ts': {
    pin: '02080ee9df202934',
    reads: ['src/world/props-models.bin.gz'],
    note: 'fetches new URL(\'./props-models.bin.gz\', import.meta.url)',
  },
  // 266: the cap table splits a GPU step's ids into browsers; every id renders the same in any chunk (centering --update
  // chunked and unchunked: byte for byte), so a re-measured cap re-runs no step.
  'tools/browser-id-chunks.mjs': {
    pin: 'e3b0c44298fc1c14',
    reads: [],
    scheduleOnly: ['tools/browser-id-caps.mjs'],
    note: 'loads tools/browser-launch.mjs (keyed: its launch flags reach the renders) when a chunk launches; the caps only place browser boundaries',
  },
  // 267: the gate step (tools/geometry-gate.mjs). Its oracles are per-id inputs: each record names its oracle's path and
  // sha256 (TABLES geometryGate `inputField`), so the step keys that file per id, and its server serves only the selected
  // ids' registered oracles beside GATE_PAGE_PUBLIC.
  'tools/geometry-gate.mjs': {
    // 267 re-pin (reviewed): the new sites hash the selected ids' oracles against tools/oracle-pins.mjs (a static
    // import, keyed with the tool), remove the records of ids outside the roster (its own outputs, docs/geometry-gate)
    // and write --registry's file only when asked (the chain never passes it)
    pin: 'f19648a47bd64da9',
    reads: [],
    // public/: the oracles' presence and bytes for the ids it measures (keyed per id by the geometryGate.oracle rows) and
    // the files its server serves (the step's reads); docs/geometry-gate: its own records, raw-source comparisons and
    // ledger (the step's outputs), never another step's ledger in that directory
    covered: ['public', 'docs/geometry-gate'],
    note: 'hashes the selected ids\' oracles under public/; reads, merges and prunes its own ledger and records',
  },
  'tools/reference-glb-loader.ts': {
    pin: 'a01ac8eed52735e6',
    reads: [],
    note: 'a page module: fetches the id\'s registered oracle (cfg.path), keyed per id by its record (geometryGate.oracle), and a graft\'s source (cfg.graft.path), whose bytes the page refuses unless they hash to its certificate in source-world-registration.mjs (a keyed tool input)',
  },
  'tools/source-world-registration.mjs': {
    pin: '02080ee9df202934',
    reads: [],
    note: 'a page module: hashLocalOracle fetches the id\'s own oracle to check its certified sha256, keyed per id by its record',
  },
  'tools/isolated-capture-browser.mjs': {
    pin: 'e3b0c44298fc1c14',
    reads: [],
    // 2026-11-04 (sm-fix tools-chains, audit S4): the capture hold it takes (withCaptureHold: refresh, signals, the
    // release after the browser) only schedules; its own prepare starts this server, so the hold's Vite child never runs
    scheduleOnly: ['tools/capture-hold.mjs'],
    note: 'starts the Vite server and guarded browser the gate measures in and removes its own temporary Vite cache: process state and a scratch directory, never a file the step keys',
  },
  // 266: the GPU tools' server guard. It stats a requested path only to tell a public file from a module, and refuses
  // (403) a public file outside its page's list; every file it serves lies under the step's declared reads.
  'tools/served-public.mjs': {
    pin: 'ad3c9886d1a8cabe',
    reads: [],
    // 267: '/public/' is the URL prefix Vite serves a public file under by its repository path: a name, never a read
    namesOnly: ['public'],
    note: 'statSync of the path a request names, to find a public file outside the page\'s list; it reads no file contents',
  },
  'tools/map-probe-runtime.mjs': {
    pin: 'ae2caa4c871631f4',
    reads: [],
    // The world steps import it for isMainModule (wreck-bake-plan) and behind --headless (collision); neither runs its
    // dev server, browser or git call. 266: nor its browser launcher, whose edge pulled browser-launch.mjs and
    // capture-lock.mjs into every map's key, so a lock or guard edit re-ran the world steps on all of them.
    modeOnly: ['index.html', 'tools/browser-launch.mjs'],
    note: 'the Vite server, Chrome and git rev-parse run only in withMapProbeSession (--headless captures); the chain runs --node',
  },
  // 266: the public route table names every page (index.html, 404.html, home.html, ...) as a route string. It has no file
  // access and reads none of them, yet the mention put the pages into the wreckPlan, collision, trenches, centering and
  // icons keys, so a document-head edit re-ran them on every map and id. A step that serves or reads a page names it in
  // its own closure, which stays keyed.
  'src/ui/localeRouting.ts': {
    pin: 'e3b0c44298fc1c14',
    reads: [],
    namesOnly: ['*.html'],
    note: 'route strings for the public pages; no file access, so it reads none of them',
  },
  'tools/viteI18nStudioCatalog.ts': {
    pin: '525a21e40aa0d260',
    reads: [],
    // 230 (foliage-shadow-sites-228): map-probe-runtime's probe server loads this Vite plugin; the world steps import
    // map-probe-runtime only for isMainModule and --headless, and run no dev server (its modeOnly above). 266: nor does
    // the catalog path's template (src/ui/i18nCatalog.${locale}.json) key the whole of src/ui: every UI edit re-ran the
    // world steps on every map; its key modules stay keyed as imports.
    modeOnly: ['src/ui'],
    note: 'a Vite plugin: reads src/ui/i18nCatalog.<locale>.json only when a dev server serves virtual:cot-i18n-studio/<locale>; the chain runs no dev server',
  },
  // 264: battle-spikes-253 (85d330ad12, 254) reads a sourced texture's file back from the HTTP cache to decode it off the
  // main thread; the world steps reach the module through the map graph.
  'src/world/sourcedTextureCompositionClient.ts': {
    pin: 'be3b9096d168902a',
    reads: [],
    note: 'browser only: fetches an <img> the page has already loaded (force-cache) to decode its bitmap; the Node world steps load no source image, and texture pixels never reach a wreck plan row or a collision shard',
  },
  'tools/wreck-bake-plan.mjs': {
    pin: 'e50c081c9bc3c728',
    reads: [],
    note: 'spawns itself (--record) per tier: the children run this same closure; reads its own outputs (the plan, and the wreck facts modules and their index: wreck-bake-after-reveal-278) to keep the other maps\' rows and for --check',
  },
});

/**
 * Shader text (274, tools/changed-only/shader-text.mjs): GLSL constants a fleet module splices into a program inside a
 * material's compile hook. Node compiles no program, so the CPU and world keys hash each file with these declarations
 * masked; the GPU steps, whose page compiles them, key the file's bytes. The checker proves each constant is private text
 * named only inside an `onBeforeCompile` hook body (or another declared constant); a constant that fails keeps the whole
 * file keyed by its bytes, as before (fingerprint.mjs partition.shaderText names why), and fleet-partition.selftest.mjs
 * fails until it is reviewed. tools/changed-only/closure-trace.mjs --shaders moves the text at run time: no ledger digest
 * may follow it. 274.0: an armour-paint GLSL edit marked every step on all 311 ids and every map.
 * (279) A file may also declare marked regions (`regions`), splices in named hooks (`hooks`) and define-copy lists a
 * region adds switches to (`switchLists`): shader-text.mjs says what each may hold, and fingerprint.mjs proves no CPU or
 * world code names a switch they set. 277: the rubber tile's switch, splice and define keyed every step on every id.
 */
export const SHADER_TEXT = Object.freeze({
  'src/vehicles/materials.ts': {
    consts: Object.freeze(['BURN_COMMON_GLSL', 'BURN_DIFFUSE_GLSL', 'BURN_EMISSIVE_GLSL', 'ARMOR_PAINT_COMMON_GLSL',
      'ARMOR_PAINT_VERTEX_GLSL', 'ARMOR_PAINT_DIFFUSE_GLSL', 'ARMOR_PAINT_EMISSIVE_GLSL', 'CRUMPLE_COMMON_GLSL',
      'CRUMPLE_NORMAL_GLSL', 'FIELD_DUST_GLSL']),
    // (279) the `// shader-text:begin <name>` ... `end` regions (shader-text.mjs): rubber-tiles is t80-skirts-274's tile
    // (its GLSL, the splice in the family hook, its switch and the rubber's define)
    regions: Object.freeze(['rubber-tiles']),
    // (279) named hooks every vehicle program compiles: a region in one's body is a splice, and its code outside the
    // regions reads its shader text only into its shader text
    hooks: Object.freeze(['vehicleAmbientFloorHook']),
    // (279) define-copy lists a region may add a switch to: cloneVehicleMaterial copies a define its source holds; the
    // list's uses outside the regions are pinned
    switchLists: Object.freeze({ VEHICLE_SHADER_SWITCHES: Object.freeze({ pin: '0a1e46cc042cf1d2' }) }),
    note: 'applyBurnHook\'s onBeforeCompile splices the burn, armour-paint and crumple text into the vertex and fragment '
      + 'shaders; vehicleAmbientFloorHook splices FIELD_DUST_GLSL and the rubber-tiles region',
  },
});

/** Environment variables that only bound a wait or a retry, never what a tool writes: left out of every key (any other
 *  variable a closure file reads is keyed with its value). */
export const SCHEDULING_ENV = Object.freeze({
  COT_NAV_TIMEOUT_MS: 'presentation-centering: how long the icons page may take to navigate',
  COT_READY_TIMEOUT_MS: 'presentation-centering: how long the icons page may take to report ready',
  COT_NAV_RETRIES: 'presentation-centering: how often a page load that timed out is retried',
  COT_BROWSER_ID_CAP: 'browser-id-chunks (266): lowers the ids per browser, so where a fresh browser starts, never what an id renders',
  // 266: the browser guard's limits (tools/browser-launch.mjs) decide when a browser is killed (exit 86), never what it
  // renders; keyed with their values, a raised tree cap re-ran centering and icons on every id
  COT_BROWSER_HEAP_MB: 'browser-launch: each renderer\'s V8 heap cap',
  COT_BROWSER_RENDERER_CAP_MB: 'browser-launch: the guard\'s per-renderer memory limit',
  COT_BROWSER_TREE_CAP_MB: 'browser-launch: the guard\'s whole-browser memory limit',
  COT_BROWSER_GPU_CAP_MB: 'browser-launch (guard-gpu-282): the guard\'s GPU-process memory limit',
  COT_BROWSER_GUARD_INTERVAL_MS: 'browser-launch: how often the guard samples the browser\'s memory',
  COT_BROWSER_RENDERER_LIMIT: 'browser-launch: how many renderer processes Chrome may start',
});

/** Environment variables that only mark what kind of process runs (a receipt's child), never what a tool writes. Unlike
 *  a SCHEDULING_ENV row, which is left out of the key, a marker stays in it as `<unset>` whatever its value, so the keys
 *  recorded before it was declared still hold (dropping the row would have moved every key that names it).
 *  Practice audit 2026-11-26 (tooling-practice-279): the receipt runner gives every child a fresh run directory, and
 *  media-r5/paths.mjs (in the icons closure through master-filter) reads it to tell a receipt's process from a tool run.
 *  Keyed with its value, every runner pass moved icons on all 313 ids (changed-only/fresh red under the runner on main). */
export const PROCESS_MARKER_ENV = Object.freeze({
  COT_SELFTEST_RUN_DIR: 'run-selftests: the run\'s own directory, fresh every run; it marks a receipt\'s process',
});

/**
 * Tool-side modules that read a per-id table only at the id they are handed. A step that reaches a table through one
 * of these (and no other edge) keys that table per id instead of whole. `pin` is sha256/16 of the module's sorted
 * trimmed source lines naming the table's export (tools/changed-only/graph.mjs accessorPin): a new use, such as an
 * enumeration, breaks it and the table counts whole again until reviewed.
 */
export const PER_ID_ACCESSORS = Object.freeze({
  'src/vehicles/auxiliaryInventory.ts': {
    tables: ['auxiliaryInventory'], exportName: 'AUXILIARY_INVENTORY', pin: '60ffc036ad5f9c5a',
    note: 'auxiliaryCapabilities(spec) returns AUXILIARY_INVENTORY[spec.id]',
  },
  'src/vehicles/ghillieSuit.ts': {
    tables: ['missionDockSeats'], exportName: 'MISSION_DOCK_SEATS', pin: 'b290c053cb31034c',
    note: 'the cradle keep-out reads MISSION_DOCK_SEATS[specId] of the suit being built',
  },
});

/**
 * (arch-30) A step's rowReads entry: a table's name, or { table, omit } for the table's rows as this step's tool reads them,
 * without the omitted fields. The omit list is a denylist, so a field added later is keyed until a trace shows the tool
 * never reads it. The projected rows are keyed under rowReadName(entry), hashed in the table's own convention
 * (insertion order, or canonical for a `canonical` table) by tools/changed-only/rows-child.mjs.
 */
export const rowReadName = (entry) => (typeof entry === 'string' ? entry : `${entry.table}!omit=${[...entry.omit].sort().join(',')}`);
export const rowReadTable = (entry) => (typeof entry === 'string' ? entry : entry.table);
/** Every projection the steps name, once each: { name, table, omit }. */
export function rowProjections(steps) {
  const out = new Map();
  for (const step of steps) for (const entry of step.rowReads ?? []) {
    if (typeof entry !== 'string') out.set(rowReadName(entry), { name: rowReadName(entry), table: entry.table, omit: [...entry.omit].sort() });
  }
  return [...out.values()];
}

/**
 * (arch-30) A step with `keys: 'rows'` is keyed on its rows alone: inKey = H(schema, toolchain, tool', roster, rows), with
 * no builder key (no shared core, no groups). It is for a step that builds no tank: what it measures reaches it as rows.
 *   tool'   the tool's closure walked through the shared core and stopped at the fleet entries and loaders
 *           (FLEET_ENTRIES, LOADER_FILES) and at the tables: the core code the tool runs is keyed by its code
 *   rows    its rowReads (a projection where it names one), the spec rest row (each registered spec arrives through the
 *           entries) and its own inputField tables, for every id on the spec chain. The roster stays in the key.
 * A rows step whose tool does any of the following is refused, and keyed as a builder step with the reason recorded:
 *   imports from an entry anything but a side-effect load or a name ROWS_ENTRY_EXPORTS lists;
 *   reaches a table its rowReads and outputs do not name, or a builder group's file;
 *   runs where the spec rows are absent (the balance pass back in the core).
 * The entries' data closure (registered specs, tables, group modules registering their builders) loads too. That nothing
 * from it runs or is read unkeyed is a runtime proof (tools/changed-only/rows-trace.mjs): after the tool calls
 * fleetLoaded() (tools/changed-only/fleet-loaded.mjs), every function that runs lies in tool' or outside the repository,
 * and moving the rows of any table it does not name moves none of its rows.
 */
export const ROWS_ENTRY_EXPORTS = Object.freeze({
  // the roster and the registered specs, data the roster key and the spec rows cover (rows-trace's receipt checks that
  // each is data, not a function)
  'src/vehicles/specs.ts': Object.freeze(['ALL_TANK_IDS', 'SAVED_TANK_IDS', 'TANK_SPECS']),
});

/**
 * The fleet balance pass (266, Main: a balance merge re-keyed every generator step on every id through the shared core,
 * though ~19 ids' outputs moved). fleetRegistration.ts applies it to the registered specs and nothing else imports it,
 * so what it does reaches a tool only through those specs. It leaves the core, and each id's registered spec is keyed as
 * two per-id rows (tools/changed-only/rows-child.mjs): SPEC_COMBAT holds the `combat` leaves, SPEC_REST everything else.
 * Every step keys SPEC_REST; a step whose outputs follow the combat leaves keys SPEC_COMBAT too (its `rowReads`). A lever
 * on one id's armour, hp, mobility or gun stats marks that id on those steps alone; a lever on any other field marks it
 * on every step.
 *   entries   the balance modules; their closure beyond the core is checked like any executed fleet module
 *   importers the files whose imports of an entry apply it to the registry (any other import keeps it in the core)
 *   tokens    the importers' lines naming one, or a name an entry exports, are pinned (world.mjs tokenPin): a new
 *             use of the pass breaks the pin, and the pass counts as core until the use is reviewed and re-pinned
 *   combat    leaf paths of a registered spec (`[]`: every item of an array): what the levers set (measured, every field
 *             the pass moved on the 266 fleet). tools/changed-only/trace-check.mjs --combat moves them all and fails a step
 *             whose rows follow without SPEC_COMBAT in its rowReads.
 */
export const SPEC_COMBAT = 'specCombat';
export const SPEC_REST = 'specRest';
export const BALANCE = Object.freeze({
  entries: Object.freeze(['src/vehicles/fleetBalancePass.ts']),
  importers: Object.freeze({
    'src/vehicles/fleetRegistration.ts': { pin: '205f9fbeb7ec9410', note: 'applies the five passes (applyBuildFootings since integ 265) to TANK_SPECS, once each, at registration' },
  }),
  // with every name the entries export (fingerprint.mjs balanceTokens): a new pass is pinned without an edit here
  tokens: Object.freeze(['fleetBalancePass']),
  combat: Object.freeze([
    'hp', 'enginePowerHp', 'topSpeedKmh', 'reverseSpeedKmh', 'hullTraverseDegS', 'turretTraverseDegS',
    'gun.reloadS', 'gun.aimTimeS', 'gun.baseAccuracy', 'gun.autoloader.intraClipS', 'gun.autoloader.fullReloadS',
    'gun.shells[].name', 'gun.shells[].count', 'gun.shells[].dmg', 'gun.shells[].velocityMps', 'gun.shells[].reloadS',
    'gun.shells[].pen100Mm', 'gun.shells[].pen1000Mm', 'gun.shells[].pen2000Mm',
    'armor.hullPlates[].keMm', 'armor.hullPlates[].ceMm', 'armor.turretPlates[].keMm', 'armor.turretPlates[].ceMm',
  ]),
});

const ids = (list) => `--ids=${list.join(',')}`;
/** The public files the icons page loads in the GPU steps: the directories its tools' server serves (266). */
const ICONS_PAGE_READS = ICONS_PAGE_PUBLIC.map((dir) => `public/${dir}/**`);
/** The public files the gate's page loads beside its ids' oracles (267, tools/gate-page-public.mjs). */
const GATE_PAGE_READS = [...GATE_PAGE_PUBLIC.dirs.map((dir) => `public/${dir}/**`),
  ...GATE_PAGE_PUBLIC.files.map((file) => `public${file}`)];

/**
 * (268) The gate's --skipped reasons (tools/geometry-gate.mjs, its pin errors in tools/geometry-gate-policy.mjs) as
 * stamps (tools/changed-only/fingerprint.mjs stampKey): an absent or unpinned oracle is keyed on that file, any other
 * page error on the id's whole input key. A reason it does not know names no stamp, so its id stays due.
 */
export function gateStamp(reason) {
  const local = (path) => (path.startsWith('/') ? [`public${path}`] : []);
  const absent = /^oracle absent here \((\S+)\)$/.exec(reason);
  if (absent) return { code: 'oracle-absent', files: local(absent[1]) };
  const unpinned = /^page error, previous row kept: oracle (\S+) (?:is [0-9a-f]{64}, not the pinned [0-9a-f]{64}|has no pinned sha256)\b/.exec(reason);
  if (unpinned) return { code: 'oracle-unpinned', files: local(unpinned[1]) };
  return /^page error, previous row kept: \S/.test(reason) ? { code: 'page-error', files: [] } : null;
}

/**
 * A GPU step runs each chunk in one browser, and its renderer grows with every id the chunk holds (genIcons renders them
 * all in one page evaluation and returns every image as a data URL); tools/browser-launch.mjs kills a renderer past 6 GB
 * (exit 86). 265: icons' time cap (chunkS 1100 / perIdS 2.5 = 440 ids) put all 255 ids in one browser, which the guard
 * killed. The tool's own cap of ids per browser (tools/browser-id-chunks.mjs BROWSER_ID_CAPS, with its measurements)
 * holds as well, so a chain chunk is one browser of the tool's own chunking too.
 */
/** A GPU step's ids in capture-lock holds: the fewest chunks that keep each within chunkS seconds of estimated work
 *  (perIdS each) and the tool's ids per browser, split evenly (255 icons ids at 51: five of 51). */
export function gpuChunks(step, list) {
  return browserIdChunks(step.tool, list, Math.floor(step.chunkS / step.perIdS));
}

/**
 * The fleet steps, in chain order. Seats read the fills and the roof guns (controls), and missionDockSeats feeds the
 * spare-track dock keep-out, so the CPU order is controls, fills, seats, spare-track, anatomy, crew seats, marking; the ledger
 * measures the settled builds; the GPU steps follow.
 *   flags   canonical flags (part of the step key)
 *   full    extra args for a whole-fleet run; scoped(list) for an id run; check/checkScoped for verification (run by
 *           checkTool when the generator has no check mode of its own)
 *   outputs per-id tables written; files: other files written whole (aggregates and reports are not keyed)
 *   gb      memory to ask headroom for; timeoutS per run (scaled by id count where noted); parts(dir): the chain
 *           splits a run of 8 or more ids into --jobs parallel parts, each given these arguments for its scratch dir,
 *           and one merge run of the tool writes them (--merge-from, with the step's report and json flags, which the
 *           parts never get); the step's shared outputs must not move while the
 *           parts run (tools/changed-only/parts.mjs); sharedWrites: other files the tool writes (a verdict ledger),
 *           never keyed, held across the parts as the outputs are
 *   skipped, stamp  the flag that gets the tool's report of the ids it could not run here ({ id: reason }), and how a
 *           reason becomes a stamp ({ code, files } or null; tools/changed-only/fingerprint.mjs recordStep); neither keyed
 *   chunkS, perIdS  a GPU step's capture-lock holds: at most chunkS seconds of estimated work, and at most the tool's
 *           BROWSER_ID_CAPS ids per browser (gpuChunks); none of them is keyed
 *   rowReads tables (or projections, rowReadName) the tool reads at the id it measures, keyed per id
 *   keys    (arch-30) 'rows': keyed on its rows alone, with no builder key (ROWS_ENTRY_EXPORTS says when it holds)
 */
export const STEPS = Object.freeze([
  {
    name: 'controls', device: 'cpu', tool: 'tools/vehicle-controls-inventory.mjs',
    flags: [], full: [], scoped: (list) => [ids(list)],
    check: ['--check'], checkScoped: (list) => ['--check', ids(list)],
    outputs: ['auxiliaryInventory', 'auxiliaryRoofGuns', 'inertDrawnWeapons', 'decorInStationArcs', 'garageAuxiliarySummary'],
    files: [], gb: 6, timeoutS: 3600, perIdS: 6,
  },
  {
    name: 'fills', device: 'cpu', tool: 'tools/gen-interior-fills.mjs',
    // The release flags (226: fills made at the old defaults 4/12 had to be redone); explicit, so a default change in
    // the tool cannot silently change what the chain generates.
    flags: ['--voxel=0.025', '--cell=2', '--rounds=8', '--min-fine=1'],
    full: ['--all'], scoped: (list) => [ids(list)], parts: (dir) => [`--out-dir=${dir}`, `--loader=${dir}/loader.ts`],
    // The generator measures and writes in one pass; its check measures into scratch with the same code and flags and
    // compares records (tools/changed-only/fills-check.mjs), so the generator's own bytes (and key) stay put.
    checkTool: 'tools/changed-only/fills-check.mjs',
    check: ['--all', '--jobs=4'], checkScoped: (list) => [ids(list), '--jobs=4'],
    outputs: ['interiorFills', 'movingClearanceAir'],
    // gb (fills-leak-276): one process's peak is flat in the id count since the loop drains native canvas finalizers
    // per id (--all: 2.74 GiB over 313 ids, 1.75 MB an id fitted; it was 31 GB): the measured peak plus a margin.
    files: ['src/vehicles/interiorFillLoaders.generated.ts'], gb: 4, timeoutS: 3600, perIdS: 60,
  },
  {
    name: 'seats', device: 'cpu', tool: 'tools/gen-mission-attachment-seats.mjs',
    flags: ['--seeds=4000,4242,8191', '--qualities=high,low'],
    // 268: parts seat their ids into scratch dirs; the merge writes both tables and the report once (one run used to
    // rewrite them after every id, so two concurrent runs raced)
    full: [], scoped: (list) => [ids(list)], parts: (dir) => [`--out-dir=${dir}`],
    // 266 (trace-check --combat): the attachment seats follow the combat leaves
    rowReads: [SPEC_COMBAT],
    check: ['--check'], checkScoped: (list) => ['--check', ids(list)],
    outputs: ['missionAttachmentSeats', 'missionDockSeats'],
    files: [], report: '--report', gb: 8, timeoutS: 3600, perIdS: 60,
  },
  {
    name: 'spareTrack', device: 'cpu', tool: 'tools/spare-track-placement-check.mjs',
    // --force: the tool's own inputHash skip ignores tool code and flags; the chain's key covers both.
    flags: ['--ledger=docs/geometry-gate/spare-track.json', '--update', '--force', '--quiet'],
    // 268 (6106 s of wall in the 267 regen): parts measure into scratch dirs; the merge runs the source lint and writes
    // the ledger, the seat plan and --json once
    full: ['--ids=all'], scoped: (list) => [ids(list)], parts: (dir) => [`--out-dir=${dir}`],
    check: ['--ids=all', '--check'], checkScoped: (list) => [ids(list), '--check'],
    checkFlags: ['--ledger=docs/geometry-gate/spare-track.json', '--quiet'],
    outputs: ['spareTrackLedger', 'spareTrackSeatPlan'],
    files: [], json: '--json', gb: 8, timeoutS: 3600, perIdS: 30,
  },
  {
    name: 'anatomy', device: 'cpu', tool: 'tools/gen-combat-anatomy.mjs',
    // 268: the regen's longest single-process step (3770 s of CPU in 266) runs as parallel parts: each measures its ids
    // into its scratch dir, and the merge writes the groups, index, loader map and sim-floor ledger once
    flags: [], full: [], scoped: (list) => [ids(list)], parts: (dir) => [`--out-dir=${dir}`],
    // 266: its rows ignored the moved leaves on the trace-check --combat sample, but the anatomy code reads the plates'
    // ke/ce and the gun's cadence and rounds (module layout): keyed, about 15 s per lever id
    // 267: each id's sim-floor row (its drift check), and the ledger's tolerance through the table's frame
    rowReads: [SPEC_COMBAT, 'simFloors'],
    // 268: the check runs as --jobs parts with no merge (gen-combat-anatomy --check --jobs)
    check: ['--check', '--jobs=4'], checkScoped: (list) => ['--check', '--jobs=4', ids(list)],
    outputs: ['combatAnatomy'],
    files: ['src/vehicles/combatAnatomyCalibrations.ts', 'src/vehicles/combatAnatomyLoaders.generated.ts'],
    sharedWrites: ['docs/geometry-gate/sim-floors.json'],
    gb: 8, timeoutS: 3600, perIdS: 15,
  },
  {
    // 281: the crew and module seats (tools/crew-seat-fit.mjs, the joint fit: ~90 s an id, ~460 CPU-min over the fleet),
    // split out of the anatomy step, which no longer runs the fit; reads the anatomy rows the step before it wrote, and
    // (as the anatomy step did) the plates' ke/ce and the gun's cadence and rounds through the module layout
    name: 'crewSeats', device: 'cpu', tool: 'tools/gen-crew-seats.mjs',
    // keyed on its rows alone (arch-30: no builder key): its anatomy rows as the fit reads them, without the plateFits and
    // eraPlates measurement mode skips (moving all of them leaves the seats; a turretRing move moves them), the spec's
    // combat row and the auxiliary roof guns the fit keeps the crew clear of (rows-trace --coverage and --rows=unnamed)
    keys: 'rows',
    flags: [], full: [], scoped: (list) => [ids(list)], parts: (dir) => [`--out-dir=${dir}`],
    rowReads: [{ table: 'combatAnatomy', omit: ['plateFits', 'eraPlates'] }, SPEC_COMBAT, 'auxiliaryRoofGuns'],
    check: ['--check', '--jobs=4'], checkScoped: (list) => ['--check', '--jobs=4', ids(list)],
    outputs: ['crewSeats'],
    files: ['src/vehicles/crewSeats.generated.ts', 'src/vehicles/crewSeatLoaders.generated.ts'],
    gb: 8, timeoutS: 3600, perIdS: 90,
  },
  {
    name: 'marking', device: 'cpu', tool: 'tools/gen-vehicle-marking-seats.mjs',
    flags: [], full: [], scoped: (list) => [ids(list)],
    check: ['--check'], checkScoped: (list) => ['--check', ids(list)],
    outputs: ['markingSeats'],
    files: ['src/vehicles/vehicleMarkingSeats.generated.ts', 'src/vehicles/vehicleMarkingSeatLoaders.generated.ts'],
    gb: 6, timeoutS: 3600, perIdS: 15,
  },
  {
    name: 'ledger', device: 'cpu', tool: 'tools/fleet-geometry-ledger.mjs',
    flags: ['--update', '--jobs=4'], full: [], scoped: (list) => [ids(list)],
    check: ['--check', '--jobs=4'], checkScoped: (list) => ['--check', '--jobs=4', ids(list)], checkFlags: [],
    outputs: ['geometryLedger'],
    files: [], gb: 16, timeoutS: 3600, perIdS: 10, after: true,
  },
  {
    // 229: each id's gun-line census row binds the turret and gun digests of its ledger row, so it follows the ledger
    // (tank-release-plan's gun-junction --check fails an id whose ledger geometry moved without it).
    name: 'gunLines', device: 'cpu', tool: 'tools/gun-junction-census.mjs',
    // 268: parts census their ids into scratch dirs; the merge writes the ledger once
    flags: ['--ledger=docs/geometry-gate/gun-junction.json', '--update'], full: ['--all'], scoped: (list) => [ids(list)],
    parts: (dir) => [`--out-dir=${dir}`],
    check: ['--all'], checkScoped: (list) => [ids(list)], checkFlags: ['--ledger=docs/geometry-gate/gun-junction.json', '--check'],
    // the census copies each id's turret and gun digests from that id's fleet-ledger row (gun-junction-census.mjs)
    rowReads: ['geometryLedger'], outputs: ['gunJunction'],
    files: [], gb: 8, timeoutS: 3600, perIdS: 20, after: true,
  },
  {
    // arch-23 (T-gen-1): each id's roof-pocket row binds the hull, turret and gun digests of its ledger row, and the census
    // measures the gun (the turret soup is every mesh under rig_turret), so it follows the ledger as the gun lines do: a
    // geometry edit re-binds the row here, never by hand. Shrink-only: a class that grew fails the step naming the id and
    // the lane-side re-baseline (the tool's --allow-growth, never passed by the chain). About 1.5 s an id and 2 GB a job.
    name: 'roofPockets', device: 'cpu', tool: 'tools/roof-pocket-census.mjs',
    flags: ['--ledger=docs/geometry-gate/roof-pockets.json', '--update', '--jobs=4'], full: ['--all'], scoped: (list) => [ids(list)],
    check: ['--all'], checkScoped: (list) => [ids(list)], checkFlags: ['--ledger=docs/geometry-gate/roof-pockets.json', '--check', '--jobs=4'],
    // the census copies each id's hull, turret and gun digests from that id's fleet-ledger row
    rowReads: ['geometryLedger'], outputs: ['roofPockets'],
    files: [], gb: 8, timeoutS: 1800, perIdS: 2, after: true,
  },  {
    // arch-34 (T-gen-4): the riding-parts manifest (src/vehicles/ridingPartsManifest.generated.ts), each tank's riding cradle
    // and station option sets at HIGH and LOW for the worker's prefetch. It went stale with nothing re-running it (its
    // whole-fleet --check builds every tank twice, 301 s); one row a tank (tools/riding-parts-rows.mjs), so it re-measures
    // only the tanks whose builds moved. It measures the settled builds, as the ledger does. About 1 s a tank.
    name: 'ridingParts', device: 'cpu', tool: 'tools/riding-parts-manifest.mjs',
    flags: [], full: [], scoped: (list) => [ids(list)],
    check: ['--check'], checkScoped: (list) => ['--check', ids(list)], checkFlags: [],
    outputs: ['ridingParts'], files: [], gb: 6, timeoutS: 1800, perIdS: 1, after: true,
  },
  {
    name: 'centering', device: 'gpu', tool: 'tools/presentation-centering.mjs', entries: ['tools/icons-page.html'],
    flags: ['--update'], full: [], scoped: (list) => [ids(list)],
    // 266: the page renders in a browser the combat proof (trace-check --combat) cannot reach, so it keys the combat row
    // unproven; a balance lever re-centres its own ids (about 1.5 s each)
    rowReads: [SPEC_COMBAT],
    check: ['--check'], checkScoped: (list) => ['--check', ids(list)], checkFlags: [],
    outputs: ['presentationAnchors', 'presentationProjections'],
    files: [], gb: 6, timeoutS: 1200, perIdS: 1.5, chunkS: 1100,
    // The page renders through Vite and Chrome: the public directories it loads are inputs, and the tool's server refuses
    // any other public file (tools/icons-page-public.mjs; 266: all of public/ was keyed, so the vehicle count in
    // public/llms.txt re-ran this step and icons on every id). The exported-icon audit (public/icons) runs only under
    // --check/--sync-assets, which record no key.
    reads: ICONS_PAGE_READS,
    // 267: the catalog strings the page draws (tools/page-catalog-keys.mjs), not the whole catalogs
    catalogKeys: ICONS_PAGE_CATALOG_KEYS,
  },
  {
    name: 'icons', device: 'gpu', tool: 'tools/genIcons.mjs', entries: ['tools/icons-page.html'],
    flags: [], full: [], scoped: (list) => [ids(list)],
    // the armour, module and crew views draw each id's plates and stats (266: keyed through the combat row), and its crew
    // and module seats (281: the crew and module x-rays, the technical sheet's anchors and tankAssets; seats moved 1 cm on
    // disk move all of them, notes seat-trace-drawn), which the crewSeats table keys only for the steps naming it
    rowReads: [SPEC_COMBAT, 'crewSeats'],
    check: null, checkScoped: null,
    outputs: ['tankAssets'],
    // The images, silhouettes and side diagrams beside the manifest are this step's output too (genIcons writes them all
    // into public/icons): not inputs of its own key.
    writes: ['public/icons/**'],
    // The manifest's header, written whole beside the per-tank row files (266, tools/tank-assets-store.mjs).
    files: ['public/icons/tank-assets/index.json'], gb: 6, timeoutS: 1200, perIdS: 2.5, chunkS: 1100,
    // the public directories the page loads (tools/icons-page-public.mjs, as centering)
    reads: ICONS_PAGE_READS,
    catalogKeys: ICONS_PAGE_CATALOG_KEYS,
  },
  {
    // 267: the geometry gate. Each registered id measured against its comparison oracle (tools/geometry-gate.mjs, the
    // page tools/procedural-fidelity.html), so a gate-tool change re-measures every id once and an id whose build and
    // oracle are unchanged keeps its record. The page reads the specs' dims and variantOf (the spec rest row), never a
    // combat field.
    name: 'gate', device: 'gpu', tool: 'tools/geometry-gate.mjs', entries: ['tools/procedural-fidelity.html'],
    // --absent=skip: an id whose oracle is not in this checkout keeps its record and is reported, never thrown on
    flags: ['--repin', '--absent=skip'], full: [], scoped: (list) => [ids(list)],
    check: null, checkScoped: null,
    outputs: ['geometryGate'],
    // the ledger is written whole beside the records; k1a1 and the owner-kit ids keep a raw-source comparison each
    files: ['docs/geometry-gate/ledger.json'], writes: ['docs/geometry-gate/*.raw-source.json'],
    gb: 6, timeoutS: 1200, perIdS: 25, chunkS: 1100,
    // the public files the page loads beside the oracles (each oracle is keyed per id by its record)
    reads: GATE_PAGE_READS,
    // the tool names the requested ids it did not measure here (tools/tank-regen-changed.mjs); each reason gateStamp
    // names is stamped (268: current until its oracle or inputs move), any other stays due
    skipped: '--skipped', stamp: gateStamp,
    // 274: the owner rule keeps the gate off (no outside models), so the chain runs it only when --steps names it, and a
    // chain of every other step is full (it re-stamps the shared lines; 272 and 273 stamped them by hand). Not keyed.
    optIn: 'owner rule: the oracle gate measures against outside models; run it by name (--steps=gate)',
  },
]);

export const CPU_FIXPOINT_STEPS = Object.freeze(STEPS.filter((step) => step.device === 'cpu' && !step.after).map((step) => step.name));
export const stepByName = (name) => STEPS.find((step) => step.name === name);

/**
 * (276 sim-det-trig-c) Run before anything else: every tool that loads the fleet finalizes each saved id at import, and
 * finalize refuses a drawn weapon whose calibration has no measured rig. This measures the rig of exactly the ids whose
 * row has none (gen-combat-anatomy in measurement mode, which needs none); with every row rigged it does nothing. It runs
 * ahead of the aggregates and the CPU steps (controls, fills, seats and spare-track build tanks before the anatomy step):
 * tools/combat-rig-bootstrap.selftest.mjs holds the order. A present but stale rig needs no reorder: those steps load,
 * and the fixpoint re-runs them once the anatomy step moves a row.
 */
export const RIG_BOOTSTRAP = Object.freeze(['tools/combat-rig-bootstrap.mjs']);

/** Whole-fleet aggregates the chain regenerates before resolving (they feed the shared core) and after the CPU pass. */
export const PRE_AGGREGATES = Object.freeze([
  ['tools/gen-authored-paint-catalog.mjs'],
  ['tools/gen-legacy-fleet-specs.mjs'],
]);
export const POST_AGGREGATES = Object.freeze([
  ['tools/generate-manual-reference.mjs'],
]);

/**
 * Pages built from a step's outputs, run after it (266: the Field Manual's fleet chapter tiles come from the icons
 * step's public/icons/tank-assets.json, so every lane that regenerated icons left src/docs/topics red, and the 265
 * bootstrap left it stale for 209 ids). A dependent runs only when a step in `after` ran in this chain (or an earlier
 * dependent in `after` wrote); it runs its own check first and writes only when that finds its output stale, then
 * checks again. A chain where none of them ran touches none. The public shell inlines the symbols the prerendered
 * chapters reference, so it follows a prerender write.
 */
export const DEPENDENTS = Object.freeze([
  // Phase 'fleet' (the default) runs after the tank steps, phase 'world' after the world steps; within a phase the chain
  // runs this table once, in order, so a dependent follows each one it names (dependents.selftest F2;
  // picture-dependents.selftest's planted out-of-order table).
  // (arch-26) the garage display atlas samples the exhibit tanks' readout icons, which the icons step re-renders: after it,
  // the strict check (no browser) and, when stale, the write under a render hold (it launches Chrome: dependents.mjs)
  { name: 'garageAtlas', tool: 'tools/generate-garage-display-atlas.mjs', check: ['--check', '--strict'], write: [], after: ['icons'], hold: 'render' },
  // (tank-photos-281) the per-tank pictures keyed on the icons step's rows: the hero cards (geometry and the angle render)
  // and the technical drawings (geometry, metadata and the technical sidecar). Each check also holds its family to the
  // production roster. No outer `hold`: a whole-fleet write outlasts one hold's cap, so each generator warms while queued
  // and draws inside one render hold per browser chunk, as the GPU steps chunk (tools/picture-dependents.selftest.mjs);
  // `renders` runs the write un-niced on its wall-clock limit (changed-only/dependents.mjs), and --no-gpu leaves it stale
  { name: 'heroCards', tool: 'tools/hero-cards-plan.mjs', check: ['--check'], write: ['--write'], after: ['icons'], renders: true, timeoutS: 6 * 3600 },
  { name: 'drawings', tool: 'tools/drawings-plan.mjs', check: ['--check'], write: ['--write'], after: ['icons'], renders: true, timeoutS: 6 * 3600 },
  // (tank-photos-281) the landing's blocks and the fleet records the 404 searches (src/presentation/fleetWall.json) read the
  // tank-asset rows and hero-cards.json: a hero write left them stale (generated-freshness still holds them strictly)
  { name: 'homePremiere', tool: 'tools/home-premiere.mjs', check: [], write: ['--write'], after: ['icons', 'heroCards'] },
  // (arch-36) the HUD's tactical-map plates (public/minimaps/<map>.webp): a top-down render of each map's world. After the
  // collision world step (phase 'world': once the world steps ran), the Node check compares each plate's recorded world
  // key with the collision step's in-key for its map; when stale, the stale maps alone are baked under a render hold
  // (about 9 s a map; two bakes agree byte for byte) and a plate is written only when its bytes changed.
  { name: 'minimaps', tool: 'tools/bake-minimap-assets.mjs', check: ['--check'], write: ['--stale'], after: ['collision'], hold: 'render', phase: 'world' },
  // (arch-37) the Field Manual reads world outputs too: the modes chapter draws each map's opening objectives
  // (public/minimaps/objectives.json, the deployObjectives world step's) on its plate, whose URL carries the plate's digest
  // (src/ui/minimapAssetUrl.ts). So it runs after the world steps and the plates: icons, deployObjectives or minimaps.
  // (tank-photos-281) and after the pictures: the fleet chapter reads hero-cards.json, the combat chapter a drawing.
  { name: 'docsPrerender', tool: 'tools/docs-prerender.mjs', check: [], write: ['--write'], after: ['icons', 'heroCards', 'drawings', 'deployObjectives', 'minimaps'], phase: 'world' },
  // the public shell inlines the glyphs the prerendered chapters and the landing's blocks reference
  { name: 'publicShell', tool: 'tools/public-shell.mjs', check: [], write: ['--write'], after: ['docsPrerender', 'homePremiere'], phase: 'world' },
]);

/**
 * (274) The steps a chain runs: those --steps names, else every step but the opt-in ones (`optIn`: the gate), less the
 * GPU steps under --no-gpu and the world steps under --no-world. `partial`: a step the chain owes was left out, so it
 * writes only the lines of the steps it ran (tools/changed-only/fingerprint.mjs refreshComponents); leaving out an opt-in
 * step is not partial.
 */
export function chainSelection(steps, worldSteps, { only = null, noGpu = false, noWorld = false } = {}) {
  const worldNames = new Set(worldSteps.map((step) => step.name));
  const named = (step) => (only ? only.includes(step.name) : !step.optIn);
  const runs = (step) => named(step) && !(noGpu && step.device === 'gpu') && !(noWorld && worldNames.has(step.name));
  const all = [...steps, ...worldSteps];
  return { selected: (name) => { const step = all.find((entry) => entry.name === name); return !!step && named(step); },
    partial: all.some((step) => !step.optIn && !runs(step)) };
}

/** Fields of a step that decide what it writes. Scheduling fields (gb, timeouts, chunking, report paths) are not keyed. */
const KEYED_FIELDS = ['name', 'device', 'tool', 'entries', 'flags', 'full', 'scoped', 'outputs', 'files', 'reads', 'excludeReads'];
/** Keyed fields added after schema 1: part of the definition only when a step sets them (so adding one to the table does
 *  not move every step's key). */
const LATE_KEYED_FIELDS = ['writes', 'universe', 'donors', 'rowReads', 'keys'];

/** The step's definition as data (functions applied to a fixed probe), for its key: any edit marks the step's ids. */
export function stepDefinition(step) {
  const probe = ['<id>'];
  const data = { ...step, scoped: step.scoped?.(probe) ?? null };
  return JSON.stringify(Object.fromEntries([...KEYED_FIELDS.map((field) => [field, data[field] ?? null]),
    ...LATE_KEYED_FIELDS.filter((field) => data[field] !== undefined).map((field) => [field, data[field]])]));
}

// ---------------------------------------------------------------- world (per map)

/** The map registry: its CONFIGS object maps each map id to the config module it imports. Its imports of config modules
 *  register maps (as the fleet's group loaders register groups); any other import of a config module pulls that module
 *  into the world core, so an edit to it marks every map. */
export const MAP_REGISTRY_FILE = 'src/world/maps/index.ts';

/**
 * Per-map world tables. A collision row is the map's index entry (bytes, sha256, counts) and its shard file's sha256; a
 * wreck plan row is the map's desktop rows and its `<map>@<variant>` rows. Read by tools/changed-only/rows-child.mjs.
 */
export const WORLD_TABLES = Object.freeze({
  collision: { kind: 'collision', file: 'server/world-collision-manifests/index.json', path: ['maps'], shard: '{map}.json' },
  trenches: { kind: 'collision', file: 'server/world-collision-manifests/index.json', path: ['variants', 'assault-trenches'],
    shard: '{map}@assault-trenches.json' },
  wreckPlan: { kind: 'wreckPlan', file: 'src/world/maps/wreckBakePlan.ts', exportName: 'WRECK_BAKE_PLAN',
    variantsExport: 'WRECK_BAKE_PLAN_VARIANTS' },
  // (arch-26) the Deploy screen's objective map: one entry per map under `maps`
  deployObjectives: { kind: 'json', file: 'public/minimaps/objectives.json', path: ['maps'] },
});

/** Everything the world steps write. None of it is an input of a world step's key: the tools read their own outputs
 *  only to merge a partial run (the other maps' rows), to keep the index's variants and to --check. */
export const WORLD_OUTPUTS = Object.freeze(['server/world-collision-manifests', 'public/minimaps/objectives.json', 'src/world/maps/wreckBakePlan.ts',
  'src/world/maps/wreckBakeFacts']);

/**
 * World files that reach the fleet through its entry modules, pinned like dynamic reads (sha256/16 of their sorted
 * trimmed lines naming a fleet entry or the per-id API: graph.mjs accessorPin over FLEET_API_TOKENS). The world keys
 * stop at the fleet entries and take, per map, the fleet core and roster (every map) and the builder keys and build-read rows of
 * the map's donors: the ids the wreck plan bakes and any roster id its config names. tools/changed-only/world-trace.mjs
 * checks at run time that a map's build loads no builder group outside its donors' chains. A new or changed use breaks the
 * pin and the world steps run on every map until it is reviewed.
 */
export const FLEET_API_TOKENS = Object.freeze(['fleetFactory', 'tankFactory', 'specs.ts', 'fleetRegistration',
  'ensureTankBuilder', 'createTank', 'TANK_SPECS', 'PRODUCTION_TANK_IDS', 'ALL_TANK_IDS', 'SAVED_TANK_IDS', 'getSpec']);
export const FLEET_API_USERS = Object.freeze({
  'tools/headlessWorldCollision.mjs': {
    pin: 'bebf312f124077f7', note: 'ensureTankBuilders(config.props.tankWrecks.ids): the authored donors, named by the map config',
  },
  'tools/wreck-bake-plan.mjs': {
    pin: '0f155842c8103143', note: 'ensureTankBuilder(specId) for each bake the props build requests: the plan\'s own donors',
  },
  'src/world/props.ts': {
    pin: '66cf7cb4dfa326ac', note: 'ensureTankBuilder for the wreck bakes it requests (the plan\'s donors, from resolveWreckRoster)',
  },
  'src/world/wrecks.ts': {
    pin: 'ab764aa7907f5207', note: 'createTank(specId) for a requested wreck bake; the casts are maps/wreckCasts.ts (resolveWreckRoster)',
  },
  'src/world/wreckRoster.ts': {
    pin: '73d4ac94e11adcd2', note: 'PRODUCTION_TANK_IDS filters the casts: spec data, in every map\'s key through the fleet core',
  },
  // (arch-26) the deployObjectives world step's bake
  'tools/deploy-objectives-bake.mjs': {
    pin: 'f7f723d90c67c662', note: 'BOT_TANK_IDS and getSpec: the seated hulls\' placement radii, spec data in every map\'s key through the fleet core',
  },
});

const maps = (list) => `--maps=${list.join(',')}`;

/**
 * The world steps, in chain order, run after the tank steps (a wreck donor's build reads the fleet's generated rows).
 * The wreck plan comes first: its rows name the donors the collision builds bake. `donors` is the step's donor rule:
 * 'plan' = the map's wreck plan rows (every variant) plus the roster ids its config names; a map that asks for wrecks but
 * has no plan rows takes its whole wreck cast (maps/wreckCasts.ts through resolveWreckRoster).
 */
export const WORLD_STEPS = Object.freeze([
  {
    name: 'wreckPlan', universe: 'maps', device: 'cpu', tool: 'tools/wreck-bake-plan.mjs',
    flags: ['--write', '--workers=4'], full: ['--maps=all'], scoped: (list) => [maps(list)],
    check: ['--check', '--maps=all'], checkScoped: (list) => ['--check', maps(list)], checkFlags: ['--workers=4'],
    // (wreck-bake-after-reveal-278) and the wreck facts beside the plan, one module a map (src/world/wreckBakeFacts.ts):
    // written from the same bakes, so they move only when the plan's in-key does
    outputs: ['wreckPlan'], files: ['src/world/maps/wreckBakePlan.ts', 'src/world/maps/wreckBakeFacts/index.ts'],
    writes: ['src/world/maps/wreckBakeFacts/*.ts'], donors: 'plan', gb: 10, timeoutS: 1800, perIdS: 240,
  },
  {
    name: 'collision', universe: 'maps', device: 'cpu', tool: 'tools/capture-world-collision-manifests.mjs',
    flags: ['--node'], full: [], scoped: (list) => [maps(list)],
    check: ['--check'], checkScoped: (list) => ['--check', maps(list)], checkFlags: [],
    outputs: ['collision'], files: ['server/world-collision-manifests/index.json'], donors: 'plan', gb: 8, timeoutS: 1800, perIdS: 180,
  },
  {
    name: 'trenches', universe: 'maps', device: 'cpu', tool: 'tools/capture-world-collision-manifests.mjs',
    flags: ['--node', '--variant=assault-trenches'], full: [], scoped: (list) => [maps(list)],
    check: ['--check'], checkScoped: (list) => ['--check', maps(list)], checkFlags: ['--variant=assault-trenches'],
    outputs: ['trenches'], files: ['server/world-collision-manifests/index.json'], donors: 'plan', gb: 8, timeoutS: 1800, perIdS: 180,
  },
  {
    // (arch-26) the Deploy screen's objective map (public/minimaps/objectives.json): each map's opening objectives baked
    // through the real placement and mode controller. It went three weeks stale after 90208f0f06 (11-09) moved where
    // objectives stand; as a world step it re-bakes the maps whose placement, rules, config or world moved. About 1 s a map.
    name: 'deployObjectives', universe: 'maps', device: 'cpu', tool: 'tools/deploy-objectives-bake.mjs',
    flags: [], full: [], scoped: (list) => [maps(list)],
    check: ['--check'], checkScoped: (list) => ['--check', maps(list)], checkFlags: [],
    outputs: ['deployObjectives'], files: ['public/minimaps/objectives.json'], donors: 'plan', gb: 4, timeoutS: 900, perIdS: 5,
  },
]);
export const worldStepByName = (name) => WORLD_STEPS.find((step) => step.name === name);
/**
 * (arch-37) Whether a dependent answers to the world steps alone: every step in its `after` is a world step or such a
 * dependent (the minimap plates). `--no-world` checks no such page, as it checks no world step; a world-phase page with a
 * fleet trigger too (the Field Manual: icons) is still checked. `table` is the chain's loaded table (fixtures swap it).
 */
export function worldOnlyDependent(dependent, table = { DEPENDENTS, WORLD_STEPS }) {
  return dependent.after.every((name) => table.WORLD_STEPS.some((step) => step.name === name)
    || table.DEPENDENTS.some((entry) => entry.name === name && worldOnlyDependent(entry, table)));
}
