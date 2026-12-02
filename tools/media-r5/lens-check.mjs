// Lens sightlines against the props (2026-10-06, the engine review: a pole, a stall, a tree and roofs taller than the
// footprint check's 12 m hid the hero in six takes that check had passed). The rail is resolved as the lab resolves it
// (ground-relative heights over the smoothed ground, absolute keys kept) and sampled as the Studio plays it
// (sampleCameraRail, every 100 ms, the spline between keys included). At each sample the hero's hull is seen through
// five sightlines — its centre, nose, tail and both flanks — and the sample is blocked when two or more cross a record,
// a canopy or a shrub's crown (world-model.mjs; the crowns since 280, s302) or the lens sits inside one. Low crushable
// cover and low shrubs (under 1.4 m: fences, wire, sandbags, understorey) never block: they lie under the lens or flat
// under a hull. What the hulls crush (the Studio's own plan,
// studioCrush.ts) stops blocking once it falls: a felled tree's canopy is no longer over the road.
import { sampleActorTrack, sampleCameraRail } from '../../src/game/studioTimeline.ts';
import { planStudioCrushes } from '../../src/game/studioCrush.ts';
import { insideRecord, shrubsOnSight, sightBlockers, solidsOf } from './world-model.mjs';
import { hullOf } from './route-check.mjs';
import { cardsAt, fxCards, veilOn } from './fx-veil.mjs';

const LOW_COVER_M = 1.4;
/** A blocker this large against the hero's width on screen hides it (lensReport). */
const MAJOR_SHARE = 0.35;
/** A thing nearer the lens than the hull this large a share of the frame crowds it (media wave m1, 2026-10-07: S04's
 *  burnt truck box covered about 6 % of the frame's bottom at 2 s). */
export const FORE_SHARE = 0.04;
/** The same, counted only inside the foreground zone: the frame's middle 60 % across, from its bottom up to the hull's
 *  screen box. Houses that line a street stand at the frame's sides and stay out of it; a roof or a wreck under the
 *  lens is in it. */
export const FORE_ZONE = 0.03;
/** (280) A thing this near the lens (its nearest point, metres) grazes it: the lens passes beside or under it, and
 *  whatever of it reaches the frame is a blur across the shot (s294: a well's roof at 0.12 m crossed 56 % to all of the
 *  frame, clear of the hero's sightlines). `fore.lens` is the largest share of the frame such a thing covers. */
export const LENS_GRAZE_M = 1;
/** (280) The share of the frame the solids within LENS_GRAZE_M of the lens may cover, together, at any sample. Calibrated
 *  on the three pilots' frames: s294's laundry line 0.17-0.30 at 3.6-3.8 s and its well 0.25 at 4.1 s (0.14 at 4.0 s,
 *  its farther posts uncounted) fail; s307 and s322 graze nothing (0). Set in the fleet's gap, which runs to 0.12 and
 *  resumes at 0.19. A near prop past the metre is no graze: s322's sandbags at 2 m and s294's wagon at 1.7 m crowd the
 *  frame's bottom alike, and FORE_ZONE and the framing score judge that. */
export const LENS_GRAZE_SHARE = 0.15;
/** The samples where a thing at the lens covers more than LENS_GRAZE_SHARE of the frame (take-bars fails a take on one;
 *  the motion search rejects the move). */
export function lensGrazes(report) {
  return (report?.perSample ?? []).filter((p) => (p.fore?.lens ?? 0) > LENS_GRAZE_SHARE)
    .map((p) => ({ tMs: p.tMs, share: p.fore.lens, kind: p.fore.lensKind }));
}
/** Roadside shrines (combat round, 2026-10-13: a wayside cross by the Verdant road covered s225's hero over its last
 *  second while the sightline test passed it, thin as it is): a cross, calvary, shrine, statue, monument, obelisk or
 *  grave in front of the hull counts toward the foreground's cover of it however low or crushable. */
export const ROADSIDE_SHRINE = /cross|calvary|shrine|statue|monument|obelisk|grave/i;
// a conductor counts across the frame's top where it draws this many pixels across at the filmed resolution, FILM_PX
// high (the finals: 1080p films). (2026-10-14 the floor was 3 px, after the telephone line lying against s232's fields
// barely read at 2; 2026-10-15, the coordinator after s229's review 6: the 380 kV line drew 1-3 px across the top of
// every frame where the 3 px floor read it at 0.01 of the frame, so a conductor counts once it draws a pixel wide)
const FILM_PX = Number(process.env.FILM_PX ?? 1080), WIRE_TOP_PX = Number(process.env.WIRE_TOP_PX ?? 1);
/** A lens looking down more than this many degrees flattens a hull into its roof (composition wave c1). */
export const STEEP_DEG = 30;
// the frame-edge rule (2026-10-14, the coordinator on wave f1: 264 of the 672 critic notes on the fleet takes were
// bursts, plumes, guns and second tanks cut by the frame's edge): the safe frame is the inner 94 % each way
export const EDGE_MARGIN = 0.06;
// a burst's reach at its peak as cinematicFx.ts draws it (fireball lobes 3.2-6.2 m x their scale, the smoke round them)
export const BURST_R = { small: 1.8, medium: 2.5, large: 3.5, huge: 7, mixed: 2.2 };

/**
 * The bursts and plumes a take stages, for the frame-edge rule: each burst a sphere at its peak (an explosion by its
 * size, a knockout's fireball over its hull, each barrage shell where cinematicFx.ts barrage() drops it: round the
 * centre from the Studio's 23° seed, walking in over durationS), each plume a column over a burning wreck (following
 * the wreck) or a ground fire, 8 m tall. `at(name, tMs)` is an actor's [x, z].
 */
function framedEffects(scene) {
  const pose = {}, dur = scene.storyboard?.durationMs ?? 0;
  const at = (name, tMs) => {
    const keys = scene.storyboard?.actorTracks?.find((t) => t.actor === name)?.keys;
    if (keys?.length && sampleActorTrack(keys, tMs, pose)) return [pose.x, pose.z];
    const a = scene.actors.find((x) => x.name === name);
    return a ? [a.pos[0], a.pos[1]] : null;
  };
  const xz = (e) => (Array.isArray(e.at) ? (e.at.length >= 3 ? [e.at[0], e.at[2]] : [e.at[0], e.at[1]]) : e.actor ? at(e.actor, e.tMs) : null);
  const bursts = [], plumes = [];
  for (const e of scene.effects ?? []) {
    if (e.type === 'explosion' || e.type === 'tank_kill') {
      const p = xz(e);
      if (!p) continue;
      const size = e.params?.size ?? 'large';
      bursts.push({ kind: e.type === 'tank_kill' ? 'knockout fireball' : `${size} burst`, tMs: e.tMs, x: p[0], z: p[1],
        R: e.type === 'tank_kill' ? 3 : BURST_R[size] ?? 3.5, fromMs: e.tMs + 100, toMs: e.tMs + 500 });
    } else if (e.type === 'barrage' && Array.isArray(e.at)) {
      const count = Math.max(1, Math.min(12, e.params?.count ?? 5)), radius = e.params?.radiusM ?? 10, size = e.params?.size ?? 'mixed';
      const seed = (e.params?.seedDeg || 23) * Math.PI / 180, durS = e.params?.durationS ?? 3;
      const [cx, cz] = e.at.length >= 3 ? [e.at[0], e.at[2]] : e.at;
      for (let i = 0; i < count; i++) {
        const a = seed + (i / count) * Math.PI * 2, d = radius * (0.3 + 0.7 * (((i * 37) % 10) / 10));
        const medium = size === 'medium' || (size === 'mixed' && i % 3 === 0);
        // (the shells' arrivals carry a ±25 % random stagger: the window covers it)
        const delayMs = count > 1 ? (i / (count - 1)) * durS * 1000 : 0;
        bursts.push({ kind: 'barrage shell', tMs: e.tMs + delayMs, x: cx + Math.sin(a) * d, z: cz + Math.cos(a) * d, R: medium ? 2.7 : 2.0,
          fromMs: e.tMs + delayMs * 0.75 + 100, toMs: e.tMs + delayMs * 1.25 + 500 });
      }
    } else if (e.type === 'burning' || e.type === 'fire_field') {
      const p = xz(e);
      if (!p) continue;
      plumes.push({ kind: e.type === 'burning' ? 'smoke column' : 'ground fire', actor: e.type === 'burning' ? e.actor ?? null : null,
        x: p[0], z: p[1], R: e.type === 'fire_field' ? e.params?.radiusM ?? 4 : 1.5, H: 8, fromMs: e.tMs, toMs: dur });
    }
  }
  return { bursts, plumes, at };
}

