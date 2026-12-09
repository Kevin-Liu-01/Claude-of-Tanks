import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { SFX_ASSETS } from './sfxManifest.generated.ts';
import { VOICE_PACKS } from './voiceManifest.generated.ts';
import { VOICE_LINES } from './voiceLines.ts';
import { MAP_SCENES, GARAGE_SCENE, BELL_ASSET } from './environmentScenes.ts';
import { ENGINE_FAMILY_IDS, CREW_LANGUAGES } from './vehicleAudioProfiles.ts';
import { GROUP_PROFILES } from './soundCues.ts';
import { impactAssetIds } from './impactMaterials.ts';
import { MAP_IDS } from '../world/maps/mapIds.ts';
import { LAUNCH_ASSET, WEAPON_ROWS, eventMount, reloadAssets } from './weaponAudio.ts';

const root = new URL('../../public/audio/', import.meta.url);

// ---- every manifest record is complete and its files are on disk.
let bytes = 0;
for (const [id, rec] of Object.entries(SFX_ASSETS)) {
  assert.ok(GROUP_PROFILES[rec.g], `${id}: group ${rec.g} has a playback profile`);
  assert.equal(rec.d.length, rec.n, `${id}: one duration per variant`);
  assert.ok(rec.n >= 1);
  for (let i = 0; i < rec.n; i++) {
    const file = new URL(`sfx/${rec.g}/${id}_${i}.webm`, root);
    assert.ok(existsSync(file), `${id}_${i}.webm exists`);
    bytes += statSync(file).size;
    assert.ok(rec.d[i] > 0.05 && rec.d[i] < 31, `${id}_${i} duration ${rec.d[i]}`);
  }
  if (rec.l) {
    assert.ok(rec.l[0] > 0 && rec.l[1] > rec.l[0], `${id}: loop points ordered`);
    assert.ok(rec.l[1] <= rec.d[0] + 1e-3, `${id}: loop end inside the file`);
  }
  assert.ok(rec.r === 24000 || rec.r === 48000, `${id}: decode rate`);
}
// 20 MB until 2026-10-13; the owner asked for many more sounds (AUD-25, "the more the better"), so the cap rose to
// 28 MB for the destruction, ambience and impact rounds. Files load per battle (the battle set) or on first use, never
// at boot; the long debris and spot sounds ship at 48-56 kbps mono to keep the rise small. 32 MB from 2026-11-03
// (gun-reports-269, the owner: "better cannonn sounds for all calibers"): every bore's close, own, closed-turret and
// distant reports and the weighted reload machinery (+4.4 MB), of which a battle decodes only its roster's bores and
// our own hull's banks. 34 MB from 2026-11-04 (Main's ruling for the 269 audio stack): the three sound lanes measured
// over main's 23.45 MB — gun-reports-269 +7.13 (every bore's reports, reloads and the ear proxy's full slots),
// world-sfx-269 +1.86 (running gear, crashes, roofs, the modes, night life), impact-materials-269 +1.21 (struck parts,
// grazes, near misses) — 33.65 MB. What a player pays is the battle's set, not this sum. 35 MB from 2026-11-05
// (air-support-270: Air Support's call-ins +0.66 MB, decoded only in an Air Support battle; the measured 34.3 MB). The
// rule (DECISIONS 2026-11-05, the russia-152 entry): the cap is the measured sum rounded up to the next MiB, re-derived
// once on each integration tip, never by adding the heads' deltas. 37 MB from 2026-11-09 (russia-152 on main 3f31c66abc):
// the three 152 mm bores' reports (2A83, 2A73, LP-83) and the carousel and bustle loaders' 152 mm reloads, +1.67 MB,
// decoded only when a 152 mm tank is in the battle; the measured sum 37,748,765 B is 29 B over 36 MiB. Re-derived
// on integ/271 (every 271 head with russia-152): 38,080,182 B, 36.3 MiB, so 37 MB stands. 38 MB from 2026-12-08
// (sfx-coverage-283, the owner: "make sure we have sound effects for stuff like our rockets in rocket modes, swinging
// swords, etc"): +999,368 B over its base, by group: melee +403,869 (the 17 sword banks, new), equipment +294,970 (each
// consumable as itself, the scuttle, the sensor switch), vehicle +119,249 (the boosts' rocket motors; jump_launch
// retired), aerial +113,083 (the drone's recall, dock and flat battery, the supply chute), props +35,302 (the range
// reset), mechanism +27,910 (the main gun's drum), ui +11,148 (Turbo ready, the medical cache), weapons -6,163 (one
// rocket's launch and its flight loop; the salvo banks retired). The measured sum 39,079,550 B, 37.27 MiB.
assert.ok(bytes < 38 * 1024 * 1024, `sound-effect payload ${(bytes / 1048576).toFixed(1)} MB within 38 MB`);

