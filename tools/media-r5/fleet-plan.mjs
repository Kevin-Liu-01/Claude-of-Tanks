#!/usr/bin/env node
// The fleet takes' plan (owner 2026-10-12: "make a special video for all tanks since it shouldnt be too hard on a wider
// variety of maps and use that everywhere"): every production vehicle that leads none of the site takes (the fifty and
// the owner's nine) leads one of its own. Writes tools/media-r5/fleet-roster.json, which site50.mjs turns into FLEET:
//  - the battlefield: all 33 maps, each holding at most its even share plus one (fleetMapCap), each nation on the ground it fights on (FIELDS), the maps the
//    fifty never used first;
//  - the set: an anchor the battlefield's own records leave room for (flat, dry, clear for the column and the 90 m ahead
//    where its enemy stands, off the edge, lived-in around), on a road when one passes, 150 m from the map's other takes;
//  - the hour: mostly day, then golden, sunset, morning and night (a night take carries a flare);
//  - the action: one of the fifty's best-scored takes (wave m3, the lower critic counting) as the template for its
//    effects, still and kind; the motion search then plans its routes and lens on its own set;
//  - the cast: allies of its own nation and era, foes of an opposing one (no model on both sides: the Studio paints per
//    model); the paint: the tank's own signature scheme, else its nation's stock coat, the foes their own;
//  - the titles in English and Chinese, from the action and the map's own names (map.<id> in the catalogs).
//   node tools/media-r5/fleet-plan.mjs --fresh [--features=<dir>] [--only=<hero,...>]   (deterministic; afresh after a survey)
//   node tools/media-r5/fleet-plan.mjs --append [--only=<hero,...>]   a take for each production vehicle the roster and the
//     site takes lack (2026-10-27: the Type 10 Dozer, added after the roster): its set 150 m from the map's takes, each map's
//     count kept, numbered on after every take number in use (225-252 are the combat round's and the duels'); the
//     roster's takes and their motion plans stay as they are; an --only hero the roster already holds is planned again
//     against the rest, keeping its number (two lanes appending at once each miss the other's takes: 265's Centurion
//     Mk 5/1 Aust on the Qinglong's copper_mesa set, an eighth take there)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../../src/vehicles/tankFactory.ts';
import { PRODUCTION_TANK_IDS, TANK_SPECS } from '../../src/vehicles/specs.ts';
import { signatureCamoPatternId, stockCamoPatternIdFor } from '../../src/vehicles/camoPolicy.ts';
import { MAP_IDS } from '../../src/world/maps/mapIds.ts';
import { anchorsFinder } from './fleet-anchors.mjs';
import { CAST_NAMES } from './cast.mjs';
import { COMBAT, DUELS, FLEET, OWNER_NINE, SHOTS, siteScene } from './site50.mjs';
import { FLEET_SPACE_MAPS, fleetMapCap } from './fleet-cap.mjs';
import { sceneInCurrentTankIds } from '../../src/game/tankIdBoundaries.ts';
import { TANK_ID_RENAMES, resolveTankId } from '../../src/vehicles/tankIdAliases.ts';
import { surveyDirectory } from './paths.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = join(HERE, '../..');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const FEATURES = arg('features') ?? surveyDirectory(); // paths.mjs: MEDIA_R5_FEATURES, else this tool's own dumps
const OUT = join(HERE, 'fleet-roster.json');
// the sets fleet-replan.mjs tried for a hero and found no motion for (fleet-rejects.json): a replan (--only) offers none of
// them again (the next free set on that battlefield, else the next map with room; 280: leo2a7dk and semel, whose
// cliffbridge sets fleet-replan had exhausted, were offered the same two sets back until this)
const REJECTS = JSON.parse(existsSync(join(HERE, 'fleet-rejects.json')) ? readFileSync(join(HERE, 'fleet-rejects.json'), 'utf8') : '{}');
const rejected = (id, [x, z]) => (REJECTS[id] ?? []).some(([rx, rz]) => Math.hypot(rx - x, rz - z) <= 30);
// the roster's motion plans (site50-motion.json) are keyed by take and fit its anchors: planning afresh moves anchors and
// voids them, so an existing roster is kept unless --fresh (single takes move with fleet-replan.mjs)
const APPEND = process.argv.includes('--append');
if (existsSync(OUT) && !process.argv.includes('--fresh') && !arg('only') && !APPEND) {
  console.log(`[fleet-plan] ${OUT} exists; --fresh plans every take again (and voids their motion plans); fleet-replan.mjs moves single takes; --append adds the vehicles it lacks`);
  process.exit(0);
}
const existing = APPEND && existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : [];
const only = arg('only')?.split(',');
const replanned = new Map(existing.filter((r) => only?.includes(r.hero)).map((r) => [r.hero, r.n]));
const prior = existing.filter((r) => !replanned.has(r.hero));
const FIRST_N = APPEND ? Math.max(...[...SHOTS, ...OWNER_NINE, ...COMBAT, ...DUELS].map((s) => s[0]), ...existing.map((r) => r.n)) + 1 : 60;

