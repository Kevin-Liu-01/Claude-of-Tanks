// Tank hero cards, changed-only planner (CPU only): which ids need a new GPU tank layer and which
// nations a new flag layer, and why. A card is fingerprinted by what it shows:
//   - geometry: the tank's geometryHash in its tank-asset row (public/icons/tank-assets/), which the combat-anatomy
//     procedure keeps current for every geometry or profile change (genIcons). Since 244 it is the exterior
//     fingerprint (tankAssets.ts exteriorFingerprint: only meshes a colour camera draws), so interior-only work
//     (crew seats, fills, shadow proxies, hidden parts) never stales a card. Both keys are written by the pages in the
//     browser; a Node build can differ in the last bit (V8 versions), so never key a row from Node alone;
//   - look: the sha256 of that tank's packaged angle render in the same manifest, which moves when
//     its paint or markings move (genIcons renders the finished vehicle);
//   - flag: the nation's flag code (src/ui/flagCodes.ts), its flag-icons SVG bytes and the flag policy;
//   - policy: HERO_POLICY_VERSION plus the camera, turret pose, light, framing and encode numbers. A policy change
//     marks every card stale, and the renderer then needs an explicit --all (full fleet only on request).
// First-party tooling: Kevin B. Liu (NOTICE.md).
//
//   node tools/hero-cards-plan.mjs              list the stale ids and nations with their reasons
//   node tools/hero-cards-plan.mjs --ids-only   print the stale ids as one comma list (for --ids=)
//   node tools/hero-cards-plan.mjs --check      exit 1 when anything is stale or a production tank has no card
//   node tools/hero-cards-plan.mjs --write      render the stale ids' layers (genHeroCards --plan: one render hold per
//                                               browser chunk) and ship them (hero-cards-compose ship --plan)
// (tank-photos-281) The cards are a regen-chain dependent after the icons step (tools/changed-only/steps.mjs DEPENDENTS:
// --check, then --write when stale, then --check again), so the chain rewrites them and they cannot go stale unnoticed.
// The check holds the family to the production roster (tools/production-roster.mjs): a production tank with no
// tank-asset row is reported (run the icons step first), as is one with no card.

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { productionTankIds } from './production-roster.mjs';
import { readTankAssets } from './tank-assets-store.mjs';
import { flagIconCode } from '../src/ui/flagCodes.ts';
import { tierNumeral } from '../src/techTree/tiers.ts';
import { AIRCRAFT_ASSETS_FILE, PREVIEW_AIRCRAFT } from '../src/vehicles/previewVehicles.ts';
import {
  HERO_CAMERA, HERO_ENCODE, HERO_FLAG, HERO_FLAG_FACING, HERO_FRAME, HERO_LIGHTS, HERO_MANIFEST_FILE,
  HERO_POLICY_VERSION, HERO_POSE, HERO_PUBLIC_DIR, HERO_RUNGS,
} from '../src/ui/heroCardPolicy.ts';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const HERO_DIR = resolve(ROOT, 'public', HERO_PUBLIC_DIR);
export const HERO_MANIFEST_PATH = resolve(HERO_DIR, HERO_MANIFEST_FILE);
const ICONS_DIR = resolve(ROOT, 'public/icons');
export const FLAG_SVG_DIR = resolve(ROOT, 'node_modules/flag-icons/flags/4x3');

export const sha = (bytes, n = 12) => createHash('sha256').update(bytes).digest('hex').slice(0, n);

