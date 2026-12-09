// soundCensus.selftest.mjs — the sound census (sfx-coverage-283, S1). Every event a player can hear, in every mode, has a
// row in soundCensus.ts with the recordings it starts. The event list is the code's, not the table's:
//   - every event the audio engine's bindBus and the crew procedure subscribe to;
//   - every event any module emits on the bus (a press, a fact, a notice);
//   - every mode and Air Support event type (modeSounds.ts), and the battle facts (battleMode.ts);
//   - every round motor (weaponAudio.ts RoundMotor) and every aerial rig kind (aerialRig.ts AerialKind).
// It fails on an event with no row, a row for an event the code no longer has (other than a pending one), an event in
// two rows, a heard row with nothing to play, a recording the manifest lacks, a recording a heard row names that no
// source plays, a crew call that is not a line, a quiet row that points at a silent one, and a mode list its rulesets
// disagree with. It prints the pending rows (another lane wires them); `--strict` (or COT_CENSUS_STRICT=1) counts them
// as silent: the lane that merges second runs it so.
// Controls: the same check run on the table less one row, and with one unknown recording, must fail.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { SFX_ASSETS } from './sfxManifest.generated.ts';
import { SOUND_CENSUS, pendingRows } from './soundCensus.ts';
import { WEAPON_ROWS } from './weaponAudio.ts';
import { AIR_EVENT_SOUND, AIR_EVENT_TYPES, MODE_EVENT_SOUND, MODE_EVENT_TYPES } from './modeSounds.ts';
import { AIR_DROP_FALL_S, CONSUMABLE_CUE } from './actionSounds.ts';
import { AUDIO_BATTLE_FACT_EVENTS } from './battleMode.ts';
import { VOICE_LINES } from './voiceLines.ts';
import { GAME_MODE_IDS } from '../sim/gameModeCatalog.ts';
import { matchRulesetFor } from '../sim/matchRuleset.ts';

const root = new URL('../../', import.meta.url);
const read = (file) => readFileSync(new URL(file, root), 'utf8');
const strict = process.argv.includes('--strict') || process.env.COT_CENSUS_STRICT === '1';
const EVENT = String.raw`([a-zA-Z]+:[a-zA-Z_0-9]+)`;

// ---- the events, from the code
const sources = execFileSync('git', ['ls-files', 'src'], { cwd: root, encoding: 'utf8' }).split('\n')
  .filter((file) => file.endsWith('.ts') && !file.includes('selftest'));
const sourceText = new Map(sources.map((file) => [file, read(file)]));
const engine = sourceText.get('src/audio/audioEngine.ts');
const bindBus = engine.slice(engine.indexOf('function bindBus('));
const heard = new Set();
for (const m of bindBus.matchAll(new RegExp(String.raw`\b(?:on|fact|listen)(?:<[^>]*>)?\(\s*'${EVENT}'`, 'g'))) heard.add(m[1]);
for (const m of sourceText.get('src/audio/crewProcedure.ts').matchAll(new RegExp(String.raw`\b(?:cue|fact)(?:<[^>]*>)?\(\s*'${EVENT}'`, 'g'))) heard.add(m[1]);
const emitted = new Set();
for (const text of sourceText.values()) {
  for (const m of text.matchAll(new RegExp(String.raw`\bemit\(\s*'${EVENT}'`, 'g'))) emitted.add(m[1]);
  // a key chosen between two events (matchModeWorldPresentation's pickups)
  for (const m of text.matchAll(new RegExp(String.raw`\? '${EVENT}' : '${EVENT}'`, 'g'))) { emitted.add(m[1]); emitted.add(m[2]); }
}
const typeUnion = (file, name) => {
  const m = sourceText.get(file).match(new RegExp(String.raw`type ${name} = ([^;]+);`));
  assert.ok(m, `${file} declares ${name}`);
  return [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]);
};
const derived = new Set([
  ...heard, ...emitted,
  ...MODE_EVENT_TYPES.map((type) => `mode:${type}`), ...AIR_EVENT_TYPES.map((type) => `mode:${type}`),
  ...AUDIO_BATTLE_FACT_EVENTS,
  ...typeUnion('src/audio/weaponAudio.ts', 'RoundMotor').map((kind) => `motor:${kind}`),
  ...typeUnion('src/audio/aerialRig.ts', 'AerialKind').map((kind) => `aerial:${kind}`),
]);
assert.ok(heard.size > 50 && emitted.size > 80, `the derivation reads the code (${heard.size} heard, ${emitted.size} emitted)`);