// --- who ------------------------------------------------------------------------------------------------------------
const siteHeroes = [...SHOTS, ...OWNER_NINE].map((shot) => [siteScene(shot).actors[0].id, siteScene(shot).meta.id, shot[0] > 50]);
// a vehicle is led as fleet.selftest counts it: by the hero of a take's scene read in today's ids (the roster and the
// site takes keep the ids they were written in); --append counts the roster's takes too
const standing = APPEND ? FLEET.filter(([n]) => ![...replanned.values()].includes(n)) : [];
const led = new Set([...SHOTS, ...OWNER_NINE, ...standing].map((shot) => sceneInCurrentTankIds(siteScene(shot)).actors[0].id));
const heroes = PRODUCTION_TANK_IDS.filter((id) => !led.has(id) && (!only || only.includes(id)));
// The roster writes ids as the take scenes are read (schema 1, sceneInCurrentTankIds), and FOES and CAST_NAMES are in
// that spelling: today's specs and paints are read through the alias layer (asToday), and today's ids are written back in
// that spelling (asWritten; null for a vehicle schema 1 cannot name). Today's type10 is schema 1's type10_x, its type10
// the TK-X.
const asToday = (id) => resolveTankId(id, 1);
const WRITTEN = new Map(TANK_ID_RENAMES.flatMap((m) => Object.keys(m)).filter((k) => asToday(k) !== k).map((k) => [asToday(k), k]));
const asWritten = (id) => (asToday(id) === id ? id : WRITTEN.get(id) ?? null);
const spec = (id) => TANK_SPECS[asToday(id)];
// a spec name a title cannot carry as it is: the Type 10's "(TK-X)" reads as the retired X tier (site50.selftest)
const TITLE_NAMES = { type10: { en: 'Type 10 prototype', zh: 'Type 10 原型车' } };
const nameOf = (id) => TITLE_NAMES[id]?.en ?? CAST_NAMES[id]?.[0] ?? spec(id).name;
const zhNameOf = (id) => TITLE_NAMES[id]?.zh ?? nameOf(id);
const EAST = new Set(['Russia', 'USSR/Russia', 'USSR', 'China']);
const old = (id) => ['cold-war', 'ww2'].includes(spec(id).era);
// the opposing force, by side and era (the source-backed models where the fleet has them)
const FOES = {
  westOld: ['t62mv1_x', 't72b_1987_x', 't64bv1'], westNew: ['t72b3_x', 't90a_x', 't80u_x', 't90m_x', 't72b3m_x'],
  eastOld: ['m60a3', 'chieftain5', 'leo1a5'], eastNew: ['leo2a6_x', 'm1a2_x', 'challenger1_x'],
  chinaOld: ['m60a3', 'type74', 'm48'], chinaNew: ['m1a2_x', 'type10_x', 'k2_x'],
};
const foePool = (id) => {
  const n = spec(id).nation;
  if (n === 'China') return old(id) ? FOES.chinaOld : FOES.chinaNew;
  if (EAST.has(n)) return old(id) ? FOES.eastOld : FOES.eastNew;
  return old(id) ? FOES.westOld : FOES.westNew;
};
const hash = (s) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