let records = null;
/** The fleet as the tank-asset manifest records it: id -> { name, nation, flag, tier, geometryHash, lookSha }. */
export function fleetRecords() {
  if (records) return records;
  const manifest = readTankAssets(ICONS_DIR);
  records = new Map();
  for (const [id, row] of Object.entries(manifest.tanks)) {
    records.set(id, Object.freeze({
      id,
      name: row.label?.displayName || row.name || id,
      shortName: row.label?.shortName || row.label?.displayName || row.name || id,
      nation: row.nation,
      flag: flagIconCode(row.nation),
      tierNumeral: tierNumeral(id),
      geometryHash: row.geometryHash || '',
      lookSha: String(row.assets?.angle?.sha256 || '').slice(0, 12),
    }));
  }
  // (endscreen-modes-275) the preview aircraft (vehicles/previewVehicles.ts) are fleet vehicles of their own kind: a card
  // each, keyed on their renders (tools/genAircraftAssets.mjs, public/icons/aircraft-assets.json) as a tank on its row
  const aircraftPath = resolve(ICONS_DIR, AIRCRAFT_ASSETS_FILE);
  const aircraft = existsSync(aircraftPath) ? JSON.parse(readFileSync(aircraftPath, 'utf8')).aircraft ?? {} : {};
  for (const [id, row] of Object.entries(aircraft)) {
    const known = PREVIEW_AIRCRAFT[id];
    if (!known) continue;
    records.set(id, Object.freeze({
      id, kind: 'aircraft', name: known.label, shortName: known.label, nation: known.nation, flag: flagIconCode(known.nation),
      tierNumeral: '', geometryHash: row.geometryHash || '', lookSha: String(row.assets?.angle?.sha256 || '').slice(0, 12),
    }));
  }
  return records;
}

/** Every fleet id, in the tank-asset manifest's order. */
export function fleetIds() {
  return [...fleetRecords().keys()];
}

/** The tank layer's policy fingerprint: the numbers the GPU render and the encode read. */
export function tankPolicyKey() {
  return sha(JSON.stringify({ v: HERO_POLICY_VERSION, camera: HERO_CAMERA, pose: HERO_POSE, lights: HERO_LIGHTS, frame: HERO_FRAME, encode: HERO_ENCODE, rungs: HERO_RUNGS }));
}

/** The flag layer's policy fingerprint (the cloth, its facing layout and the encode). */
export function flagPolicyKey() {
  return sha(JSON.stringify({ v: HERO_POLICY_VERSION, flag: HERO_FLAG, facing: HERO_CAMERA.facing, layout: HERO_FLAG_FACING[HERO_CAMERA.facing], encode: HERO_ENCODE, rungs: HERO_RUNGS }));
}

/** A tank row's input fingerprint, in the manifest's `in` order: [geometryHash, look sha]; the flag code is `flag`. */
export function tankInputs(record) {
  return [record.geometryHash, record.lookSha];
}

/** A flag layer's input fingerprint: [svg sha, flag policy key]. */
export function flagInputs(code) {
  return [sha(readFileSync(resolve(FLAG_SVG_DIR, `${code}.svg`))), flagPolicyKey()];
}