/**
 * The frame-edge rule (take-bars.mjs fails these faults, motion-search.mjs rejects them; one definition), its hard
 * part: a burst at the hero's fight cut by the safe frame at its peak in two samples or more (`burstSevere`), the
 * hero's muzzle outside the safe frame at one of its shots, an escort a side edge slices for a second. Each fault is
 * { key, detail }: the key names the class (the search's rejection tally), the detail the moment. (2026-10-14: every
 * cut burst failing a take left 1 of batch 4's 39 plans standing, and the search's re-plans under it halved the takes'
 * share in the critics' sweet spot, 0.53 -> 0.28, and stopped three heroes: the rest is frameEdgePenalty's.)
 */
export function frameEdgeFaults(scene, lens) {
  const faults = [], samples = lens?.perSample ?? [];
  if (!samples.length) return faults;
  const cut = new Map();
  for (const q of samples) for (const bi of q.burstSevere ?? []) cut.set(bi, (cut.get(bi) ?? 0) + 1);
  const cutBursts = [...cut].filter(([, n]) => n >= 2).map(([bi]) => lens.bursts?.[bi]).filter(Boolean);
  if (cutBursts.length) faults.push({ key: 'a burst at the fight cut by the frame edge', detail: cutBursts.map((b) => `${b.kind} at ${Math.round(b.tMs)} ms`).join(', ') });
  const nearest = (tMs) => samples.reduce((b, q) => (Math.abs(q.tMs - tMs) < Math.abs(b.tMs - tMs) ? q : b), samples[0]);
  const m = 1 - EDGE_MARGIN, outShots = (scene.effects ?? []).filter((e) => e.type === 'fire' && e.actor === 'hero')
    .map((e) => e.tMs).filter((tMs) => { const q = nearest(tMs); return q?.muzzle && (Math.abs(q.muzzle[0]) > m || Math.abs(q.muzzle[1]) > m); });
  if (outShots.length) faults.push({ key: 'the muzzle outside the safe frame', detail: `at ${outShots.join(', ')} ms` });
  const slicedMs = edgeRunMs(samples, (q) => (q.sliced ?? 0) > 0);
  if (slicedMs >= 1000) faults.push({ key: 'an escort sliced by a side edge', detail: `${slicedMs} ms` });
  return faults;
}

/** The frame-edge rule's soft part, a cost for the motion search's score: half a point for each other burst cut at its
 *  peak (two samples or more; at most two points), and half a point for a plume a side edge slices for a second. */
export function frameEdgePenalty(lens) {
  const samples = lens?.perSample ?? [], cut = new Map();
  for (const q of samples) for (const bi of q.burstCut ?? []) cut.set(bi, (cut.get(bi) ?? 0) + 1);
  const cutBursts = [...cut].filter(([, n]) => n >= 2).length;
  return Math.min(2, 0.5 * cutBursts) + (edgeRunMs(samples, (q) => !!q.plumeCut) >= 1000 ? 0.5 : 0);
}
const edgeRunMs = (samples, hit) => { let r = 0, worst = 0; for (const q of samples) { r = hit(q) ? r + 1 : 0; worst = Math.max(worst, r); } return worst * 100; };

/**
 * When each record the scene's hulls crush falls (ms), by the Studio's plan with each hull's contact rectangle: a
 * collision record when a hull overruns it fast enough, a presentation crushable (a pole) also when a hull's centre
 * comes within the battle's reach (half the hull's length + 0.5 m), whichever is first.
 */
export function crushTimes(scene, model) {
  const sample = {}, idOf = new Map(scene.actors.map((a) => [a.name, a.id]));
  const hulls = (scene.storyboard?.actorTracks ?? []).filter((t) => t.keys?.length).map((t) => {
    const [halfLength, halfWidth] = hullOf(idOf.get(t.actor));
    return {
    halfLength, halfWidth, crushReach: halfLength + 0.5,
    poseAt(tMs, out) {
      if (!sampleActorTrack(t.keys, tMs, sample)) return false;
      out.x = sample.x; out.z = sample.z; out.yawRad = (sample.facingDeg ?? 0) * Math.PI / 180;
      return true;
    },
    };
  });
  const presentation = model.records.filter((r) => r.presentation);
  const props = presentation.map((r) => ({ x: (r.min[0] + r.max[0]) / 2, y: r.min[1], z: (r.min[2] + r.max[2]) / 2, h: r.max[1] - r.min[1] }));
  const times = new Map();
  for (const e of planStudioCrushes(hulls, scene.storyboard?.durationMs ?? 0, model.query, props)) {
    const record = e.record ?? presentation[e.crushable];
    if (!(times.get(record) <= e.tMs)) times.set(record, e.tMs);
  }
  return times;
}

/** The storyboard's camera keys with absolute heights, as lab.mjs resolves a groundRel storyboard. */
export function absoluteShots(scene, model) {
  const sb = scene.storyboard, shots = sb?.shots ?? [];
  if (!sb?.groundRel) return shots;
  const n = Number(sb.groundSmooth ?? 0), H = model.heightAt;
  const gp = shots.map((sh) => H(sh.pos[0], sh.pos[2])), gl = shots.map((sh) => H(sh.lookAt[0], sh.lookAt[2]));
  const avg = (g, i) => { if (!n) return g[i]; let a = 0, c = 0; for (let j = Math.max(0, i - n); j <= Math.min(g.length - 1, i + n); j++) { a += g[j]; c++; } return a / c; };
  return shots.map((sh, i) => sh.absY ? sh : {
    ...sh,
    pos: [sh.pos[0], Math.max(avg(gp, i) + sh.pos[1], gp[i] + 0.25), sh.pos[2]],
    lookAt: [sh.lookAt[0], avg(gl, i) + sh.lookAt[1], sh.lookAt[2]],
  });
}

/** A 2D segment clipped to an axis-aligned box (Liang-Barsky): the part inside, or null. */
function clipSegment(p, q, x0, y0, x1, y1) {
  let t0 = 0, t1 = 1;
  const dx = q[0] - p[0], dy = q[1] - p[1];
  for (const [pp, qq] of [[-dx, p[0] - x0], [dx, x1 - p[0]], [-dy, p[1] - y0], [dy, y1 - p[1]]]) {
    if (pp === 0) { if (qq < 0) return null; continue; }
    const r = qq / pp;
    if (pp < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
  }
  return [[p[0] + t0 * dx, p[1] + t0 * dy], [p[0] + t1 * dx, p[1] + t1 * dy]];
}

// (281) the hull's outline on screen: the convex hull of its box's corners, clipped to the frame (Sutherland-Hodgman)
const cross2 = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function outline(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross2(lo.at(-2), lo.at(-1), q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (hi.length >= 2 && cross2(hi.at(-2), hi.at(-1), q) <= 0) hi.pop(); hi.push(q); }
  let poly = lo.slice(0, -1).concat(hi.slice(0, -1));
  for (const [ax, sgn] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
    const inp = poly; poly = [];
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i], b = inp[(i + 1) % inp.length], ina = sgn * a[ax] <= 1, inb = sgn * b[ax] <= 1;
      if (ina) poly.push(a);
      if (ina !== inb) { const u = (sgn - a[ax]) / (b[ax] - a[ax]); poly.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]); }
    }
    if (!poly.length) break;
  }
  return poly;
}
function silhouetteShare(x, z, gy, fx, fz, hl, hw, hm, cam, fw, right, up, tx, ty) {
  const pts = [];
  for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) for (const h of [0, hm]) {
    const d = [x + fx * hl * a + fz * hw * b - cam.x, gy + h - cam.y, z + fz * hl * a - fx * hw * b - cam.z], depth = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];
    if (depth <= 0.5) return 0;
    pts.push([(d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / depth / tx, (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / depth / ty]);
  }
  const poly = outline(pts);
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; area += a[0] * b[1] - b[0] * a[1]; }
  return Math.abs(area) / 8;
}

/**
 * (281, Kevin on the 280 lane's framing sheet: "crane-out endings and high, far cameras get one hero frame-share floor
 * bar") The hero's frame share, judged per beat: the take in thirds (one action beat in each, site50.mjs BEAT_MS), each
 * beat its samples' median of the hull's outline as a share of the frame (lensReport's `share`), and none under
 * HERO_BEAT_FLOOR; and across the take, the lens's framing of it: the beats' geometric mean of `framed`, the share a
 * standard hull at the hero's pose holds, at HERO_TAKE_FLOOR or more (a beat half the size needs another twice it).
 * Calibrated on the 59 lane takes' frames (the outline drawn over each sheet frame hugs the hull; ~/cot-lanes/media-281),
 * on hull-dims.json as its generator writes it: the crane-outs (s296, s325, s330, s345) fall to 1.4-1.8 % in their last
 * beat, the clean takes' least beat is 4.7 % (s291, an M113 at its lead's far end); the lens's framing runs 7.1-7.3 % for
 * the crane-outs and 8.8-9.1 % for the high, far long lens (teleTrack: s306, s320, s337, and the pilots s294 and s307 on
 * the same move), 10.3 % and up for the clean takes (s319's lead falling back). Across the take the hull's own share
 * cannot judge the lens: an M113 under a close lead (s291 6.6 %) reads smaller than a PzH 2000 under the far long lens
 * (s320 14.3 %). Kevin's "about 15 % of the frame" is his eye on the hull's height; these are areas.
 */