// --- where ----------------------------------------------------------------------------------------------------------
// each nation on the ground it fights on; Mars and the Moon take a few of the newest
const FIELDS = {
  Germany: ['polders', 'autumn', 'longleaf', 'verdant', 'frontier', 'ruinspires', 'urban'],
  USA: ['desert', 'badlands', 'copper_mesa', 'airfield', 'frontier', 'steppe'],
  UK: ['coastal', 'saltwind', 'fjord', 'polders', 'railyard'],
  France: ['autumn', 'orchard', 'coastal', 'verdant'],
  Italy: ['caldera', 'cliffbridge', 'orchard'],
  Russia: ['steppe', 'whiteout', 'blackglass', 'foundry', 'winter', 'urban', 'railyard'],
  'USSR/Russia': ['steppe', 'winter', 'blackglass', 'foundry', 'whiteout'],
  USSR: ['winter', 'steppe'],
  China: ['delta', 'mangrove', 'titan_gorge', 'skybridge', 'monsoon'],
  Japan: ['mangrove', 'skybridge', 'cliffbridge', 'monsoon'],
  'South Korea': ['titan_gorge', 'monsoon', 'delta'],
  Poland: ['autumn', 'winter', 'polders', 'longleaf'],
  Sweden: ['whiteout', 'longleaf', 'fjord', 'winter'],
  Israel: ['desert', 'badlands', 'copper_mesa', 'oasis', 'caldera'],
  Ukraine: ['steppe', 'autumn', 'frontier', 'winter'],
};
const SPACE = FLEET_SPACE_MAPS;
const FIFTY_MAPS = new Set(['urban', 'verdant', 'alpine', 'oasis', 'fjord', 'monsoon', 'railyard', 'foundry', 'frontier', 'delta', 'winter', 'orchard', 'reservoir']);
// a battlefield's fleet takes at most: the even share of the vehicles the fleet leads over the maps open to all, plus one
// (fleet-cap.mjs fleetMapCap; 7 until 280)
const siteLed = new Set([...SHOTS, ...OWNER_NINE].map((shot) => sceneInCurrentTankIds(siteScene(shot)).actors[0].id));
const CAP = fleetMapCap(PRODUCTION_TANK_IDS.filter((id) => !siteLed.has(id)).length, MAP_IDS.filter((m) => !SPACE.includes(m)).length);
const EN = JSON.parse(readFileSync(join(ROOT, 'src/ui/i18nCatalog.en-US.json'), 'utf8'));
const ZH = JSON.parse(readFileSync(join(ROOT, 'src/ui/i18nCatalog.zh-CN.json'), 'utf8'));
const cat = (c, id) => c[`map.${id}`] ?? c.map?.[id];
const mapName = (id) => ({ en: cat(EN, id) ?? id, zh: cat(ZH, id) ?? cat(EN, id) ?? id });

const { anchorsOf } = anchorsFinder(FEATURES);
const rad = (d) => d * Math.PI / 180;

// --- what -----------------------------------------------------------------------------------------------------------
// the fifty's best by wave m3 (the lower critic counting), with the action each one shows (kill: its first round
// knocks out foe0)
const TEMPLATES = [
  [20, 'returnFire'], [7, 'shellfire'], [21, 'assault'], [23, 'hold'], [24, 'kill'], [39, 'fires'], [26, 'onTheMove'],
  [6, 'artillery'], [49, 'column'], [38, 'kill'], [19, 'fires'], [18, 'kill'], [5, 'column'], [4, 'column'],
  [36, 'kill'], [29, 'kill'], [27, 'kill'],
];
const NIGHT_TEMPLATES = [[33, 'night'], [18, 'kill'], [38, 'kill']];
const HOURS = ['day', 'golden', 'day', 'morning', 'day', 'sunset', 'day', 'night', 'day', 'golden'];
const article = (name) => (/^[AEIOU]/i.test(name) || /^[FHLMNRSX](?=[A-Z0-9-]|$)/.test(name) ? 'An' : 'A');
const a = (name) => `${article(name)} ${name}`;
const HOUR_EN = { golden: ' in the evening light', sunset: ' at sunset', morning: ' in the morning', night: ' at night', day: '' };
const HOUR_ZH = { golden: '傍晚，', sunset: '日落时分，', morning: '清晨，', night: '夜间，', day: '' };
function titles(action, name, foe, map, time, zhName = name, zhFoe = foe) {
  const m = mapName(map), h = action === 'night' ? '' : HOUR_EN[time];
  const en = {
    returnFire: `${a(name)} returns fire across ${m.en}${h}`, shellfire: `${a(name)} crosses ${m.en} through shellfire${h}`,
    assault: `${a(name)} leads the assault across ${m.en}${h}`, hold: `${a(name)} holds its ground at ${m.en}${h}`,
    kill: `${a(name)} knocks out ${a(foe).replace(/^A/, 'a').replace(/^An/, 'an')} at ${m.en}${h}`, fires: `${a(name)} fires across ${m.en}${h}`,
    onTheMove: `${a(name)} fires on the move at ${m.en}${h}`, artillery: `${a(name)} charges through artillery at ${m.en}${h}`,
    column: `${a(name)} leads the column through ${m.en}${h}`, night: `${a(name)} advances through ${m.en} at night`,
  }[action];
  // the fifty's Chinese style: 一辆 and a space on each side of a Latin name, the hour first
  // (a space only after a Latin name: 一辆 Leopard 2A5 在…, 一辆 Type 10 原型车在…)
  const p = action === 'night' ? '' : HOUR_ZH[time], n = `一辆 ${zhName}${/[A-Za-z0-9)]$/.test(zhName) ? ' ' : ''}`, f = `一辆 ${zhFoe}`;
  const zh = {
    returnFire: `${p}${n}在${m.zh}还击`, shellfire: `${p}${n}冒着炮火穿越${m.zh}`, assault: `${p}${n}率队突击${m.zh}`,
    hold: `${p}${n}在${m.zh}坚守阵地`, kill: `${p}${n}在${m.zh}击毁${f}`, fires: `${p}${n}在${m.zh}开火`,
    onTheMove: `${p}${n}在${m.zh}行进间射击`, artillery: `${p}${n}冒着炮击冲过${m.zh}`, column: `${p}${n}率领纵队穿过${m.zh}`,
    night: `夜间，${n}穿过${m.zh}推进`,
  }[action];
  return { title: { en, zh }, short: { en: `${name}, ${m.en}`, zh: `${zhName}，${m.zh}` } };
}