export function readHeroManifest(path = HERO_MANIFEST_PATH) {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * The plan: stale tank ids and flag codes with reasons, the ids the manifest holds that the fleet
 * no longer has, and whether the policy moved (every row stale: the renderer then needs --all).
 * `roster` (the production ids, tools/production-roster.mjs): each one the tank-asset manifest has no row for is
 * `unrowed`, since no card can be keyed or rendered for it until the icons step writes its row. `fleet` and the policy
 * key are injectable for the receipt's planted cases (tools/picture-dependents.selftest.mjs).
 */
export function planHeroCards({ manifest = readHeroManifest(), fleet = fleetRecords(), roster = null, tankKey = tankPolicyKey() } = {}) {
  const policyMoved = !!manifest && manifest.tankPolicyKey !== tankKey;
  const unrowed = roster ? roster.filter((id) => !fleet.has(id)) : [];
  const stale = [];
  for (const record of fleet.values()) {
    const row = manifest?.tanks?.[record.id];
    const why = [];
    if (!row) why.push('no card');
    else {
      if (policyMoved) why.push('policy');
      const want = tankInputs(record);
      const [geometry, look] = row.in || [];
      if (geometry !== want[0]) why.push(`geometry ${geometry || '-'} -> ${want[0]}`);
      if (look !== want[1]) why.push(`look ${look || '-'} -> ${want[1]}`);
      if (row.flag !== record.flag) why.push(`flag ${row.flag || '-'} -> ${record.flag}`);
    }
    if (why.length) stale.push({ id: record.id, why });
  }
  const codes = [...new Set([...fleet.values()].map((record) => record.flag))].sort();
  const flags = [];
  for (const code of codes) {
    const want = flagInputs(code);
    const have = manifest?.flags?.[code]?.in || [];
    const why = [];
    if (!manifest?.flags?.[code]) why.push('no layer');
    else {
      if (have[0] !== want[0]) why.push(`svg ${have[0] || '-'} -> ${want[0]}`);
      if (have[1] !== want[1]) why.push('flag policy');
    }
    if (why.length) flags.push({ code, why });
  }
  const extra = Object.keys(manifest?.tanks || {}).filter((id) => !fleet.has(id));
  return { stale, flags, extra, unrowed, policyMoved, tankPolicyKey: tankKey, flagPolicyKey: flagPolicyKey(), codes };
}

/** True when the plan holds anything for the chain to do (or, for `unrowed`, for the icons step). */
export const heroPlanDue = (plan) => !!(plan.stale.length || plan.flags.length || plan.extra.length || plan.unrowed.length);

if (import.meta.url === `file://${process.argv[1]}`) {
  const plan = planHeroCards({ roster: await productionTankIds() });
  const args = process.argv.slice(2);
  if (args.includes('--ids-only')) {
    console.log(plan.stale.map((row) => row.id).join(','));
  } else {
    console.log(`[hero-plan] ${plan.stale.length} stale of ${fleetIds().length} ids; ${plan.flags.length} stale flag layers of ${plan.codes.length}${plan.policyMoved ? '; POLICY MOVED (render needs --all)' : ''}`);
    for (const row of plan.stale.slice(0, 40)) console.log(`  ${row.id}: ${row.why.join(', ')}`);
    if (plan.stale.length > 40) console.log(`  ... ${plan.stale.length - 40} more`);
    for (const row of plan.flags) console.log(`  flag ${row.code}: ${row.why.join(', ')}`);
    for (const id of plan.extra) console.log(`  extra row (not in the fleet): ${id}`);
    for (const id of plan.unrowed) console.log(`  production tank with no tank-asset row (run the icons step): ${id}`);
  }
  if (args.includes('--write')) process.exit(writeHeroCards(plan));
  if (args.includes('--check') && heroPlanDue(plan)) process.exit(1);
}

/**
 * The chain's write: the stale ids' tank layers through genHeroCards --plan (warm while queued, render inside one
 * render hold per browser chunk), then hero-cards-compose ship --plan (CPU: the encodes, flag layers and rows).
 * A moved policy needs an explicit --all render (the owner's call), and an unrowed tank needs the icons step: both refuse.
 */
function writeHeroCards(plan) {
  if (plan.policyMoved) { console.error('[hero-plan] --write: the policy moved; a full re-render needs genHeroCards --all (on request)'); return 2; }
  if (plan.unrowed.length) { console.error(`[hero-plan] --write: ${plan.unrowed.length} production tanks have no tank-asset row; run the icons step first`); return 2; }
  if (!plan.stale.length && !plan.flags.length) return 0;
  const layers = mkdtempSync(join(tmpdir(), 'cot-hero-layers-'));
  try {
    const node = (argv) => spawnSync(process.execPath, argv, { cwd: ROOT, stdio: 'inherit' }).status ?? 1;
    // genHeroCards exits 3 when a hold's alarm stopped it with layers left: --resume continues in a new hold
    let rendered = plan.stale.length ? 3 : 0;
    for (let attempt = 1; rendered === 3 && attempt <= 8; attempt++) {
      rendered = node(['tools/genHeroCards.mjs', '--plan', '--resume', '--out', layers]);
    }
    if (rendered !== 0) return rendered;
    return node(['tools/hero-cards-compose.mjs', 'ship', '--layers', layers, '--plan']);
  } finally {
    rmSync(layers, { recursive: true, force: true });
  }
}
