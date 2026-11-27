// 279 (era-seat): the generated combat anatomy on the fleet's eraCluster ids, after the drawn-armour seat (eraCassetteSeat.ts).
// gen-combat-anatomy measures every ERA plate face against the drawn build; a face it has to fit, crop or drop floats past
// FLOAT_TOL (its plateFits). Each such face is matched to its cassette (a plate's surfaces are its cassettes in put order)
// and read against the seat census:
// - R1: the Challenger 2E and the Ukrainian Challenger 2 keep all 20 cheek faces (cr2e_turret_era_L/R, 10 a side); no
//   face floats but the named exceptions (CR2_CHEEK_EXCEPTIONS: the outer column the cheek smoke-launcher carrier stands
//   in), and mirror twins come out alike;
// - R2: on every eraCluster id, no face floats whose cassette the census does not name (unseated, held by its twin, no
//   longer off after the turret seat, or a clash in eraCassetteSeatFleet's INTRUSIONS), and mirror twins come out alike.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTank } from './tankFactory.ts';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';

const IDS = ['challenger2e', 'ua_challenger2', 'challenger3', 'leo2a4_v', 'leo2a4m', 'leo2a4_otco', 'leo2_improved',
  'ztz99_longwei', 'amx30b2', 'leo2a6_ua', 'm3a3_bradley', 'm551_sheridan', 'm551a1_tts'];