// --- plan -----------------------------------------------------------------------------------------------------------
const perMap = new Map(MAP_IDS.map((m) => [m, 0]));
const anchorCache = new Map(), taken = new Map();
// --append: the roster's takes hold their maps' counts and sets
for (const r of prior) {
  perMap.set(r.map, (perMap.get(r.map) ?? 0) + 1);
  taken.set(r.map, [...(taken.get(r.map) ?? []), r.anchor]);
}
// its own grounds first, the least used of them first (the fifty's maps count double, the hash breaking ties), then
// every other battlefield with room, so a ground without a clear set passes the tank to the next
const rankedMaps = (id) => {
  const nation = spec(id).nation, prefs = [...(FIELDS[nation] ?? []), ...(spec(id).era === 'next-generation' && hash(id) % 5 === 0 ? SPACE : [])];
  const cost = (m) => perMap.get(m) * (FIFTY_MAPS.has(m) ? 2 : 1) + (hash(`${id}${m}`) % 100) / 1000;
  const open = (list) => list.filter((m) => MAP_IDS.includes(m) && perMap.get(m) < CAP).sort((p, q) => cost(p) - cost(q));
  const own = open(prefs);
  return [...own, ...open(MAP_IDS.filter((m) => !own.includes(m) && !SPACE.includes(m)))];
};
const anchorFor = (map, id) => {
  if (!anchorCache.has(map)) anchorCache.set(map, anchorsOf(map));
  const used = taken.get(map) ?? [], free = anchorCache.get(map).filter((a) => !rejected(id, a));
  const spot = free.find(([x, z]) => used.every(([ux, uz]) => Math.hypot(ux - x, uz - z) > 150))
    ?? free.find(([x, z]) => used.every(([ux, uz]) => Math.hypot(ux - x, uz - z) > 60));
  if (spot) taken.set(map, [...used, spot]);
  return spot ?? null;
};
const allyPool = (id) => PRODUCTION_TANK_IDS.map(asWritten).filter((o) => o && o !== id && spec(o).nation === spec(id).nation && old(o) === old(id));
const roster = [], unplaced = heroes.filter((id) => !asWritten(id));
const order = heroes.map(asWritten).filter(Boolean).sort((p, q) => (spec(p).nation ?? '').localeCompare(spec(q).nation ?? '') || p.localeCompare(q));
for (const [k, id] of order.entries()) {
  let map = null, spot = null;
  for (const m of rankedMaps(id)) { spot = anchorFor(m, id); if (spot) { map = m; break; } }
  if (!spot) { unplaced.push(id); continue; }
  perMap.set(map, perMap.get(map) + 1);
  const time = SPACE.includes(map) ? 'day' : HOURS[(k + hash(id)) % HOURS.length];
  const tpls = time === 'night' ? NIGHT_TEMPLATES : TEMPLATES, [template, action] = tpls[(k * 7 + hash(id)) % tpls.length];
  const tpl = SHOTS.find(([m]) => m === template), tplScene = siteScene(tpl);
  const allies = tplScene.actors.filter((x) => x.name.startsWith('ally')).length;
  const mates = allyPool(id).sort((p, q) => hash(`${id}${p}`) - hash(`${id}${q}`));
  const lineup = [id, ...mates.slice(0, allies)];
  const pool = foePool(id).filter((f) => !lineup.includes(f)), start = hash(id) % pool.length;
  const foes = [...pool.slice(start), ...pool.slice(0, start)].slice(0, Math.max(2, tplScene.actors.filter((x) => x.name.startsWith('foe')).length));
  const paintOf = (who, signature = true) => (signature ? signatureCamoPatternId(asToday(who)) : null)
    ?? stockCamoPatternIdFor(asToday(who), spec(who).nation, spec(who).era);
  const unit = paintOf(id);
  let enemy = paintOf(foes[0]);
  if (enemy === unit) enemy = paintOf(foes[0], false);
  const name = nameOf(id), n = replanned.get(id) ?? FIRST_N + roster.filter((r) => !replanned.has(r.hero)).length;
  roster.push({ n, id: `${id.replace(/_/g, '-')}-${map.replace(/_/g, '-')}`, hero: id, nation: spec(id).nation, era: spec(id).era, map, time,
    anchor: [spot[0], spot[1]], heading: spot[2], template, action, lineup, foes, paint: [unit, enemy],
    ...titles(action, name, nameOf(foes[0]), map, time, zhNameOf(id), zhNameOf(foes[0])) });
}
writeFileSync(OUT, `${JSON.stringify([...prior, ...roster].sort((p, q) => p.n - q.n), null, 1)}\n`);
// a re-planned take that moved drops its motion plan (280: s294's longleaf plan, a route for an ally2 its reservoir set
// has none of, broke siteScene): a plan fits its take's set, and motion-search writes the new one
const MOTION_FILE = join(HERE, 'site50-motion.json');
const movedTakes = roster.filter((r) => { const was = existing.find((e) => e.n === r.n); return was && (was.map !== r.map || was.anchor.join() !== r.anchor.join()); }).map((r) => r.n);
if (movedTakes.length && existsSync(MOTION_FILE)) {
  const plan = JSON.parse(readFileSync(MOTION_FILE, 'utf8'));
  for (const n of movedTakes) delete plan[n];
  writeFileSync(MOTION_FILE, `${JSON.stringify(plan, null, 1)}\n`);
  console.log(`[fleet-plan] moved ${movedTakes.map((n) => `s${n}`).join(' ')}: their motion plans dropped (run motion-search --ids=${movedTakes.join(',')})`);
}
// every production vehicle's own take, for wherever the site shows that tank (site-media.mjs builds fleet/index.json from
// it): its fleet take, else its take among the owner's nine, else the first of the fifty it leads
const TAKES_FILE = join(HERE, 'vehicle-takes.json');
if (APPEND) {
  // the map is keyed in the media record's tank-id schema (tools/media-r5/tank-id-schema.json, fleet-rekey.mjs)
  const record = join(HERE, 'tank-id-schema.json');
  const schema = existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')).tankIdSchema : 1;
  const inRecord = (id) => TANK_ID_RENAMES.slice(0, schema - 1).reduce((f, m) => m[f] ?? f, id);
  const kept = JSON.parse(readFileSync(TAKES_FILE, 'utf8'));
  for (const r of roster) kept[inRecord(r.hero)] = `s${r.n}-${r.id}`;
  writeFileSync(TAKES_FILE, `${JSON.stringify(kept, null, 1)}\n`);
} else {
  const takes = {};
  for (const [hero, id, special] of siteHeroes) if (!special) takes[hero] ??= id;
  for (const [hero, id, special] of siteHeroes) if (special) takes[hero] = id;
  for (const r of roster) takes[r.hero] = `s${r.n}-${r.id}`;
  writeFileSync(TAKES_FILE, `${JSON.stringify(Object.fromEntries(PRODUCTION_TANK_IDS.filter((v) => takes[v]).map((v) => [v, takes[v]])), null, 1)}\n`);
}
const maps = [...new Set(roster.map((r) => r.map))];
console.log(`[fleet-plan] ${roster.length} takes for ${heroes.length} tanks on ${maps.length} maps (${CAP} a map at most) -> ${OUT}`);
console.log(`  per map: ${maps.map((m) => `${m} ${roster.filter((r) => r.map === m).length}`).join(', ')}`);
console.log(`  hours: ${Object.entries(roster.reduce((h, r) => ({ ...h, [r.time]: (h[r.time] ?? 0) + 1 }), {})).map(([t, c]) => `${t} ${c}`).join(', ')}`);
if (unplaced.length) console.log(`  unplaced: ${unplaced.join(', ')}`);