// ---- every asset the engine and its rigs ask for exists.
const engine = readFileSync(new URL('./audioEngine.ts', import.meta.url), 'utf8');
const rig = readFileSync(new URL('./vehicleRig.ts', import.meta.url), 'utf8');
const radio = readFileSync(new URL('./crewRadio.ts', import.meta.url), 'utf8');
const literal = /(?:\bplay|library\.has|library\.pick)\('([a-z0-9_]+)'/g;
const referenced = new Set();
for (const source of [engine, rig, radio]) for (const m of source.matchAll(literal)) referenced.add(m[1]);
for (const block of engine.matchAll(/const (?:CORE_BATTLE|PLAYER_HULL|UI_SET|MODE_SET|RADIO_SET) = \[([\s\S]*?)\];/g)) {
  for (const m of block[1].matchAll(/'([a-z0-9_]+)'/g)) referenced.add(m[1]);
}
// every row's report banks (weaponAudio.ts WEAPON_ROWS, gun-reports-269), every missile family's launch, and every
// recording a row's reload can play by any loader make
for (const row of Object.values(WEAPON_ROWS)) for (const id of [row.close, row.far, row.own, row.interior]) if (id) referenced.add(id);
for (const id of Object.values(LAUNCH_ASSET)) referenced.add(id);
for (const row of Object.values(WEAPON_ROWS)) {
  const m = { key: row.key, row, rounds: [], throughGun: false, loadRow: row };
  for (const loader of ['manual', 'carousel_az', 'basket_mz', 'carousel_unmanned', 'bustle', 'fixed_ram', 'ifv_autoloader', 'launcher', 'rocket_rack', 'gunship', 'pylon']) {
    for (const id of reloadAssets(m, loader)) referenced.add(id);
  }
}
assert.ok(eventMount(120, null).row, 'a 120 mm shot keys a row');
for (const m of rig.matchAll(/'((?:track|water|engine|turret|elevation|interior|fire|gear|electric|turbo|net)_[a-z0-9_]+_loop)'/g)) referenced.add(m[1]);
// every impact by material, near miss, spall and debris the engine resolves (impactMaterials.ts, impact-materials-269)
for (const id of impactAssetIds()) referenced.add(id);
for (const id of ['blast_punch_light', 'blast_punch_medium', 'blast_punch_heavy', 'blast_sub', 'hull_thud_sub', 'gear_whine_loop',
  'electric_drive_loop', 'turbo_whistle_loop', 'alarm_fire_loop', 'alarm_ammo', 'heartbeat_loop', 'loading_bed_loop',
  'radio_key_in', 'radio_key_out', 'radio_static_loop', 'strike_track', 'graze_earth', 'ricochet_whine', 'spall_engine',
  'hull_patter_water', 'flyby_shell_crack']) assert.ok(referenced.has(id), `the scan sees ${id}`);
for (const id of referenced) assert.ok(SFX_ASSETS[id], `engine references a shipped asset: ${id}`);
// Every sound is a recording (2026-10-03): no oscillator, synthesized fallback or rendered buffer anywhere in the
// sound engine or the interface, so a missing asset is silent rather than replaced by a tone.
{
  const { readdirSync } = await import('node:fs');
  const sources = readdirSync(new URL('.', import.meta.url)).filter((f) => f.endsWith('.ts')).map((f) => `src/audio/${f}`).concat(['src/ui/hud.ts']);
  for (const file of sources) {
    const text = readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
    assert.ok(!/createOscillator\s*\(/.test(text), `${file} synthesizes no tone`);
  }
  assert.ok(!SFX_ASSETS.muzzle_blast, 'no rendered muzzle blast id');
}
assert.ok(referenced.size > 120, `engine reference scan found ${referenced.size} assets`);
for (const tail of ['open', 'forest', 'urban', 'mountain']) assert.ok(SFX_ASSETS[`tail_${tail}`], `tail_${tail}`);
for (const row of Object.values(WEAPON_ROWS)) if (row.interior) assert.ok(SFX_ASSETS[row.interior], `${row.key}: its closed turret's report ${row.interior}`);

// ---- every powertrain has its full bank, every hull its running gear.
for (const family of ENGINE_FAMILY_IDS) {
  for (const band of ['idle', 'low', 'mid', 'high', 'start', 'stop']) assert.ok(SFX_ASSETS[`engine_${family}_${band}`], `engine_${family}_${band}`);
  for (const band of ['idle', 'low', 'mid', 'high']) assert.ok(SFX_ASSETS[`engine_${family}_${band}`].l, `engine_${family}_${band} loops`);
}
for (const cls of ['light', 'heavy']) for (const surface of ['earth', 'hard', 'sand', 'snow', 'mud']) for (const speed of ['slow', 'fast']) {
  const id = `tracks_${cls}_${surface}_${speed}`;
  assert.ok(SFX_ASSETS[id]?.l, `${id} loops`);
}

// ---- every battlefield has a complete scene.
for (const mapId of MAP_IDS) {
  const scene = MAP_SCENES[mapId];
  assert.ok(scene, `${mapId} has an environment scene`);
  assert.ok(SFX_ASSETS[scene.bed]?.l, `${mapId}: bed ${scene.bed} loops`);
  if (scene.layer) assert.ok(SFX_ASSETS[scene.layer.asset]?.l, `${mapId}: layer ${scene.layer.asset}`);
  for (const [spot] of scene.spots) assert.ok(SFX_ASSETS[spot], `${mapId}: spot ${spot}`);
  assert.ok(scene.flyovers.length >= 1, `${mapId}: the front's aircraft have a sound`);
  for (const [aircraft] of scene.flyovers) assert.ok(SFX_ASSETS[aircraft], `${mapId}: flyover ${aircraft}`);
  if (scene.bells) assert.ok(SFX_ASSETS[BELL_ASSET[scene.bells]], `${mapId}: ${scene.bells} bells ${BELL_ASSET[scene.bells]}`);
}
assert.ok(SFX_ASSETS[GARAGE_SCENE.bed]?.l);
for (const [spot] of GARAGE_SCENE.spots) assert.ok(SFX_ASSETS[spot], `garage spot ${spot}`);

// ---- crew radio: script, catalog and the national packs agree.
const script = JSON.parse(readFileSync(new URL('../../tools/audio/crew-lines.json', import.meta.url), 'utf8'));
const scriptIds = new Set(script.lines.map((line) => line.id));
for (const id of Object.keys(VOICE_LINES)) assert.ok(scriptIds.has(id), `catalog line ${id} is scripted`);
for (const id of scriptIds) assert.ok(VOICE_LINES[id], `scripted line ${id} has radio discipline`);
assert.deepEqual([...script.languages].sort(), [...CREW_LANGUAGES].sort(), 'script languages = crew languages');
for (const lang of CREW_LANGUAGES) {
  const pack = VOICE_PACKS[lang];
  assert.ok(pack, `${lang} voice pack`);
  let langBytes = 0;
  for (const line of script.lines) {
    const takes = pack[line.id];
    assert.ok(takes && takes.length === line[lang].length, `${lang}/${line.id}: ${takes?.length} of ${line[lang].length} takes shipped`);
    takes.forEach((dur, i) => {
      const file = new URL(`voice/${lang}/${line.id}_${i}.webm`, root);
      assert.ok(existsSync(file), `${lang}/${line.id}_${i}.webm`);
      langBytes += statSync(file).size;
      assert.ok(dur > 0.15 && dur < 6, `${lang}/${line.id}_${i} duration ${dur}`);
    });
  }
  // 2.5 MB until 2026-11-03; the owner asked for "more and better voice lines … all the special modes, in all the
  // languages", so crew-lines-269 made a pack 190 lines and 371 takes (up to 3.29 MB) and the cap rose to 3.5 MB. Only
  // the crew's own pack loads, and it decodes at 16 kHz (assetLibrary VOICE_DECODE_HZ). air-support-270's 8 lines made
  // every pack 198 lines and 387 takes; the longest world languages measure up to 3.66 MB (fa; 52.0 MB decoded, from
  // 48.9), so the cap is that rounded up to the next MiB: 4 MiB (crew-languages-270).
  assert.ok(langBytes < 4 * 1024 * 1024, `${lang} pack ${(langBytes / 1048576).toFixed(2)} MB`);
}

console.log(`soundAssets.selftest: ${Object.keys(SFX_ASSETS).length} assets (${(bytes / 1048576).toFixed(1)} MB), ${referenced.size} engine references, ${MAP_IDS.length} scenes, ${CREW_LANGUAGES.length} crew packs × ${scriptIds.size} lines passed`);
