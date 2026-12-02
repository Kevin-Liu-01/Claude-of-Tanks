// minimap-plates.selftest.mjs — the minimap plates' index tells a current plate from a stale one with no browser
// (arch-36, the regen chain's minimaps dependent; tools/minimap-plates.mjs).
// Pass rules, written before measuring (~/cot-lanes/arch-governance/r36/PASS-RULES.md, D1 and D2):
// D1 a plate is current when its row's worldKey is the collision step's recorded in-key for its map and its bytes are the
//    row's. Control: plates placed today read current. One map's key moved reads that map alone stale; changed bytes, a
//    missing row, a map with no recorded key and a row for a retired map each read stale. (arch-37) So does a client
//    version (the game's copy of the digests) that is not its row's, or one for a retired map.
// D2 placing a plate writes its file only when its bytes changed and stamps its row; the index keeps registry maps only.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CLIENT_VERSIONS, PLATES_DIR, placePlate, readPlates, stalePlates, worldKeys, writePlates } from './minimap-plates.mjs';

const root = mkdtempSync(join(tmpdir(), 'cot-minimap-plates-'));
const manifest = (keys) => {
  mkdirSync(join(root, 'release'), { recursive: true });
  writeFileSync(join(root, 'release/fingerprints.tsv'), `#schema 1\n${Object.entries(keys).map(([map, key]) => `key\tcollision\t${map}\t${key}\tout${map}`).join('\n')}\n`);
};
try {
  mkdirSync(join(root, PLATES_DIR), { recursive: true });
  const maps = ['alpha', 'bravo', 'charlie'];
  manifest({ alpha: 'k1', bravo: 'k2', charlie: 'k3' });
  assert.deepEqual(worldKeys(root), { alpha: 'k1', bravo: 'k2', charlie: 'k3' }, 'setup: the collision in-keys read from the manifest');
  const index = readPlates(root);
  for (const map of maps) assert.equal(placePlate(root, index, map, Buffer.from(`plate ${map}`)), true, `D2: ${map}'s new plate is written`);
  writePlates(root, index, maps);

  // D1
  const stale = () => stalePlates(root, maps).map(({ map, why }) => `${map}: ${why}`);
  assert.deepEqual(stale(), [], 'D1 control: plates placed today read current');
  const clientFile = join(root, CLIENT_VERSIONS), client = readFileSync(clientFile, 'utf8');
  assert.deepEqual(Object.keys(JSON.parse(client)), maps, 'D2: the index writes the game\'s versions beside it');
  writeFileSync(clientFile, client.replace(JSON.parse(client).bravo, '000000000000'));
  assert.deepEqual(stale(), [`bravo: its client version is not its row's digest (${CLIENT_VERSIONS})`], 'D1: a client version off its row reads stale');
  writeFileSync(clientFile, JSON.stringify({ ...JSON.parse(client), zulu: '000000000000' }));
  assert.deepEqual(stale(), [`zulu: a client version for a map no longer in the registry (${CLIENT_VERSIONS})`], 'D1: a retired map\'s client version reads stale');
  writeFileSync(clientFile, client);
  manifest({ alpha: 'k1', bravo: 'k2-moved', charlie: 'k3' });
  assert.deepEqual(stale(), ['bravo: its world moved (baked on k2, now k2-moved)'], 'D1: one map\'s world moved reads that map alone stale');
  manifest({ alpha: 'k1', bravo: 'k2', charlie: 'k3' });
  writeFileSync(join(root, PLATES_DIR, 'charlie.webp'), 'repainted');
  assert.deepEqual(stale(), ['charlie: the plate is not the bytes its row records'], 'D1: other bytes than the recorded read stale');
  writeFileSync(join(root, PLATES_DIR, 'charlie.webp'), 'plate charlie');
  assert.deepEqual(stalePlates(root, [...maps, 'delta']).map(({ map }) => map), ['delta'], 'D1: a map with no recorded key reads stale');
  manifest({ alpha: 'k1', bravo: 'k2', charlie: 'k3', delta: 'k4' });
  assert.deepEqual(stalePlates(root, [...maps, 'delta']).map(({ why }) => why), ['no row in the plate index'], 'D1: a map with no row reads stale');
  assert.deepEqual(stalePlates(root, ['alpha', 'bravo']).map(({ map, why }) => `${map}: ${why}`), ['charlie: a row for a map no longer in the registry'],
    'D1: a retired map\'s row reads stale');

  // D2
  const file = join(root, PLATES_DIR, 'alpha.webp');
  utimesSync(file, new Date(0), new Date(0));
  assert.equal(placePlate(root, index, 'alpha', Buffer.from('plate alpha')), false, 'D2: the same bytes are not rewritten');
  assert.equal(statSync(file).mtimeMs, 0, 'D2: the unchanged plate keeps its file');
  manifest({ alpha: 'k1b', bravo: 'k2', charlie: 'k3' });
  assert.equal(placePlate(root, index, 'alpha', Buffer.from('plate alpha v2')), true, 'D2: changed bytes are written');
  writePlates(root, index, ['alpha', 'bravo']);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(root, PLATES_DIR, 'plates.json'), 'utf8')).plates), ['alpha', 'bravo'], 'D2: a retired map\'s row drops out');
  assert.equal(readPlates(root).plates.alpha.worldKey, 'k1b', 'D2: the row is stamped with today\'s world key');
  assert.deepEqual(stalePlates(root, ['alpha', 'bravo']), [], 'D2: after the re-bake every plate reads current');
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log('minimap-plates.selftest: PASS (D1 a moved world, other bytes, a missing row or key and a retired row read stale, control: today\'s '
  + 'plates read current; D2 unchanged bytes are not rewritten, changed ones are and their row is stamped, retired rows drop)');