const CR2 = ['challenger2e', 'ua_challenger2'];
/** Main's ruling (279): cheek #3/#4/#8/#9 stand in the cheek smoke-launcher carrier; Kevin: move the smoke banks (era-clash). */
const CR2_CHEEK_EXCEPTIONS = new Set([3, 4, 8, 9]);
const CR2_CHEEK_REASON = 'authoring clash with the cheek smoke-launcher carrier (challenger.ts:1119), owed to a profile decision';
/** The cassettes a clash runs through (eraCassetteSeatFleet's INTRUSIONS clash rows): named, so they may float. */
const CLASH = [
  { ids: CR2, key: /^cr2e_turret_era_[LR]#[3489]$/ }, { ids: CR2, key: /^cr2e_glacis_era_R#14$/ },
  { ids: ['challenger3'], key: /^c3x_glacis_era_[LR]#12$/ }, { ids: ['m551_sheridan', 'm551a1_tts'], key: /^sheridan_turret_era_[LR]#[123]$/ },
  { ids: ['m551a1_tts'], key: /^m551a1_tts_glacis_era#[89]$/ }, { ids: ['leo2a6_ua'], key: /^ua_skirt_era_[LR]#47$/ },
];
const NAMED_ACTIONS = new Set(['unseated', 'heldByTwin', 'lostOff', 'tooFar']);

const out = mkdtempSync(join(tmpdir(), 'era-seat-anatomy-'));
try {
  execFileSync(process.execPath, ['tools/gen-combat-anatomy.mjs', `--ids=${IDS.join(',')}`, `--out-dir=${out}`], { stdio: 'ignore' });
  const rows = JSON.parse(readFileSync(join(out, 'rows.json'), 'utf8')).rows;
  const centre = (quad) => quad.reduce((c, p) => c.map((v, k) => v + p[k] / quad.length), [0, 0, 0]);
  const named = [], problems = [];
  let faces = 0;
  for (const id of IDS) {
    const row = rows[id];
    assert.ok(row, `${id}: its anatomy row`);
    await betweenBuilds();
    const t = createTank(id, null, { quality: 'high', proceduralOnly: true, geometryReceipt: true, batchStatic: false, camoSeed: 4242 });
    let census;
    try { census = t.root.userData.eraSeat; } finally { t.dispose(); }
    assert.ok(census, `${id}: the seat census`);
    const clusters = new Set(census.rows.map((r) => r.cluster));
    const actionOf = new Map(census.rows.map((r) => [`${r.cluster}#${r.serial}`, r.action]));
    // each floating face of a cassette plate: its cassette is the plate surface nearest its centre
    const outcome = new Map();
    for (const fit of (row.plateFits ?? []).filter((f) => f.kind === 'era' && clusters.has(f.name))) {
      const plate = row.eraPlates.find((p) => p.name === fit.name);
      let serial = -1, best = Infinity;
      plate.surfaces.forEach((quad, k) => {
        const c = centre(quad), d = Math.hypot(c[0] - fit.at[0], c[1] - fit.at[1], c[2] - fit.at[2]);
        if (d < best) { best = d; serial = k; }
      });
      const key = `${fit.name}#${serial}`;
      outcome.set(key, fit.action);
      const cheekException = CR2.includes(id) && /^cr2e_turret_era_[LR]$/.test(fit.name) && CR2_CHEEK_EXCEPTIONS.has(serial);
      const why = cheekException ? CR2_CHEEK_REASON
        : CLASH.some((c) => c.ids.includes(id) && c.key.test(key)) ? 'a clash named in eraCassetteSeatFleet'
          : NAMED_ACTIONS.has(actionOf.get(key)) ? `the census names it ${actionOf.get(key)}` : null;
      if (!why) problems.push(`${id}/${key}: its anatomy face floats (${fit.action}, ${(fit.gapM * 1000).toFixed(0)} mm) and nothing names why (census: ${actionOf.get(key)})`);
      else named.push(`${id}/${key} ${fit.action}: ${why}`);
    }
    // R1: the Challenger 2 cheek keeps 10 faces a side
    if (CR2.includes(id)) {
      for (const side of ['L', 'R']) {
        const plate = row.eraPlates.find((p) => p.name === `cr2e_turret_era_${side}`);
        assert.equal(plate?.surfaces.length, 10, `${id}: cr2e_turret_era_${side} has 10 cheek faces`);
        const dropped = plate.surfaces.filter((_, k) => outcome.get(`cr2e_turret_era_${side}#${k}`) === 'drop' && !CR2_CHEEK_EXCEPTIONS.has(k)).length;
        if (dropped) problems.push(`${id}: cr2e_turret_era_${side} drops ${dropped} face(s) outside the named exceptions`);
      }
    }
    // twins come out alike outside the named exceptions: an _L plate's face k mirrors its _R plate's face k
    const isNamed = (k) => named.some((n) => n.startsWith(`${id}/${k} `));
    for (const plate of row.eraPlates.filter((p) => clusters.has(p.name) && /_L$/.test(p.name))) {
      const twinName = plate.name.replace(/_L$/, '_R');
      if (!clusters.has(twinName)) continue;
      plate.surfaces.forEach((_, k) => {
        const a = `${plate.name}#${k}`, b = `${twinName}#${k}`;
        if (isNamed(a) || isNamed(b)) return;
        if ((outcome.get(a) ?? 'kept') !== (outcome.get(b) ?? 'kept')) problems.push(`${id}/${a}: its anatomy outcome ${outcome.get(a) ?? 'kept'} differs from its twin ${b}'s ${outcome.get(b) ?? 'kept'}`);
      });
    }
    faces += row.eraPlates.filter((p) => clusters.has(p.name)).reduce((n, p) => n + p.surfaces.length, 0);
  }
  for (const line of named) console.log(`  named: ${line}`);
  for (const line of problems) console.log(`  PROBLEM: ${line}`);
  assert.deepEqual(problems, [], `${problems.length} anatomy problem(s), listed above`);
  console.log(`eraCassetteSeatAnatomy: ${IDS.length} ids, ${faces} cassette faces; the Challenger 2 cheeks keep 10 a side; ${named.length} floating faces, each named (${CR2_CHEEK_EXCEPTIONS.size * 4} CR2 cheek exception slots)`);
} finally {
  rmSync(out, { recursive: true, force: true });
}