export const HERO_BEAT_FLOOR = 0.03, HERO_TAKE_FLOOR = 0.097;
/** The standard hull the lens's framing is judged with: [halfLength, halfWidth, height] (an MBT's, route-check's default). */
export const STANDARD_HULL = [4.1, 1.95, 2.4];
export function heroShare(report) {
  const ps = report?.perSample ?? [], n = ps.length;
  const thirds = (f) => { const b = [[], [], []]; ps.forEach((p, i) => b[Math.min(2, Math.floor(i * 3 / n))].push(f(p))); return b.map(med); };
  const med = (a) => { const q = [...a].sort((x, y) => x - y); return q.length ? q[Math.floor(q.length / 2)] : 0; };
  const geo = (b) => Math.exp(b.reduce((s, v) => s + Math.log(Math.max(1e-4, v)), 0) / b.length);
  const beats = thirds((p) => p.share ?? 0), framedBeats = thirds((p) => p.framed ?? 0);
  return { beats, framedBeats, take: geo(framedBeats) };
}
/** The frame-share bar's faults (take-bars.mjs fails a take on one; the motion search rejects the move). */
export function heroShareFaults(report) {
  if (!report?.perSample?.length) return [];
  const { beats, framedBeats, take } = heroShare(report), pct = (v) => (v * 100).toFixed(1), out = [];
  if (beats.some((b) => b < HERO_BEAT_FLOOR)) out.push(`a beat under ${pct(HERO_BEAT_FLOOR)} % (beats ${beats.map(pct).join('/')} %)`);
  if (take < HERO_TAKE_FLOOR) out.push(`the lens frames it at ${pct(take)} % across the take, under ${pct(HERO_TAKE_FLOOR)} % (beats ${framedBeats.map(pct).join('/')} % for a standard hull)`);
  return out;
}

/**
 * (281, Kevin: "dust and smoke walls get a sightline-occluder bar") The dust and smoke on the hero's sightlines
 * (fx-veil.mjs: the take's effects replayed through the Studio's cinematic recipes): a sample is veiled when its five
 * sightlines' mean veil reaches VEIL_SHARE, and a take fails on a veiled run of VEIL_MS or more. Calibrated on the 59 lane
 * takes against their frames (the 4K proxies at 0.3-0.4 s steps): s324's own 152 mm blast veils its hero 4.8 s (frames:
 * the dust fills the frame from 2 s on), s335's 1.3 s (a wall from 2.8 to 4.0 s, the hull a ghost; the replay reads it
 * at 0.2-0.4 where the frames show more, so its run is the bar's measure, not its depth); s343's kill and s340's burst
 * dust run 1.7 and 1.1 s (frames: dust over the hull, lighter, s340's hull washed out at 2.7-3.0 s); every other lane
 * take 0.8 s or less (s288's).
 */
export const VEIL_SHARE = 0.2, VEIL_MS = 1000;
/** The longest veiled run: { ms, fromMs, by } (by: what veils the hero most at the run's worst sample). */
export function veilRun(report) {
  const ps = report?.perSample ?? [];
  let best = { ms: 0, fromMs: null, by: null }, from = null, n = 0, top = null;
  for (const q of ps) {
    if ((q.veil ?? 0) >= VEIL_SHARE) {
      if (from == null) { from = q.tMs; n = 0; top = q; }
      n++;
      if (q.veil > top.veil) top = q;
      if (n * 100 > best.ms) best = { ms: n * 100, fromMs: from, by: top.veilBy };
    } else from = null;
  }
  return best;
}
/**
 * (281) The veil runs of `seeds` draws of the effects' random launches, in seed order (seed i = the scene's seed +
 * i * 7919; fx-veil.mjs seeds its cards by the scene's seed, and the Studio's own draw is another one): what the
 * planning margin judges (motion-search PLAN_VEIL_K). `first` (optional) is the scene's own report, reused as draw 0.
 */
export function veilSeedRuns(scene, model, seeds = 16, first = null) {
  const base = Number(scene.meta?.seed ?? scene.seed ?? 0) || 0, runs = [];
  for (let k = 0; k < seeds; k++) {
    const seed = base + k * 7919;
    runs.push(veilRun(k === 0 && first ? first : lensReport({ ...scene, seed, meta: { ...scene.meta, seed } }, model)).ms);
  }
  return runs;
}
/** The k-th worst of a take's per-seed veil runs (k from 1). */
export const kthWorst = (runs, k) => [...runs].sort((a, b) => b - a)[k - 1] ?? 0;
/**
 * (281) The planning margin's k, from the films checked on frames (veil-calibration.json rows: frameRunMs, seedRunsMs):
 * the largest k at which every film whose frames fail the bar (a frame run of VEIL_MS or more) has its k-th worst seed
 * run at the bar too, so a plan the model draws like one of those films is rejected. The veil is hit-or-miss across
 * draws (a draw veils the hull or misses it), so a mean of draws averages a filmed hit away. Films that pass on frames
 * and still reach the bar at k are over-rejected (`overRejected`): a re-plan, the safe side.
 */
export function veilPlanK(films, seeds = 16) {
  const failing = films.filter((f) => f.frameRunMs >= VEIL_MS);
  for (const f of films) if (!Array.isArray(f.seedRunsMs) || f.seedRunsMs.length !== seeds) throw new Error(`veil-calibration: ${f.take} (${f.plan}) has no ${seeds} seed runs`);
  let k = seeds;
  while (k > 1 && failing.some((f) => kthWorst(f.seedRunsMs, k) < VEIL_MS)) k--;
  if (failing.some((f) => kthWorst(f.seedRunsMs, k) < VEIL_MS)) throw new Error('veil-calibration: a film failing on frames that no seed of the model reaches; a finding');
  return { k, overRejected: films.filter((f) => f.frameRunMs < VEIL_MS && kthWorst(f.seedRunsMs, k) >= VEIL_MS).map((f) => `${f.take} (${f.plan})`) };
}
export function veilFaults(report) {
  const run = veilRun(report);
  return run.ms >= VEIL_MS ? [`${run.ms} ms from ${run.fromMs} ms (${run.by ?? 'dust and smoke'})`] : [];
}

/**
 * The lens's view of the hero over the take: { blocked, outOfFrame, samples, worst, blockedAt, perSample } where blocked
 * and outOfFrame are fractions of the samples, worst lists the first blocked moments ({ tMs, by }), blockedAt every
 * blocked time and perSample each sample's { tMs, seen (any hull point in frame), centred (the hull's centre inside
 * 70 % of the frame), clear (no blocker), distM (lens to hull centre), box (the hull's screen box), whole (the box inside
 * the frame), size (its half height), share (281: the hull's outline as a share of the frame, heroShare), framed (the same for a
 * standard hull at its pose: the lens's framing), veil/veilBy
 * (281: the dust and smoke on its sightlines, fx-veil.mjs, and what raised the most of it), fore ({ share,
 * kind, zone, zoneKind }: the largest thing nearer the lens than the
 * hull, as a share of the frame, and the largest inside the foreground zone, FORE_ZONE; cover/coverKind: the largest
 * share of the hull's visible screen box one standing thing nearer the lens hides; shrine/shrineKind: the same for a
 * roadside shrine however low), at (the hull's [x, z]), eye
 * (the lens), pitchDeg (the lens's look up or down; composition wave c1, 2026-10-07: a 40-60° look-down makes the tanks
 * roof plans), heightM (the lens over the ground under it), facing (the nose's screen x less the tail's: + the hull
 * faces right), wire/wireKind (the longest overhead conductor reading `wireTopPx` (default WIRE_TOP_PX) or more across
 * the frame's upper half, in frame widths) and wireHero (the kind of a wire passing across the hull's visible box
 * nearer the lens, else null) }.
 */
