#!/usr/bin/env node
// Re-anchor fleet takes the motion search found no plan for (fleet-roster.json): each moves to the next free anchor on its
// own battlefield, one 150 m from every other fleet take there and 30 m from any anchor already tried for it, keeping its
// number, hero, hour, template, cast, paint and titles (they name the map, which stays). The anchors tried are kept in
// fleet-rejects.json, so a later run never offers them again. A take with no anchor left on its map is reported.
//   node tools/media-r5/fleet-replan.mjs <n,n,...> [--spacing=150] [--features=<dir>]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { anchorsFinder } from './fleet-anchors.mjs';
import { surveyDirectory } from './paths.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const FEATURES = arg('features') ?? surveyDirectory(); // paths.mjs: MEDIA_R5_FEATURES, else this tool's own dumps
const ROSTER = join(HERE, 'fleet-roster.json'), REJECTS = join(HERE, 'fleet-rejects.json');
const SPACING = Number(arg('spacing') ?? 150);
const want = new Set((process.argv[2] ?? '').split(',').filter(Boolean).map(Number));
const roster = JSON.parse(readFileSync(ROSTER, 'utf8'));
const rejects = existsSync(REJECTS) ? JSON.parse(readFileSync(REJECTS, 'utf8')) : {};
const { anchorsOf } = anchorsFinder(FEATURES);
const moved = [], stuck = [];
for (const r of roster.filter((x) => want.has(x.n))) {
  const tried = (rejects[r.hero] ??= []);
  if (!tried.some(([x, z]) => x === r.anchor[0] && z === r.anchor[1])) tried.push(r.anchor); // a rerun records a set once
  const others = roster.filter((x) => x.map === r.map && x.n !== r.n).map((x) => x.anchor);
  const spot = anchorsOf(r.map).find(([x, z]) => others.every(([ox, oz]) => Math.hypot(ox - x, oz - z) > SPACING)
    && rejects[r.hero].every(([rx, rz]) => Math.hypot(rx - x, rz - z) > 30));
  if (!spot) { stuck.push(`s${r.n} ${r.hero} (${r.map})`); continue; }
  r.anchor = [spot[0], spot[1]];
  r.heading = spot[2];
  moved.push(`s${r.n}`);
}
writeFileSync(ROSTER, `${JSON.stringify(roster, null, 1)}\n`);
writeFileSync(REJECTS, `${JSON.stringify(rejects, null, 1)}\n`);
// a moved take drops its motion plan: a plan fits its take's set (fleet-plan.mjs drops a re-planned take's the same way)
const MOTION_FILE = join(HERE, 'site50-motion.json');
if (moved.length && existsSync(MOTION_FILE)) {
  const plan = JSON.parse(readFileSync(MOTION_FILE, 'utf8'));
  for (const id of moved) delete plan[Number(id.slice(1))];
  writeFileSync(MOTION_FILE, `${JSON.stringify(plan, null, 1)}\n`);
}
console.log(`[fleet-replan] re-anchored ${moved.length}: ${moved.join(' ')}${stuck.length ? `; no anchor left: ${stuck.join(', ')}` : ''}`);