// ---- the abilities, from each mode's rules
const ABILITY = {
  jump: (r) => r.jumpMps != null, turbo: (r) => !!r.turbo, airSpin: (r) => !!r.airSpin, sword: (r) => !!r.sword,
  airSupport: (r) => !!r.airSupport, drone: (r) => r.aerial === 'drone', gunship: (r) => r.aerial === 'gunship',
  consumables: (r) => !!r.consumables, respawn: (r) => r.respawnS != null, infection: (r) => !!r.infection,
  gunGame: (r) => !!r.gunGame, horde: (r) => !!r.horde, assault: (r) => !!r.assault, ball: (r) => !!r.ball,
};
const rulesets = new Map(GAME_MODE_IDS.map((mode) => [mode, matchRulesetFor(mode)]));
const modesWith = (abilities) => GAME_MODE_IDS.filter((mode) => abilities.some((a) => ABILITY[a](rulesets.get(mode))));

// ---- the recordings a row names
const shipped = new Set(Object.keys(SFX_ASSETS));
const literal = new Set();
for (const text of sourceText.values()) for (const m of text.matchAll(/'([a-z0-9_]+)'/g)) literal.add(m[1]);
const voiceLines = new Set(Object.keys(VOICE_LINES));
function tableIds(row) {
  switch (row.table) {
    case 'WEAPON_ROWS':
      return Object.values(WEAPON_ROWS).flatMap((w) => [w.close, w.far, w.own, w.interior]).filter(Boolean);
    case 'CONSUMABLE_CUE':
      return Object.values(CONSUMABLE_CUE).map((cue) => cue.sound);
    case 'MODE_EVENT_SOUND':
    case 'AIR_EVENT_SOUND': {
      const table = row.table === 'MODE_EVENT_SOUND' ? MODE_EVENT_SOUND : AIR_EVENT_SOUND;
      return row.events.flatMap((event) => table[event.replace(/^mode:/, '')]?.ids ?? []);
    }
    default: return [];
  }
}

/** Every problem with a census against the code (an empty list: it holds). */
export function censusFindings(rows) {
  const problems = [];
  const rowOf = new Map();
  for (const row of rows) {
    for (const event of row.events) {
      if (rowOf.has(event)) problems.push(`${event} is in two rows`);
      rowOf.set(event, row);
      if (!derived.has(event) && !row.pending) problems.push(`${event}: no code emits or hears it (a stale row)`);
    }
  }
  for (const event of [...derived].sort()) if (!rowOf.has(event)) problems.push(`${event}: no census row (MISSING)`);
  const isHeard = (row) => !!row && !row.pending && (row.ids?.length > 0 || !!row.table);
  for (const row of rows) {
    const name = row.events.join(',');
    const quiet = !row.ids && !row.table;
    if (row.pending) {
      if (!row.ids?.length) problems.push(`${name}: a pending row names no target recording`);
    } else if (quiet) {
      if (!row.heardAs && !row.why && !row.voice?.length) problems.push(`${name}: nothing plays and no reason is given (SILENT)`);
      if (row.heardAs && !isHeard(rowOf.get(row.heardAs))) problems.push(`${name}: heard as ${row.heardAs}, which plays nothing`);
    } else if (row.ids && row.ids.length === 0 && !row.table) problems.push(`${name}: a heard row with nothing to play (SILENT)`);
    if (row.table) {
      for (const event of row.events) {
        const type = event.replace(/^mode:/, '');
        if (row.table === 'MODE_EVENT_SOUND' && !Object.hasOwn(MODE_EVENT_SOUND, type)) problems.push(`${event}: not in MODE_EVENT_SOUND`);
        if (row.table === 'AIR_EVENT_SOUND' && !Object.hasOwn(AIR_EVENT_SOUND, type)) problems.push(`${event}: not in AIR_EVENT_SOUND`);
      }
    }
    for (const id of [...(row.ids ?? []), ...(row.current ?? []), ...tableIds(row)]) {
      if (!shipped.has(id)) problems.push(`${name}: ${id} is not in the manifest`);
    }
    // a heard row's recordings are played by some source (a pending row's targets are the other lane's to wire)
    if (!row.pending) for (const id of row.ids ?? []) if (!literal.has(id)) problems.push(`${name}: ${id} is named by no source (declared, never played)`);
    for (const line of row.voice ?? []) if (!voiceLines.has(line)) problems.push(`${name}: ${line} is not a crew line`);
    if (row.ability) {
      const want = modesWith([row.ability].flat()).sort();
      const have = [...(row.modes ?? [])].sort();
      if (JSON.stringify(want) !== JSON.stringify(have)) problems.push(`${name}: modes ${have.join(' ')} but the rulesets give ${want.join(' ')}`);
    } else if (row.modes) problems.push(`${name}: a mode list with no ability to check it against`);
  }
  return problems;
}

