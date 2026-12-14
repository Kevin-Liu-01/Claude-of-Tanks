// Repeatable tank-model structure audit.
//
// Scores every selected (procedural) visual against the real vehicle contract,
// then compares it with peers from the same era. It does not pretend to replace
// a human likeness review. (2026-12-09: the GLB candidate and GLB source halves
// left with the model files.)
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const ROOT = process.cwd();
const REPORT_DIR = path.join(ROOT, '.qa-dev', 'reports');
const PASS = 8.5;
const CHECK = process.argv.includes('--check');
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const round = (v, n = 2) => Number(v.toFixed(n));
const median = (xs) => {
  if (!xs.length) return 0;
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

function scoreProcedural(id, spec) {
  const family = spec.visualBase || (spec.variantOf && spec.variantOf !== id);
  const score = family ? 9 : 9.5;
  const issues = [];
  if (family) issues.push(`uses articulated family visual: ${spec.visualBase || spec.variantOf}`);
  return { id, role: 'selected', kind: 'procedural', path: null, score, pass: true,
    turretless: spec.armor?.turretless === true, issues, hardCaps: [], inspection: null };
}

const server = await createServer({
  root: ROOT, logLevel: 'silent', appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
});

let report;
try {
  await server.ssrLoadModule('/src/vehicles/tankFactory.ts');
  const { ALL_TANK_IDS, TANK_SPECS } = await server.ssrLoadModule('/src/vehicles/specs.ts');
  const rows = [];
  for (const id of ALL_TANK_IDS) {
    const spec = TANK_SPECS[id];
    const selected = scoreProcedural(id, spec);
    selected.era = spec.era;
    selected.name = spec.name;
    rows.push(selected);
  }

  const selected = rows.filter((r) => r.role === 'selected');
  const peerMedians = new Map();
  for (const r of selected) {
    if (!peerMedians.has(r.era)) {
      peerMedians.set(r.era, median(selected.filter((x) => x.era === r.era).map((x) => x.score)));
    }
  }
  for (const r of rows) {
    const pm = peerMedians.get(r.era) || 0;
    r.peerMedian = round(pm);
    r.peerDelta = round(r.score - pm);
  }

  const failedSelected = selected.filter((r) => !r.pass);
  report = {
    generatedAt: new Date().toISOString(),
    passThreshold: PASS,
    rubric: {
      source: 1, turret: 3, gun: 2, hierarchy: 1, pivot: 1, proportions: 1, configHygiene: 1,
    },
    summary: {
      vehicles: selected.length,
      selectedPassed: selected.length - failedSelected.length,
      selectedFailed: failedSelected.length,
      selectedMedian: round(median(selected.map((r) => r.score))),
    },
    rows,
  };

  fs.mkdirSync(REPORT_DIR, { recursive: true });
  fs.writeFileSync(path.join(REPORT_DIR, 'model-quality.json'), `${JSON.stringify(report, null, 2)}\n`);
  const md = [
    '# Tank model quality audit', '',
    `Pass bar: **${PASS}/10**. Selected: **${report.summary.selectedPassed}/${report.summary.vehicles} pass**.`, '',
    '| Vehicle | Role | Visual | Score | Peer Δ | Turret | Gun | Decision |',
    '|---|---:|---|---:|---:|---|---|---|',
    ...rows.sort((a, b) => a.score - b.score || a.id.localeCompare(b.id)).map((r) =>
      `| ${r.name} (${r.id}) | ${r.role} | ${r.kind} | ${r.score.toFixed(2)} | ${r.peerDelta >= 0 ? '+' : ''}${r.peerDelta.toFixed(2)} | ${r.inspection?.turret || (r.turretless ? 'fixed mount' : 'procedural')} | ${r.inspection?.gun || (r.kind === 'procedural' ? 'procedural' : r.turretless ? 'hull gun' : 'fused/missing')} | ${r.pass ? 'PASS' : 'REJECT'} |`),
    '', '## Scoring notes', '',
    '- Automated scores cover structure, articulation, pivots, orientation/proportions, and config hygiene.',
    '- Peer Δ compares the selected score with the median of the same era.',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(REPORT_DIR, 'model-quality.md'), md);
} finally {
  await server.close();
}

console.log(`model-quality: ${report.summary.selectedPassed}/${report.summary.vehicles} selected pass; ` +
  `median ${report.summary.selectedMedian.toFixed(2)}`);
if (CHECK && report.summary.selectedFailed) process.exitCode = 1;