export function lensReport(scene, model, { stepMs = 100, aspect = 16 / 9, wireTopPx = WIRE_TOP_PX, veil: withVeil = true } = {}) {
  const shots = absoluteShots(scene, model), dur = scene.storyboard?.durationMs ?? 0;
  const heroKeys = scene.storyboard?.actorTracks?.find((t) => t.actor === 'hero')?.keys;
  const heroActor = scene.actors.find((a) => a.name === 'hero');
  if (!shots.length || !heroActor) return { blocked: 0, outOfFrame: 0, inside: 0, samples: 0, worst: [], blockedAt: [], perSample: [] };
  const [halfLength, halfWidth, muzzleReach = halfLength + 2.4, heightM = 2.4] = hullOf(heroActor.id);
  const cam = {}, pose = {}, hits = [], crowns = [], fallen = crushTimes(scene, model);
  // the other tanks (composition wave c3: escorts sliced by the frame's edge, or parked right behind the hero so the
  // hulls fuse), each with its track and contact rectangle
  const escorts = scene.actors.filter((a) => a.name !== 'hero').map((a) => ({
    actor: a, keys: scene.storyboard?.actorTracks?.find((t) => t.actor === a.name)?.keys ?? null, dims: hullOf(a.id), pose: {},
  }));
  let samples = 0, blocked = 0, outOfFrame = 0, insideCount = 0, now = 0;
  const framed = framedEffects(scene);
  // (281) the dust and smoke the take's effects raise (fx-veil.mjs), on the hull's sightlines
  const cards = withVeil ? fxCards(scene, model) : [], alive = [], veilCards = [];
  const crushed = (r) => (fallen.get(r) ?? Infinity) <= now;
  const ignore = (r) => (r.crushable && r.max[1] - r.min[1] < LOW_COVER_M) || crushed(r);
  const worst = [], blockedAt = [], perSample = [], nearby = [], nearShrubs = [];
  // a lens in a shrub's crown (its inner 0.8 across, under its top) sees only leaves (world-model.mjs shrubs)
  const shrubAround = (eye) => {
    for (const sh of model.queryShrubs?.(eye[0] - 0.5, eye[2] - 0.5, eye[0] + 0.5, eye[2] + 0.5, nearShrubs) ?? []) {
      if (Math.hypot(eye[0] - sh.x, eye[2] - sh.z) < sh.r * 0.8 && eye[1] < sh.y + sh.h) return { kind: sh.kind, min: [sh.x - sh.r, sh.y, sh.z - sh.r], max: [sh.x + sh.r, sh.y + sh.h, sh.z + sh.r] };
    }
    return null;
  };
  for (let t = 0; t <= dur; t += stepMs) {
    if (!sampleCameraRail(shots, t, cam)) continue;
    now = t;
    let x = heroActor.pos[0], z = heroActor.pos[1], yaw = (heroActor.facingDeg ?? 0) * Math.PI / 180;
    if (heroKeys?.length && sampleActorTrack(heroKeys, t, pose)) { x = pose.x; z = pose.z; yaw = (pose.facingDeg ?? 0) * Math.PI / 180; }
    const gy = (model.supportAt ?? model.heightAt)(x, z), fx = Math.sin(yaw), fz = Math.cos(yaw);
    const eye = [cam.x, cam.y, cam.z];
    const points = [
      [x, gy + 1.4, z],
      [x + fx * halfLength * 0.75, gy + 1.1, z + fz * halfLength * 0.75],
      [x - fx * halfLength * 0.75, gy + 1.1, z - fz * halfLength * 0.75],
      [x + fz * halfWidth * 0.8, gy + 1.1, z - fx * halfWidth * 0.8],
      [x - fz * halfWidth * 0.8, gy + 1.1, z + fx * halfWidth * 0.8],
    ];
    samples++;
    // in frame: any of the hull's five points inside 95 % of a 16:9 frame at the sample's vertical fov (a close pass
    // sweeps the hull's centre past the frame's edge while the hull fills that side of it)
    const f = [cam.lookX - cam.x, cam.lookY - cam.y, cam.lookZ - cam.z], fl = Math.hypot(...f) || 1;
    // screen right and up as the render has them (2026-10-07: right was mirrored; every check then was symmetric)
    const fw = f.map((v) => v / fl), rl = Math.hypot(fw[2], fw[0]) || 1, right = [-fw[2] / rl, 0, fw[0] / rl];
    const up = [right[1] * fw[2] - right[2] * fw[1], right[2] * fw[0] - right[0] * fw[2], right[0] * fw[1] - right[1] * fw[0]];
    const ty = Math.tan((cam.fov ?? 40) * Math.PI / 360), tx = ty * aspect;
    const seen = (p) => {
      const d = [p[0] - cam.x, p[1] - cam.y, p[2] - cam.z], depth = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];
      return depth > 0.5 && Math.abs((d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / depth) < tx * 0.95
        && Math.abs((d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / depth) < ty * 0.95;
    };
    const inView = points.some(seen);
    if (!inView) outOfFrame++;
    const c = [points[0][0] - cam.x, points[0][1] - cam.y, points[0][2] - cam.z], cDepth = c[0] * fw[0] + c[1] * fw[1] + c[2] * fw[2];
    const centred = cDepth > 0.5 && Math.abs((c[0] * right[0] + c[1] * right[1] + c[2] * right[2]) / cDepth) < tx * 0.7
      && Math.abs((c[0] * up[0] + c[1] * up[1] + c[2] * up[2]) / cDepth) < ty * 0.7;
    const insideAny = insideRecord(model, eye, 0.3) ?? shrubAround(eye), inside = insideAny && !ignore(insideAny) ? insideAny : null;
    if (inside) insideCount++;
    let blockedRays = 0, by = inside ? `lens inside a ${inside.kind}` : '';
    if (!inside) {
      // a blocker counts when it is large on screen: at least MAJOR_SHARE of the hero's own width there (a pole at
      // the lens hides the hull; one halfway to a distant hero is a sliver across it)
      const heroAngle = (2 * halfWidth) / Math.max(1, Math.hypot(x - eye[0], z - eye[2]));
      const major = (r) => {
        const w = r.canopyR ? 2 * r.canopyR : Math.min(r.max[0] - r.min[0], r.max[2] - r.min[2]);
        return w / Math.max(0.5, Math.hypot((r.min[0] + r.max[0]) / 2 - eye[0], (r.min[2] + r.max[2]) / 2 - eye[2])) >= MAJOR_SHARE * heroAngle;
      };
      // a shrub's crown by the same measure: its width across at its distance (280, s302)
      const majorCrown = (sh) => sh.h >= LOW_COVER_M && (2 * sh.r) / Math.max(0.5, Math.hypot(sh.x - eye[0], sh.z - eye[2])) >= MAJOR_SHARE * heroAngle;
      for (const p of points) {
        sightBlockers(model, eye, p, { ignore, out: hits });
        const hit = hits.find(major) ?? shrubsOnSight(model, eye, p, { out: crowns }).find(majorCrown);
        if (hit) { blockedRays++; by ||= hit.canopyR ? 'a tree canopy' : `a ${hit.kind}`; }
      }
    }
    const isBlocked = !!inside || blockedRays >= 2;
    if (isBlocked) {
      blocked++;
      blockedAt.push(t);
      if (worst.length < 4) worst.push({ tMs: t, by });
    }
    let veil = 0, veilBy = null;
    if (cards.length && cardsAt(cards, t / 1000, alive).length) {
      for (const p of points) veil += veilOn(alive, eye, p, { fovDeg: cam.fov ?? 40 });
      veil /= points.length;
      if (veil >= VEIL_SHARE) {
        // what veils it most: the source whose own cards veil the hull's centre most
        let most = 0;
        for (const by of new Set(alive.map((c) => c.by))) {
          veilCards.length = 0;
          for (const c of alive) if (c.by === by) veilCards.push(c);
          const v = veilOn(veilCards, eye, points[0], { fovDeg: cam.fov ?? 40 });
          if (v > most) { most = v; veilBy = by; }
        }
      }
    }
    // the hull's screen box (media wave m1, 2026-10-07): its bounding box's eight corners, ground to 2.6 m, in the frame's
    // normalised coordinates (-1..1 each way); whole when every corner lies inside 92 % of the frame
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, ahead = true;
    for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) for (const h of [0, 2.6]) {
      const q = [x + fx * halfLength * a + fz * halfWidth * b, gy + h, z + fz * halfLength * a - fx * halfWidth * b];
      const d = [q[0] - cam.x, q[1] - cam.y, q[2] - cam.z], depth = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];
      if (depth <= 0.5) { ahead = false; continue; }
      const sx = (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / depth / tx, sy = (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / depth / ty;
      x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    const box = ahead ? [x0, y0, x1, y1].map((v) => +v.toFixed(3)) : null;
    // which way the hull faces on screen (composition wave c2, 2026-10-08: guns and blasts ran into the frame's edge,
    // the hull centred with no lead room): the nose's screen x less the tail's, in the frame's units (+ faces right)
    const sx = (q) => { const d = [q[0] - cam.x, q[1] - cam.y, q[2] - cam.z], depth = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2]; return depth > 0.5 ? (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / depth / tx : null; };
    const noseX = sx(points[1]), tailX = sx(points[2]), facing = noseX != null && tailX != null ? +(noseX - tailX).toFixed(3) : 0;
    const whole = !!box && box[0] > -0.92 && box[2] < 0.92 && box[1] > -0.92 && box[3] < 0.92;
    // (281) the hero's frame share: its hull box (length, width, its own height) as the lens draws it, the eight corners'
    // outline clipped to the frame, as a share of the frame's area (heroShareFaults)
    const share = ahead ? silhouetteShare(x, z, gy, fx, fz, halfLength, halfWidth, heightM, cam, fw, right, up, tx, ty) : 0;
    // and the lens's framing of it: the share a standard hull (STANDARD_HULL) at the hero's pose would hold, so a small
    // hull framed close reads as close framing, and a long one framed far as far
    const lensFramed = ahead ? silhouetteShare(x, z, gy, fx, fz, ...STANDARD_HULL, cam, fw, right, up, tx, ty) : 0;
    const distM = Math.hypot(points[0][0] - cam.x, points[0][1] - cam.y, points[0][2] - cam.z);
    // the foreground (media wave m1, 2026-10-07: a burnt truck's cargo box filled the bottom of S04 at 2 s, clear of every
    // sightline): each record nearer the lens than the hull, its solids' corners on screen, the union clipped to the frame,
    // as a share of it; the largest is kept. Trees (the woods rule keeps the lens out of them) and what the hulls have
    // crushed by then are left out. Low cover counts here (composition wave c3, 2026-10-08: of the 41 frames both critics
    // flagged FOREGROUND, the hedgehogs, fences, benches, crates and drums under the lens scored nothing while the
    // sightlines' low-cover rule left them out; it cannot hide a hull, but it crowds the frame).
    let foreShare = 0, foreKind = null, foreDist = null, lensShare = 0, lensKind = null, zoneShare = 0, zoneKind = null, clutter = 0, clutterKind = null;
    // cover: the largest share of the hull's visible screen box (clipped to the frame) that one standing thing nearer
    // the lens hides (anything from LOW_COVER_M up); shrine: the same for the roadside shrines, whatever their height
    let cover = 0, coverKind = null, shrine = 0, shrineKind = null;
    const seenBox = box ? [Math.max(-1, box[0]), Math.max(-1, box[1]), Math.min(1, box[2]), Math.min(1, box[3])] : null;
    const seenArea = seenBox ? Math.max(1e-6, (seenBox[2] - seenBox[0]) * (seenBox[3] - seenBox[1])) : 1;
    // clutter: the foreground without architecture (houses and anything over 4 m: a street's frontages are its set,
    // not in the shot's way; composition wave c2 scored them up), so props, low cover and shrubs
    const zoneTop = box ? Math.min(box[1], 0.2) : 0.2;
    model.query(Math.min(cam.x, x) - 10, Math.min(cam.z, z) - 10, Math.max(cam.x, x) + 10, Math.max(cam.z, z) + 10, nearby);
    for (const r of nearby) {
      if (r.treeIdx != null || r.canopyR || crushed(r)) continue;
      const nx = Math.max(r.min[0], Math.min(cam.x, r.max[0])), ny = Math.max(r.min[1], Math.min(cam.y, r.max[1])), nz = Math.max(r.min[2], Math.min(cam.z, r.max[2]));
      const nearM = Math.hypot(nx - cam.x, ny - cam.y, nz - cam.z);
      if (nearM > distM - 3) continue;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity, g0 = Infinity, g1 = -Infinity, h0 = Infinity, h1 = -Infinity;
      for (const o of solidsOf(r)) {
        if (o.canopy) continue;
        // the lens graze counts the solids within LENS_GRAZE_M of the lens, together (280): a compound's one record spans
        // a courtyard the lens may cross (s26: 40 solids over 23 x 14 m, the lens inside its box and in none of them),
        // and a well is 39 small solids whose roof, posts and rim cross the frame as one
        let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity, behind = false, gx = [Infinity, -Infinity], gy = [Infinity, -Infinity], gz = [Infinity, -Infinity];
        for (const lx of [-o.hw, o.hw]) for (const lz of [-o.hl, o.hl]) for (const qy of [o.y0, o.y1]) {
          const qx = o.cx + o.c * lx + o.s * lz, qz = o.cz - o.s * lx + o.c * lz;
          gx[0] = Math.min(gx[0], qx); gx[1] = Math.max(gx[1], qx); gy[0] = Math.min(gy[0], qy); gy[1] = Math.max(gy[1], qy); gz[0] = Math.min(gz[0], qz); gz[1] = Math.max(gz[1], qz);
          const d = [qx - cam.x, qy - cam.y, qz - cam.z], depth = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];
          if (depth <= 0.3) { behind = true; continue; }
          const sx = (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / depth / tx, sy = (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / depth / ty;
          s0 = Math.min(s0, sx); s1 = Math.max(s1, sx); t0 = Math.min(t0, sy); t1 = Math.max(t1, sy);
        }
        a0 = Math.min(a0, s0); a1 = Math.max(a1, s1); b0 = Math.min(b0, t0); b1 = Math.max(b1, t1);
        const solidM = Math.hypot(Math.max(gx[0] - cam.x, 0, cam.x - gx[1]), Math.max(gy[0] - cam.y, 0, cam.y - gy[1]), Math.max(gz[0] - cam.z, 0, cam.z - gz[1]));
        if (solidM > LENS_GRAZE_M || s1 === -Infinity) continue;
        // a solid reaching behind the lens spans the frame's side it stands on, to the edge, as a shrub's crown does below
        if (behind) { if (s0 > 0) s1 = 1; else if (s1 < 0) s0 = -1; t0 = Math.min(t0, -1); }
        g0 = Math.min(g0, s0); g1 = Math.max(g1, s1); h0 = Math.min(h0, t0); h1 = Math.max(h1, t1);
      }
      const gw = Math.min(1, g1) - Math.max(-1, g0), gh = Math.min(1, h1) - Math.max(-1, h0);
      const grazeShare = gw > 0 && gh > 0 ? (gw * gh) / 4 : 0;
      if (grazeShare > lensShare) { lensShare = grazeShare; lensKind = r.kind; }
      const w = Math.min(1, a1) - Math.max(-1, a0), h = Math.min(1, b1) - Math.max(-1, b0);
      const share = w > 0 && h > 0 ? (w * h) / 4 : 0;
      if (share > foreShare) { foreShare = share; foreKind = r.kind; foreDist = nearM; }
      if (share > clutter && r.kind !== 'structure' && r.max[1] - r.min[1] <= 4) { clutter = share; clutterKind = r.kind; }
      if (seenBox && seenBox[2] > seenBox[0] && seenBox[3] > seenBox[1]) {
        const ow = Math.min(a1, seenBox[2]) - Math.max(a0, seenBox[0]), oh = Math.min(b1, seenBox[3]) - Math.max(b0, seenBox[1]);
        const hidden = ow > 0 && oh > 0 ? (ow * oh) / seenArea : 0;
        if (r.max[1] - r.min[1] >= LOW_COVER_M && hidden > cover) { cover = hidden; coverKind = r.kind; }
        if (ROADSIDE_SHRINE.test(r.kind ?? '') && hidden > shrine) { shrine = hidden; shrineKind = r.kind; }
      }
      const zw = Math.min(0.6, a1) - Math.max(-0.6, a0), zh = Math.min(zoneTop, b1) - Math.max(-1, b0);
      const zone = zw > 0 && zh > 0 ? (zw * zh) / 4 : 0;
      if (zone > zoneShare) { zoneShare = zone; zoneKind = r.kind; }
    }
    // the shrubs nearer the lens than the hull (world-model.mjs; composition wave c3: a bush at the lens filled S36's
    // frame): each crown a box 0.8 of its radius across, ground to top, the same way
    for (const sh of model.queryShrubs?.(Math.min(cam.x, x) - 10, Math.min(cam.z, z) - 10, Math.max(cam.x, x) + 10, Math.max(cam.z, z) + 10, nearShrubs) ?? []) {
      const half = sh.r * 0.8, ring = Math.hypot(sh.x - cam.x, sh.z - cam.z) - half;
      if (ring > distM - 3) continue;
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity, behind = false;
      for (const lx of [-half, half]) for (const lz of [-half, half]) for (const qy of [sh.y, sh.y + sh.h]) {
        const d = [sh.x + lx - cam.x, qy - cam.y, sh.z + lz - cam.z], depth = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];
        if (depth <= 0.3) { behind = true; continue; }
        const sx = (d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / depth / tx, sy = (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / depth / ty;
        a0 = Math.min(a0, sx); a1 = Math.max(a1, sx); b0 = Math.min(b0, sy); b1 = Math.max(b1, sy);
      }
      // a crown reaching behind the lens spans the frame's side it stands on, to the edge
      if (behind && a1 > -Infinity) { if (a0 > 0) a1 = 1; else if (a1 < 0) a0 = -1; b0 = Math.min(b0, -1); }
      const w = Math.min(1, a1) - Math.max(-1, a0), h = Math.min(1, b1) - Math.max(-1, b0);
      const share = w > 0 && h > 0 ? (w * h) / 4 : 0;
      if (share > foreShare) { foreShare = share; foreKind = sh.kind; foreDist = Math.max(0, ring); }
      if (ring <= LENS_GRAZE_M && share > lensShare) { lensShare = share; lensKind = sh.kind; }
      if (share > clutter) { clutter = share; clutterKind = sh.kind; }
      const zw = Math.min(0.6, a1) - Math.max(-0.6, a0), zh = Math.min(zoneTop, b1) - Math.max(-1, b0);
      const zone = zw > 0 && zh > 0 ? (zw * zh) / 4 : 0;
      if (zone > zoneShare) { zoneShare = zone; zoneKind = sh.kind; }
    }
    // the gun (composition wave c3: barrels cut by the frame's edge or jammed against it in a third of the frames): the
    // muzzle's screen point, `muzzleReach` out along the hull's heading plus the turret's from the trunnion (80 % of the
    // silhouette's height), and `gunRoom`, the frame left ahead of the muzzle toward the edge the gun points at (frame
    // units across, 2 wide; negative when the muzzle is past that edge; null when either point is behind the lens)
    const turretDeg = heroKeys?.length ? pose.turretDeg ?? 0 : heroActor.turretDeg ?? 0, gunDeg = heroKeys?.length ? pose.gunDeg ?? 0 : heroActor.gunDeg ?? 0;
    // (the convention, 2026-10-14's turret-axis check: yaw 0 faces +Z and a positive turret yaw turns the gun to the
    // hull's LEFT, +X for a hull facing +Z, since this world's right is -X; a lens ahead of the hull shows that gun on
    // screen-RIGHT. A gun's side on screen is always the muzzle's projection below, never read off the sign)
    const gunYaw = yaw + turretDeg * Math.PI / 180, gunPitch = gunDeg * Math.PI / 180, trunnion = gy + heightM * 0.8;
    const screenOf = (q) => {
      const d = [q[0] - cam.x, q[1] - cam.y, q[2] - cam.z], depth = d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2];
      return depth > 0.5 ? [(d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / depth / tx, (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / depth / ty] : null;
    };
    const pivotS = screenOf([x, trunnion, z]);
    const muzzleS = screenOf([x + Math.sin(gunYaw) * Math.cos(gunPitch) * muzzleReach, trunnion + Math.sin(gunPitch) * muzzleReach, z + Math.cos(gunYaw) * Math.cos(gunPitch) * muzzleReach]);
    const gunRoom = pivotS && muzzleS ? +(muzzleS[0] >= pivotS[0] ? 1 - muzzleS[0] : 1 + muzzleS[0]).toFixed(3) : null;
    // the escorts: one is sliced when its box crosses the frame's side edge with at least a quarter of its width inside
    // and it stands half the hero's height or more; stacked when it stands behind the hero and half its box or more
    // lies inside the hero's
    // and `overlap` (composition wave c4: "a follower stacked behind the turret, the two silhouettes fused"): the largest
    // share of an escort's box (one farther than the hull) inside the hull's, and `turretOverlap`, inside the hull box's
    // upper 45 % (the turret's band)
    let sliced = 0, stacked = 0, overlap = 0, turretOverlap = 0;
    for (const e of escorts) {
      let ex = e.actor.pos[0], ez = e.actor.pos[1], eyaw = (e.actor.facingDeg ?? 0) * Math.PI / 180;
      if (e.keys?.length) { if (!sampleActorTrack(e.keys, t, e.pose)) continue; ex = e.pose.x; ez = e.pose.z; eyaw = (e.pose.facingDeg ?? 0) * Math.PI / 180; }
      const egy = (model.supportAt ?? model.heightAt)(ex, ez), efx = Math.sin(eyaw), efz = Math.cos(eyaw), [ehl, ehw] = e.dims;
      let ex0 = Infinity, ex1 = -Infinity, ey0 = Infinity, ey1 = -Infinity, front = true;
      for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) for (const h of [0, 2.6]) {
        const q = screenOf([ex + efx * ehl * a + efz * ehw * b, egy + h, ez + efz * ehl * a - efx * ehw * b]);
        if (!q) { front = false; continue; }
        ex0 = Math.min(ex0, q[0]); ex1 = Math.max(ex1, q[0]); ey0 = Math.min(ey0, q[1]); ey1 = Math.max(ey1, q[1]);
      }
      if (!front || ey1 < -1 || ey0 > 1 || ex1 < -1 || ex0 > 1) continue;
      const inside = Math.min(1, ex1) - Math.max(-1, ex0), width = ex1 - ex0;
      if ((ex0 < -1 || ex1 > 1) && inside >= width * 0.25 && box && (ey1 - ey0) >= (box[3] - box[1]) * 0.5) sliced++;
      if (box && Math.hypot(ex - cam.x, ez - cam.z) > distM) {
        const ox = Math.min(ex1, box[2]) - Math.max(ex0, box[0]), oy = Math.min(ey1, box[3]) - Math.max(ey0, box[1]);
        if (ox > 0 && oy > 0 && ox * oy >= 0.5 * width * (ey1 - ey0)) stacked++;
        const area = Math.max(1e-6, width * (ey1 - ey0));
        if (ox > 0 && oy > 0) overlap = Math.max(overlap, (ox * oy) / area);
        const band = box[3] - (box[3] - box[1]) * 0.45, ty = Math.min(ey1, box[3]) - Math.max(ey0, band);
        if (ox > 0 && ty > 0) turretOverlap = Math.max(turretOverlap, (ox * ty) / area);
      }
    }
    // a merger (composition waves c2-c3: about a quarter of the critics' notes have a pole, a lamp or a pylon "rising
    // straight out of the turret"): a tall thin record standing behind the hull whose line on screen passes through the
    // turret, the middle half of the hull's box across, from under the box's top to over it
    let merger = 0, mergerKind = null;
    if (box) {
      const mid = (box[0] + box[2]) / 2, span = (box[2] - box[0]) * 0.25;
      // only the corridor behind the hull can hold one: 150 m on from it, 30 m either side
      const ux = x - cam.x, uz = z - cam.z, ul = Math.hypot(ux, uz) || 1, fx2 = x + ux / ul * 150, fz2 = z + uz / ul * 150;
      model.query(Math.min(x, fx2) - 30, Math.min(z, fz2) - 30, Math.max(x, fx2) + 30, Math.max(z, fz2) + 30, nearby);
      for (const r of nearby) {
        const h = r.max[1] - r.min[1], w = Math.max(r.max[0] - r.min[0], r.max[2] - r.min[2]);
        if (h < 4 || w > 2.5 || r.treeIdx != null || crushed(r)) continue;
        const cx = (r.min[0] + r.max[0]) / 2, cz = (r.min[2] + r.max[2]) / 2;
        if (Math.hypot(cx - cam.x, cz - cam.z) < distM + 1) continue;
        const top = screenOf([cx, r.max[1], cz]), foot = screenOf([cx, r.min[1], cz]);
        if (!top || !foot || Math.abs(top[0] - mid) > span) continue;
        if (top[1] > box[3] && foot[1] < box[3]) { merger = 1; mergerKind = r.kind; break; }
      }
    }
    // the overhead wires (2026-10-14, the coordinator on the combat round's 224 review: s225 and s226 ended under a
    // telephone line): each conductor's polyline through the lens, cut at the near plane and clipped to the frame. A
    // stretch reads as a line where it is a pixel or more across at FILM_PX (radius x FILM_PX / (depth x ty)); `wire` is the
    // longest single conductor reading 2 px or more across the frame's upper half, in frame widths, and `wireHero` the
    // kind of one reading at all that passes across the hull's visible box nearer the lens than the hull
    let wire = 0, wireKind = null, wireHero = null;
    const toLens = (q) => { const d = [q[0] - cam.x, q[1] - cam.y, q[2] - cam.z]; return [d[0] * right[0] + d[1] * right[1] + d[2] * right[2], d[0] * up[0] + d[1] * up[1] + d[2] * up[2], d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2]]; };
    for (const w of model.wires ?? []) {
      const nx = Math.max(w.min[0], Math.min(cam.x, w.max[0])), ny = Math.max(w.min[1], Math.min(cam.y, w.max[1])), nz = Math.max(w.min[2], Math.min(cam.z, w.max[2]));
      if (Math.hypot(nx - cam.x, ny - cam.y, nz - cam.z) > w.r * FILM_PX / ty) continue;
      let upper = 0;
      for (let i = 0; i + 1 < w.pts.length; i++) {
        let a = toLens(w.pts[i]), b = toLens(w.pts[i + 1]);
        if (a[2] <= 0.3 && b[2] <= 0.3) continue;
        if (a[2] <= 0.3 || b[2] <= 0.3) {
          const f = (0.3 - a[2]) / (b[2] - a[2]), cut = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, 0.3];
          if (a[2] <= 0.3) a = cut; else b = cut;
        }
        const depth = (a[2] + b[2]) / 2, px = w.r * FILM_PX / (depth * ty);
        if (px < 1) continue;
        const s0 = [a[0] / a[2] / tx, a[1] / a[2] / ty], s1 = [b[0] / b[2] / tx, b[1] / b[2] / ty];
        const inFrame = clipSegment(s0, s1, -1, -1, 1, 1);
        if (inFrame && px >= wireTopPx && (inFrame[0][1] + inFrame[1][1]) / 2 > 0) upper += Math.hypot(inFrame[1][0] - inFrame[0][0], inFrame[1][1] - inFrame[0][1]) / 2;
        if (inFrame && seenBox && depth < distM && clipSegment(inFrame[0], inFrame[1], seenBox[0], seenBox[1], seenBox[2], seenBox[3])) wireHero = w.kind;
      }
      if (upper > wire) { wire = upper; wireKind = w.kind; }
    }
    // the frame-edge rule (framedEffects): each burst at its peak whose screen disc shows yet reaches past the safe frame
    // (`burstCut`: their indices in the report's `bursts`), and a plume whose column straddles a side of the safe frame
    // (`plumeCut`: its kind); a lens inside or behind a burst is no framing question
    // (`burstSevere`: those of them at the hero's fight, within 20 m of the hull, half or more of their reach in the frame:
    // a cut that is the frame's own subject; a sliver of a far burst at the edge reads as action off the frame)
    const burstCut = [], burstSevere = [], safe = 1 - EDGE_MARGIN;
    for (const [bi, b] of framed.bursts.entries()) {
      if (t < b.fromMs || t > b.toMs) continue;
      const c = toLens([b.x, model.heightAt(b.x, b.z) + b.R, b.z]);
      if (c[2] <= b.R) continue;
      const sx = c[0] / c[2] / tx, sy = c[1] / c[2] / ty, rx = b.R / c[2] / tx, ry = b.R / c[2] / ty;
      const shows = sx - rx < 1 && sx + rx > -1 && sy - ry < 1 && sy + ry > -1;
      if (!shows || (sx - rx >= -safe && sx + rx <= safe && sy - ry >= -safe && sy + ry <= safe)) continue;
      burstCut.push(bi);
      const seen = (Math.min(1, sx + rx) - Math.max(-1, sx - rx)) * (Math.min(1, sy + ry) - Math.max(-1, sy - ry)) / (4 * rx * ry);
      if (seen >= 0.5 && Math.hypot(b.x - x, b.z - z) <= 20) burstSevere.push(bi);
    }
    let plumeCut = null;
    for (const p of framed.plumes) {
      if (t < p.fromMs || t > p.toMs) continue;
      const [px, pz] = (p.actor && framed.at(p.actor, t)) || [p.x, p.z];
      const c = toLens([px, model.heightAt(px, pz) + p.H / 2, pz]);
      if (c[2] <= 1) continue;
      const sx = c[0] / c[2] / tx, rx = p.R / c[2] / tx;
      if (sx - rx < 1 && sx + rx > -1 && ((sx - rx < -safe && sx + rx > -safe) || (sx - rx < safe && sx + rx > safe))) { plumeCut = p.kind; break; }
    }
    perSample.push({ tMs: t, seen: inView, centred, clear: !isBlocked && blockedRays === 0, distM: +distM.toFixed(1),
      wire: +wire.toFixed(3), wireKind, wireHero, burstCut, burstSevere, plumeCut,
      muzzle: muzzleS ? muzzleS.map((v) => +v.toFixed(3)) : null, gunRoom, sliced, stacked, overlap: +overlap.toFixed(3), turretOverlap: +turretOverlap.toFixed(3), merger, mergerKind,
      box, whole, size: box ? +((box[3] - box[1]) / 2).toFixed(3) : 0, share: +share.toFixed(4), framed: +lensFramed.toFixed(4), veil: +veil.toFixed(3), veilBy, fore: { share: +foreShare.toFixed(3), kind: foreKind, distM: foreDist == null ? null : +foreDist.toFixed(2), lens: +lensShare.toFixed(3), lensKind, zone: +zoneShare.toFixed(3), zoneKind, clutter: +clutter.toFixed(3), clutterKind, cover: +cover.toFixed(3), coverKind, shrine: +shrine.toFixed(3), shrineKind },
      at: [+x.toFixed(2), +z.toFixed(2)], eye: [+cam.x.toFixed(2), +cam.y.toFixed(2), +cam.z.toFixed(2)], facing,
      pitchDeg: +(Math.asin(Math.max(-1, Math.min(1, fw[1]))) * 180 / Math.PI).toFixed(1), heightM: +(cam.y - model.heightAt(cam.x, cam.z)).toFixed(1) });
  }
  // inside: the share of samples with the lens inside a record (2026-10-08: the dolly zooms ran S12, S15 and S49's lenses
  // into rubble and walls for their last 0.2 s, and S30's through a longhouse, all under the 5 % blocked allowance; the
  // lens inside anything is never allowed)
  // wiresUnbuilt: the dump strings a power line by the rule, not as built (wire-model.mjs; combat-check fails on it)
  return { blocked: samples ? blocked / samples : 0, outOfFrame: samples ? outOfFrame / samples : 0, inside: samples ? insideCount / samples : 0, samples, worst, blockedAt, perSample,
    bursts: framed.bursts, wiresUnbuilt: !!model.wiresUnbuilt };
}

/**
 * Whether a burst buries the hull at a lens sample (media wave m1, 2026-10-07: S04's barrage at 5 s): a burst on the
 * hero, or one placed (no actor) within its reach of the hull or of the lens's line to it, from its start until
 * `burstMs` after it ends. Returns a predicate over lensReport's perSample entries.
 */
export function burstsAt(scene, { burstMs = 1200 } = {}) {
  const bursts = (scene.effects ?? []).filter((e) => /dust|boom|explosion|barrage|debris|shockwave|smoke/.test(e.type ?? '')
    && (e.actor === 'hero' || (Array.isArray(e.at) && !e.actor)));
  const lineDist = (q, a, b) => {
    const abx = b[0] - a[0], abz = b[1] - a[1], l2 = abx * abx + abz * abz || 1;
    const u = Math.max(0, Math.min(1, ((q[0] - a[0]) * abx + (q[1] - a[1]) * abz) / l2));
    return Math.hypot(q[0] - a[0] - u * abx, q[1] - a[1] - u * abz);
  };
  return (p) => bursts.some((e) => {
    const t0 = e.tMs ?? 0, t1 = t0 + burstMs + (e.params?.durationS ?? 0) * 1000;
    if (p.tMs < t0 || p.tMs > t1) return false;
    if (e.actor === 'hero') return true;
    const reach = (e.params?.radiusM ?? 0) + (/huge|large/.test(e.params?.size ?? '') ? 12 : 8);
    return Math.hypot(e.at[0] - p.at[0], e.at[1] - p.at[1]) < reach || lineDist(e.at, [p.eye[0], p.eye[2]], p.at) < reach * 0.6;
  });
}

/**
 * The take's framing faults from its lens record (media wave m1 and composition wave c1, 2026-10-07: the subject small
 * in empty ground, cut by the frame or squeezed against its edge, a wreck under the lens, buried in dust), each as the
 * share of the take's samples: small (the hull under 12 % of the frame's height), cut (crossing an edge while under
 * 60 % of the height; a close-up that fills the frame is a choice, a mid-size hull half out of it is not), squeezed (its
 * centre outside the middle 60 % across), crowded (the foreground zone over FORE_ZONE), buried (burstsAt) and steep (the
 * lens looking down more than STEEP_DEG: the critics' first fault, roof plans over empty ground).
 */
export function framingFaults(scene, report) {
  const ps = report.perSample, n = ps.length || 1, buried = burstsAt(scene);
  const share = (f) => ps.filter(f).length / n;
  return {
    small: share((p) => p.seen && p.size < 0.12),
    cut: share((p) => p.seen && !p.whole && p.size < 0.6),
    squeezed: share((p) => p.box && Math.abs((p.box[0] + p.box[2]) / 2) > 0.6),
    crowded: share((p) => p.fore?.zone > FORE_ZONE),
    buried: share((p) => p.seen && buried(p)),
    steep: share((p) => p.pitchDeg < -STEEP_DEG),
  };
}

/**
 * The take's framing by the blind critics' measure, as a share of its samples: sweet, in their sweet spot; bad, what they
 * mark. v1 (composition wave c1, 2026-10-07): the lens at most 6 m up looking down no more than 15°, the hull 30-62 % of
 * the frame's height, whole, centred. v2 (wave c2, 2026-10-08: the takes were low and level, and the critics' faults
 * turned to dead ground under a mid-frame hull, 126 of 292 scores, and guns run into the frame's edge; held against the
 * lens record of c2's 146 frames, composition rose with the hull's bottom edge low in the frame (rank -0.36), its size
 * (+0.35), a level, low lens (-0.31, -0.32), and their GOOD frames sat at size 0.43, bottom edge -0.58, the lens 2.3 m
 * up and 13 m out, three-quarter rather than head-on): sweet wants the hull 40-68 % of the frame's height with its
 * bottom edge in the frame's lowest quarter, the lens at most 3 m up and looking down no more than 6°, the hull turned
 * at least a little (|facing| 0.15), whole, its centre in the middle 35 % either side; bad adds a hull under 30 % of
 * the height or with its bottom edge above the lowest 35 % (dead ground under it). v2 drops v1's foreground share: on
 * c2's frames it did not predict the critics' FOREGROUND flag (thin poles and trees across the hull), and it rose with
 * composition (+0.24: houses framing a street).
 * v3 (wave c3, 2026-10-08; held against the lens record and scores of waves c1-c3's 374 frames): sweet keeps v2's low
 * lens and adds an elevated three-quarter, 3.5-7 m up looking down 8-20° at a hull 10-19 m out and 45-68 % of the
 * frame's height (the critics' 7.0-7.5 frames held both, 11-14 m out; such frames scored 5.72, v2's sweet 5.52; out to
 * 19 m so an elevated dolly zoom's long end, the hull held at that size by the longer lens, counts), so bad moves its
 * pitch limit to -22°. Two flaws come back as rates of their own, not as bad: they cost a good frame half a point, where
 * bad geometry costs two (v2's bad frames 3.74, its sweet 5.52). `flaw`: clutter in the foreground (props, low cover,
 * shrubs, not a street's frontages; clutter >= 0.02 or the zone under the hull >= 0.005 marks the critics' FOREGROUND
 * flag at precision 0.73-0.81 against a base rate of 0.33, and costs a good frame 0.37) or an escort sliced by the
 * frame's side (0.54). `gunTight`: under 0.1 of the frame ahead of the muzzle (64-88 % of such frames drew CUT or
 * EDGE_SQUEEZE; a frame's score held, but each of the four c3 re-plans whose tight-gun share rose to 0.88-1.00 lost
 * 0.33-1.00 as a take). `merger`: a pole or lamp behind the hull rising out of its turret (the lens report's merger:
 * 21 of the 28 frames it marks carry a critic's note of it, and it finds 56 % of the notes naming a pole, lamp or wire;
 * smoke, chimneys and spires it cannot see; a good frame loses 0.1).
 */
export function framingScore(report, { version = 2 } = {}) {
  const ps = report.perSample, n = ps.length || 1;
  const edge = (p) => (p.box ? Math.abs((p.box[0] + p.box[2]) / 2) : 2);
  if (version === 1) {
    const sweet = ps.filter((p) => p.seen && p.heightM <= 6 && p.pitchDeg >= -15 && p.size >= 0.3 && p.size <= 0.62 && p.whole && edge(p) <= 0.3 && p.fore.share < FORE_SHARE).length / n;
    const bad = ps.filter((p) => !p.seen || p.pitchDeg < -18 || p.heightM > 13 || p.size < 0.2 || (!p.whole && p.size < 0.58) || edge(p) > 0.5 || p.fore.share >= 0.06).length / n;
    return { sweet, bad };
  }
  if (version === 2) {
    const sweet = ps.filter((p) => p.seen && p.whole && p.heightM <= 3 && p.pitchDeg >= -6 && p.size >= 0.4 && p.size <= 0.68
      && p.box && p.box[1] <= -0.5 && edge(p) <= 0.35 && Math.abs(p.facing ?? 0) >= 0.15).length / n;
    const bad = ps.filter((p) => !p.seen || p.pitchDeg < -15 || p.heightM > 8 || p.size < 0.3 || (!p.whole && p.size < 0.58)
      || edge(p) > 0.5 || (p.box && p.box[1] > -0.3)).length / n;
    return { sweet, bad };
  }
  const low = (p) => p.heightM <= 3 && p.pitchDeg >= -6 && p.size >= 0.4 && p.size <= 0.68;
  const raised = (p) => p.heightM > 3.5 && p.heightM <= 7 && p.pitchDeg >= -20 && p.pitchDeg <= -8 && p.size >= 0.45 && p.size <= 0.68
    && p.distM >= 10 && p.distM <= 19;
  const sweet = ps.filter((p) => p.seen && p.whole && (low(p) || raised(p)) && p.box && p.box[1] <= -0.5 && edge(p) <= 0.35
    && Math.abs(p.facing ?? 0) >= 0.15).length / n;
  const bad = ps.filter((p) => !p.seen || p.pitchDeg < -22 || p.heightM > 8 || p.size < 0.3 || (!p.whole && p.size < 0.58)
    || edge(p) > 0.5 || (p.box && p.box[1] > -0.3)).length / n;
  const flaw = ps.filter((p) => (p.fore?.clutter ?? 0) >= 0.02 || (p.fore?.zone ?? 0) >= 0.005 || p.sliced > 0).length / n;
  const gunTight = ps.filter((p) => p.gunRoom != null && p.gunRoom < 0.1).length / n;
  const merger = ps.filter((p) => p.merger > 0).length / n;
  return { sweet, bad, flaw, gunTight, merger };
}

/**
 * The take's still moments (owner 2026-10-06: "the stills from those are nice, will we use them too?"), each a 4K
 * frame the finals render: the designated moment kept where the hero stands centred and clear there, else the nearest
 * such sample; and the close portrait, the sample where the lens comes nearest the hull (not under `minDistM`, so the
 * frame holds it) with the hero centred and clear, at least `apartMs` from the first. Ends of the take are left out
 * (the loop's crossfade). Returns [ms, ...].
 */
export function stillMoments(scene, model, designatedMs, { minDistM = 8, apartMs = 900, edgeMs = 400, nearMs = 700, burstMs = 1200 } = {}) {
  const dur = scene.storyboard?.durationMs ?? 0;
  // media wave m1 (2026-10-07): a still keeps the whole hull in frame (not cut by an edge), its centre in the middle
  // band of the frame (not squeezed to one side), nothing big in front of it, and no burst at the hero just before (dust
  // or a blast would bury it): one on the hero, or one placed within its reach of the hull or of the lens's line to it
  // (S04's barrage at 5 s)
  const buried = burstsAt(scene, { burstMs });
  const framed = (p) => p.whole && p.box && Math.abs((p.box[0] + p.box[2]) / 2) <= 0.4;
  const open = (p) => !(p.fore?.zone > FORE_ZONE);
  const samples = lensReport(scene, model).perSample.filter((p) => p.seen && p.clear && p.tMs >= edgeMs && p.tMs <= dur - edgeMs);
  // the strictest rule set that leaves a moment: all of them, then the bursts allowed, then the foreground too; the
  // close portrait looks through the same tiers on its own, so a take keeps its two stills
  const pools = [samples.filter((p) => framed(p) && open(p) && !buried(p)), samples.filter((p) => framed(p) && open(p)), samples.filter(framed)];
  const good = pools.find((g) => g.length) ?? [];
  if (!good.length) return [designatedMs];
  // the key moment: the designated instant if it frames well, else the best-framed sample within nearMs of it (the
  // larger hull wins), else the nearest good sample
  const near = good.filter((p) => Math.abs(p.tMs - designatedMs) <= nearMs);
  const exact = near.find((p) => Math.abs(p.tMs - designatedMs) < 50);
  const first = exact ? designatedMs : near.length ? near.reduce((a, b) => (b.size > a.size ? b : a)).tMs
    : good.reduce((a, b) => (Math.abs(b.tMs - designatedMs) < Math.abs(a.tMs - designatedMs) ? b : a)).tMs;
  // the close portrait: the largest hull on screen, at least apartMs from the first, never nearer than minDistM
  // (a close portrait is close: at least 60 % of the largest framed hull in the take, and 18 % of the frame's height)
  const largest = Math.max(0, ...pools[2].filter((p) => p.distM >= minDistM).map((p) => p.size));
  const closeEnough = (p) => p.size >= Math.min(largest, Math.max(0.18, 0.6 * largest));
  let close = null;
  for (const pool of pools) {
    close = pool.filter((p) => p.distM >= minDistM && Math.abs(p.tMs - first) >= apartMs && closeEnough(p)).sort((a, b) => b.size - a.size)[0];
    if (close) break;
  }
  return close ? [first, close.tMs] : [first];
}