// ---- the census holds
const findings = censusFindings(SOUND_CENSUS);
assert.deepEqual(findings, [], `the census holds against the code:\n  ${findings.join('\n  ')}`);

// ---- controls: a census missing one mapping, or naming a recording the manifest lacks, fails
const dropped = SOUND_CENSUS.find((row) => row.events.includes('tank:jump'));
const less = censusFindings(SOUND_CENSUS.filter((row) => row !== dropped));
assert.ok(less.some((p) => p.startsWith('tank:jump: no census row')), 'control: the census less its tank:jump row fails');
const unknown = censusFindings(SOUND_CENSUS.map((row) => row === dropped ? { ...row, ids: ['rocket_jump_unbuilt'] } : row));
assert.ok(unknown.some((p) => p.includes('rocket_jump_unbuilt is not in the manifest')), 'control: a recording the manifest lacks fails');

// ---- an air drop's fall is the sim's: the crate lands on the engine's clock where the sim lands it
const land = sourceText.get('src/sim/matchModes.ts').match(/airDrop:true[^}]*landAtS:timeS\+(\d+(?:\.\d+)?)/);
assert.ok(land, 'sim/matchModes.ts lands an air drop at a fixed time after its release');
assert.equal(Number(land[1]), AIR_DROP_FALL_S, 'actionSounds.ts AIR_DROP_FALL_S is the sim\'s fall (matchModes landAtS)');

// ---- per mode: what it can be heard doing
const lines = [];
for (const mode of GAME_MODE_IDS) {
  const rows = SOUND_CENSUS.filter((row) => !row.ability || row.modes?.includes(mode));
  const own = SOUND_CENSUS.filter((row) => row.ability && row.modes?.includes(mode)).flatMap((row) => row.events);
  lines.push(`  ${mode.padEnd(18)} ${String(rows.reduce((n, row) => n + row.events.length, 0)).padStart(3)} events; its own: ${own.join(' ') || '-'}`);
}
const pending = pendingRows();
const pendingIds = pending.flatMap((row) => row.ids);
console.log(lines.join('\n'));
console.log(`  pending: ${pending.length} rows (${pending.flatMap((r) => r.events).join(' ')}), ${pendingIds.length} recordings for ${[...new Set(pending.map((r) => r.pending))].join(' ')}`);
if (strict) assert.equal(pending.length, 0, `--strict: ${pending.length} pending rows count as SILENT (${pending.flatMap((r) => r.events).join(', ')})`);
console.log(`soundCensus.selftest: ${derived.size} events from the code (${heard.size} heard, ${emitted.size} emitted), ${SOUND_CENSUS.length} rows over ${GAME_MODE_IDS.length} modes; `
  + `${pending.length} pending${strict ? ' (strict: none allowed)' : ''}; the controls fail as they must — PASS`);
