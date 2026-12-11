// sound-census-receipt.mjs — S2 of sfx-coverage-283: the sounds the census (src/audio/soundCensus.ts) names are PLAYED, not
// only declared. Each mode family boots its own battle (its mode, its vehicle, the airfield, the page's Math.random seeded)
// in its own browser while the run is queued for the render lock, then takes one short hold (tools/capture-hold.mjs
// runWarmHold) for its scripted actions: the real keys and the presses' own bus events, never the result events the audio
// hears. After each action it reads what the engine started: the voice pool's started voices (__COT_AUDIO.sfxLog) and the
// aerial and motor rigs' loops (__COT_AUDIO.rigLog), and holds each expected recording to having started.
//
//   node tools/audio/sound-census-receipt.mjs [--families=a,b] [--mute=<sfx id>[,<sfx id>...]] [--drop-press=<n>] [--out=DIR]
//
// --mute=<id> is the control: the page's requests for that recording's files are refused, so it never decodes and never
// starts; the family that expects it must fail. Every run holds the lock, a harness check included. The dev server binds the capture slot's port block (tools/capture-ports.mjs): port 0, OS-assigned, while the
// run warms outside a hold. Writes DIR/sound-census-receipt.json; exit 0 only when every expected recording started.
// (283, Main's ruling on P3) a sword press scene whose sound is missing is judged by the blade's state at the press: a move
// started, a refusal, or no move, no refusal and no press-time blocker (a DROPPED PRESS) FAIL; a blocker the sword code
// itself defines (a respawn or a reset stance, staggerS, stallS, swapS, a move playing) is VOID and plays again from a
// fresh prep, twice at most. Still VOID: INCONCLUSIVE, exit 75, never a pass. --drop-press=<n> is that rule's control: the
// sword family's nth scene's press is swallowed before the seat sees it, and the scene must FAIL as a dropped press.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer';
import { createServer } from 'vite';
import { runWarmHold, rememberWarm, rewarmPage, stubViteSocket } from '../capture-hold.mjs';
import { previewPortCandidates } from '../capture-ports.mjs';
import { BOOT_LOADED_EXPRESSION } from '../game-readiness.mjs';
import { launchGuardedBrowser } from '../browser-launch.mjs';
import { mapProbeLaunchOptions, mapProbeServerOptions, beginSoloBattle, sleep } from '../map-probe-runtime.mjs';
import { CONSUMABLE_CUE } from '../../src/audio/actionSounds.ts';
import { PLAYER_ACTION_BITS } from '../../src/sim/playerActions.ts';

const argv = process.argv.slice(2);
const arg = (name, fallback = null) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
// --mute=a,b,...: each listed recording refused (the control: one id a family, and every family must then fail on it)
const mute = arg('mute');
const muted = mute ? mute.split(',') : [];
const out = path.resolve(arg('out', path.join(process.env.HOME, 'cot-lanes/sfx-coverage-283/evidence/s2')));
const SEED = 283;
const MAP = 'airfield';
mkdirSync(out, { recursive: true });
const root = process.cwd();

const SHELL_SELECT = ['ammo_select', 'autoloader_carousel', 'basket_turn', 'bustle_index', 'dual_feed_switch'];

// ------------------------------------------------------------------------------------------------ page-side steps
/** The player alone: the bots paused and parked far off, the menus shut. */
const stagePage = () => {
  const D = window.__DEBUG, game = D.game, me = game.player;
  if (D.settings?.isOpen?.()) D.settings.close();
  for (const tank of game.tanks) {
    if (tank === me) continue;
    tank.aiCtl?.pause?.();
    const a = tank.state.pos;
    if (Math.hypot(a.x - me.state.pos.x, a.z - me.state.pos.z) < 200) a.set(a.x + 450, a.y, a.z + 450);
  }
  void window.__COT_AUDIO?.ctx?.resume?.();
  return { state: window.__COT_AUDIO?.ctx?.state ?? null, mode: game.ruleset?.mode ?? null, spec: me?.spec?.id ?? null };
};
/** The voice pool's last started voice and the audio clock, before an action. */
const markPage = () => {
  const A = window.__COT_AUDIO;
  return { seq: A.sfxLog.at(-1)?.seq ?? 0, t: A.ctx.currentTime };
};
/** What started since a mark: pool voices by sequence, rig loops by their start time. */
const startedPage = (mark) => {
  const A = window.__COT_AUDIO;
  return [...A.sfxLog.filter((e) => e.seq > mark.seq).map((e) => e.n), ...A.rigLog.filter((e) => e.t >= mark.t - 0.02).map((e) => e.n)];
};
/** One consumable in the first slot, ready, with something for it to do. */
const stageItemPage = (item) => {
  const p = window.__DEBUG.game.player, c = p.combat;
  p.consumables.items[0] = item;
  p.consumables.readyAt[0] = 0;
  p.consumables.charges[0] = null;
  if (p.consumables.until) p.consumables.until[item] = 0;
  const hurt = (name, state) => { const m = c.modules?.[name]; if (m) { m.hp = state === 'destroyed' ? 0 : Math.max(1, Math.round(m.maxHp * 0.3)); m.state = state; } };
  if (item === 'repair' || item === 'repair_large') hurt('engine', 'damaged');
  if (item === 'track_links') hurt('trackL', 'destroyed');
  if (item === 'first_aid') { const k = Object.keys(c.crew)[1]; c.crew[k] = false; }
  if (item === 'extinguisher') c.fire.burning = true;
  if (item === 'ammo_restock') c.ammo[0] = 0;
  if (item === 'smoke_reload' && c.auxiliary) c.auxiliary.smokeCharges = 0;
  return { items: [...p.consumables.items] };
};
/** The gun's trigger as the frame input reads it (playerFrameInput's forceFire: input.fire itself is rewritten each frame). */
const firePage = (on) => { window.__DEBUG.flags.forceFire = on; return true; };
/** The bus moments a failed scene is explained by (what the press reached), logged from the warm on. */
const WATCHED = ['tank:jump', 'tank:turbo', 'tank:thrust', 'tank:airSpin', 'ui:selfRight', 'ui:modeMoves', 'ui:aerialVision',
  'ui:visionChanged', 'ui:atgmToggle', 'ui:shellSelect', 'ui:shellSelected', 'ui:shellSelectionChanged', 'ui:magazineReload',
  'ui:magazineReloadStarted', 'ui:magazineReloadDenied', 'ui:actionRefused', 'ui:specialActionResult', 'shell:fired'];
const watchPage = (names) => {
  const log = window.__S2EV = [];
  for (const name of names) window.__DEBUG.bus.on(name, (e) => { log.push({ e: name, p: JSON.stringify(e ?? null).slice(0, 90) }); if (log.length > 400) log.shift(); });
};

// ------------------------------------------------------------------------------------------------ the families
const key = async (page, code, holdMs = 70) => { await page.keyboard.down(code); await sleep(holdMs); await page.keyboard.up(code); };
const waitFor = (page, fn, timeout, arg) => page.waitForFunction(fn, { timeout, polling: 100 }, arg).then(() => true, () => false);
/** One pull of the trigger once the gun is loaded (a held trigger is full-auto: 300 ms is one round, or one salvo). */
const fire = async (page) => {
  await waitFor(page, () => { const c = window.__DEBUG.game.player.combat; return !((c.gunReload || c.reload)?.t > 0); }, 20_000);
  await page.evaluate(firePage, true); await sleep(300); await page.evaluate(firePage, false);
};

/** A scene: what it does, which recordings must start (each inner list: any one of them), and what is staged before
 *  its mark (`prep`: a press whose own sound is not the scene's). `sword` ({ stance, from }) marks a blade press: the
 *  stance it must be pressed in and the stance the scene starts from (its VOID-rerun rule below). */
const scene = (name, expect, act, waitMs = 1500, prep = null, sword = null) => ({ name, expect, act, waitMs, prep, sword });
/** The cannon round chosen (the slot after the guided one), so Q has the missile to choose. */
const cannonRoundPage = () => {
  const p = window.__DEBUG.game.player, shells = p.spec.gun.shells;
  return { slot: p.combat.shellSlot, guided: shells[p.combat.shellSlot]?.guided === true, cannon: shells.findIndex((s) => !s.guided) };
};

// (283, Main's ruling on P3) a blade press reads the state the sword code itself refuses or swallows a press in, at the
// press: a press that starts no move, meets no refusal and no such state is a DROPPED PRESS and fails. Sounds the
// battle made around it (a hit, a ram) are logged as context, never a cause.
/** The player's blade as the sword code reads it, and the player's deaths, moves and refusals counted from the hold on. */
const swordStatePage = () => {
  const p = window.__DEBUG.game.player, b = p?.blade, m = b?.moves, S = window.__S2SW;
  const r = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v ?? null);
  return { alive: !!p && !p.combat?.destroyed, life: S?.life ?? null, slot: p?.input?.stanceSlot ?? p?.input?.shellSlot ?? null,
    stance: r(m?.stance), move: r(m?.move), moveT: r(m?.moveT), staggerS: r(m?.staggerS), swapS: r(m?.swapS), stallS: r(b?.stallS),
    serial: r(m?.serial), stamina: r(m?.stamina), moves: S?.moves.length ?? null, refused: S?.refused.length ?? null };
};
/** The sword family's own watch, once its hold starts: the player's deaths (its respawn serial), moves and refusals. */
const swordWatchPage = () => {
  const D = window.__DEBUG, S = window.__S2SW = { life: 0, deaths: [], moves: [], refused: [] };
  D.bus.on('tank:destroyed', (e) => { if (e?.id === D.game.player?.id) { S.life++; S.deaths.push({ killerId: e.killerId ?? null, cause: e.cause ?? null, t: Math.round(D.game.timeS * 100) / 100 }); } });
  D.bus.on('tank:move', (e) => { if (e?.id === D.game.player?.id) S.moves.push({ stance: e.stance, move: e.move }); });
  D.bus.on('tank:swordRefused', (e) => { if (e?.id === D.game.player?.id) S.refused.push(e.reason ?? null); });
  return true;
};
/** A blade's press offline, as playerBattleActions' pressSword sets it (LMB light, RMB heavy: the seat's action bit),
 *  with the blade's state read in the same page turn, just before. `drop` is the dropped-press control: the press is
 *  read and swallowed before it reaches the seat. */
const swordPressPage = ([bit, drop]) => {
  const state = window.__S2STATE(), p = window.__DEBUG.game.player;
  if (!drop) p.input.actionBits = (p.input.actionBits ?? 0) | bit;
  return state;
};
// --drop-press=<n>: the control; the sword family's nth scene (1-based) has its press swallowed, and must FAIL as dropped
const dropPress = Number(arg('drop-press', 0)) | 0;
let dropThisPress = false;
const swordPress = async (page, heavy, leanKey = null) => {
  if (leanKey) { await page.keyboard.down(leanKey); await sleep(150); }
  const press = await page.evaluate(swordPressPage, [heavy ? PLAYER_ACTION_BITS.SWORD_HEAVY : PLAYER_ACTION_BITS.SWORD_LIGHT, dropThisPress]);
  await sleep(400);
  if (leanKey) await page.keyboard.up(leanKey);
  return { press };
};
/** The press-time states the sword code itself holds a press back in (sim/swordMoves.ts stepSwordMoves, swordBlades.ts). */
const swordBlockers = (want, start, at) => {
  const out = [];
  if (!at.alive) out.push('destroyed');
  if (!start.alive) out.push('dead at the scene start; its respawn resets the stance');
  if (at.life !== start.life) out.push(`respawned (deaths ${start.life} -> ${at.life})`);
  if (at.stance !== want) out.push(`stance reset (${at.stance}, pressed for ${want})`);
  if (at.staggerS > 0) out.push(`staggerS ${at.staggerS}`);
  if (at.stallS > 0) out.push(`stallS ${at.stallS}`);
  if (at.swapS > 0) out.push(`swapS ${at.swapS}`);
  if (at.move !== -1) out.push(`move ${at.move} playing (moveT ${at.moveT})`);
  return out;
};
/** A blade press scene's verdict once its sound is missing: FAIL (a move started, a refusal, or a dropped press), or VOID
 *  for a press-time blocker. A prep that never reached the press is judged by the scene's start and the state it ended in. */
const swordVerdict = (s, start, press, end, rerun) => {
  const moved = end.serial !== (press ?? start).serial || end.moves > start.moves;
  const refusals = end.refused - start.refused;
  if (moved) return { verdict: 'FAIL', cause: 'a move started; its sound is missing' };
  const blockers = press ? swordBlockers(s.sword.stance, start, press)
    : [...(!start.alive ? ['dead at the scene start; its respawn resets the stance'] : []),
      ...(end.life !== start.life || !end.alive || end.alive !== start.alive ? [`respawned or destroyed during the prep (alive ${start.alive} -> ${end.alive}, deaths ${start.life} -> ${end.life})`] : []),
      ...(!rerun && start.stance !== s.sword.from ? [`stance reset before the scene (${start.stance}, the scene starts from ${s.sword.from})`] : [])];
  if (blockers.length) return { verdict: 'VOID', cause: blockers.join('; ') };
  if (refusals > 0) return { verdict: 'FAIL', cause: `refused (${refusals}) with no press-time blocker` };
  return { verdict: 'FAIL', cause: press ? 'DROPPED PRESS: no move, no refusal, no press-time blocker' : 'the prep failed with no blocker' };
};
const CONTEXT_SOUND = /^(hit_|nonpen_|pen_|ram_|ricochet|crash|impact)/;
/** A VOID scene's rerun: a fresh prep that brings back the stance it presses in, the blade idle. */
const swordRerunPrep = (want) => async (p) => {
  await swordRest();
  const st = await p.evaluate(() => window.__S2STATE());
  if (st.stance !== want || st.slot !== want) await key(p, `Digit${want + 1}`);
  await swordStanceReady(p, want);
};
/** The blade settled between scenes: past its recovery and the combo window, so the next press opens a new combo. */
const swordRest = () => sleep(1800);
// a stance key is taken only between moves, then the swap runs swapS: press once the blade holds the stance, swap done
const swordStanceReady = async (page, slot) => {
  const ok = await waitFor(page, (want) => { const m = window.__DEBUG.game.player?.blade?.moves;
    return !!m && m.stance === want && m.swapS <= 0 && m.move < 0; }, 4000, slot);
  if (!ok) throw new Error(`blade never held stance ${slot}: ${await page.evaluate(() => JSON.stringify(
    (({ stance, swapS, move }) => ({ stance, swapS, move }))(window.__DEBUG.game.player?.blade?.moves ?? {})))}`);
};

const FAMILIES = {
  equipment: { mode: 'standard', spec: 'm1a1_abrams_hc', scenes: [
    scene('round picked (key 2)', [SHELL_SELECT], (p) => key(p, 'Digit2')),
    ...Object.keys(CONSUMABLE_CUE).map((item) => scene(`consumable ${item} (key 4)`, [[CONSUMABLE_CUE[item].sound]], async (p) => {
      await p.evaluate(stageItemPage, item);
      await key(p, 'Digit4');
    }, 1200)),
    scene('scuttle held (Delete)', [['scuttle_arm']], (p) => key(p, 'Delete', 500)),
    scene('smoke with none left (G): refused', [['ui_error']], async (p) => {
      await p.evaluate(() => { const a = window.__DEBUG.game.player.combat.auxiliary; if (a) a.smokeCharges = 0; });
      await key(p, 'KeyG');
    }),
  ] },
  drum: { mode: 'standard', spec: 'leclerc_s2', scenes: [
    scene('magazine refilled after a shot (C)', [['drum_reload']], async (p) => { await fire(p); await sleep(2500); await key(p, 'KeyC'); }, 2000),
  ] },
  // the TTS: a cannon round to leave (the Sheridan's one round is its missile, so Q has nothing to toggle)
  missile: { mode: 'standard', spec: 'm551a1_tts', scenes: [
    scene('guided missile chosen (Q)', [[...SHELL_SELECT, 'missile_mode']], (p) => key(p, 'KeyQ'), 1500, async (p) => {
      const at = await p.evaluate(cannonRoundPage);
      if (at.guided && at.cannon >= 0) { await key(p, `Digit${at.cannon + 1}`); await sleep(900); }
    }),
    scene('guided missile fired: its motor heard in flight', [['missile_flight_loop']], fire, 2500, async (p) => {
      if (!(await p.evaluate(cannonRoundPage)).guided) { await key(p, 'KeyQ'); await sleep(900); }
    }),
  ] },
  rocket: { mode: 'standard', spec: 'tos1a_tagil', scenes: [
    scene('salvo fired: each rocket away and its motor heard in flight', [['rocket_launch'], ['rocket_flight_loop']], fire, 3000),
  ] },
  boost: { mode: 'turbo_ball', spec: 'm1a1_abrams_hc', scenes: [
    scene('jump (F)', [['rocket_jump']], (p) => key(p, 'KeyF'), 1200),
    // F in flight is a boost (sim/modeMoves.ts pressSelfRight): a fresh jump, then F while the hull is off the ground
    scene('boost in the air (F, then F in flight)', [['thruster_burn', 'thruster_puff']], async (p) => {
      await waitFor(p, () => window.__DEBUG.game.player.state.grounded !== false, 15_000);
      await sleep(800);
      await key(p, 'KeyF');
      if (!(await waitFor(p, () => window.__DEBUG.game.player.state.grounded === false, 3000))) throw new Error('the jump never left the ground');
      await sleep(200);
      await key(p, 'KeyF');
    }, 1500),
    scene('Turbo (Z)', [['rocket_turbo']], async (p) => {
      await waitFor(p, () => window.__DEBUG.game.player.state.grounded, 15_000);
      await sleep(800);
      await key(p, 'KeyZ');
    }, 1200),
    scene('Turbo recharged', [['boost_ready']], async () => {}, 8000),
  ] },
  drone: { mode: 'drone', spec: 'm1a1_abrams_hc', scenes: [
    scene('drone launched (V)', [['drone_spinup']], (p) => key(p, 'KeyV'), 4000),
    // the feed's view switch takes I once the drone's feed is up and its thermal view is ready (ui/aerialHud.ts)
    scene('sensor view changed (I)', [['camera_mode_switch']], async (p) => {
      const ready = await waitFor(p, () => { const b = document.querySelector('.cot-flight-hud .flight-view-switch');
        return !!b && b.closest('.cot-flight-hud').hidden === false && !b.disabled; }, 20_000);
      if (!ready) throw new Error('the feed view switch never enabled');
      await key(p, 'KeyI');
    }, 1200),
    scene('drone recalled (V), then docked', [['drone_recall'], ['drone_dock']], (p) => key(p, 'KeyV'), 20_000),
  ] },
  gunship: { mode: 'ac130', spec: 'm1a1_abrams_hc', scenes: [
    scene('weapon picked (key 2)', [['gunship_weapon_select']], (p) => key(p, 'Digit2'), 1200),
    scene('ammunition dropped (J): the chute, then the crate landing', [['supply_chute_open'], ['cache_drop']], (p) => key(p, 'KeyJ'), 8000),
  ] },
  // 283 merge (Main's ruling P3): the blade's moves by stance and lean, our own stance key heard at the press
  sword: { mode: 'sword_tanks', spec: 'm1a1_abrams_hc', scenes: [
    scene('Sabre light (LMB): the blade drawn, a medium swing', [['sword_draw'], ['sword_swing_medium']], (p) => swordPress(p, false), 1500, null, { stance: 0, from: 0 }),
    scene('Sabre forward + light: a lunge, a light thrust', [['sword_thrust_light']], (p) => swordPress(p, false, 'KeyW'), 1500, swordRest, { stance: 0, from: 0 }),
    scene('Sabre back + heavy: the guard raised', [['sword_guard_raise']], (p) => swordPress(p, true, 'KeyS'), 1500, swordRest, { stance: 0, from: 0 }),
    scene('stance key 3 (Greatsword): our swap heard at the key', [['sword_stance_swap']], (p) => key(p, 'Digit3'), 1200, swordRest),
    scene('Greatsword light: a heavy swing', [['sword_swing_heavy']], (p) => swordPress(p, false), 1800, swordRest, { stance: 2, from: 2 }),
    scene('Rapier light: a light thrust', [['sword_thrust_light']], (p) => swordPress(p, false), 1500, async (p) => { await swordRest(); await key(p, 'Digit2'); await swordStanceReady(p, 1); }, { stance: 1, from: 2 }),
  ] },
  range: { mode: 'proving_ground', spec: 'm1a1_abrams_hc', scenes: [
    scene('range reset (R)', [['range_reset']], (p) => key(p, 'KeyR'), 2500),
  ] },
};

// ------------------------------------------------------------------------------------------------ the run
const only = arg('families')?.split(',');
const tags = Object.keys(FAMILIES).filter((tag) => !only || only.includes(tag));
const receipt = { root, seed: SEED, map: MAP, mute, families: {}, errors: {} };
const writeReceipt = () => writeFileSync(path.join(out, 'sound-census-receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`);
process.on('exit', () => { try { writeReceipt(); } catch { /* the report is best effort on exit */ } });

let server = null;
async function startServer() {
  const options = mapProbeServerOptions(root, path.join(root, '.qa-dev/vite-sound-census'));
  options.server.port = previewPortCandidates()[0];
  server = await createServer(options);
  await server.listen();
  return server.httpServer.address().port;
}

/** One family's battle in its own browser (one booted battle a browser). */
async function warmFamily(tag, port) {
  const spec = FAMILIES[tag];
  const errors = receipt.errors[tag] = [];
  const browser = await launchGuardedBrowser(puppeteer, { ...mapProbeLaunchOptions({ width: 1280, height: 720 }),
    args: [...mapProbeLaunchOptions({ width: 1280, height: 720 }).args, '--autoplay-policy=no-user-gesture-required'] }, { label: 'sound-census' });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  await stubViteSocket(page);
  // a fixed seed: the page's every Math.random draw (bots, maps, variants) from one stream
  await page.evaluateOnNewDocument((seed) => {
    let s = seed >>> 0;
    Math.random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }, SEED);
  if (mute) {
    await page.setRequestInterception(true);
    const refused = (url) => muted.some((id) => new RegExp(`/audio/sfx/[^/]+/${id}_\\d+\\.webm`).test(url));
    page.on('request', (request) => (refused(request.url()) ? request.abort() : request.continue()));
  }
  page.on('pageerror', (error) => errors.push(String(error?.message ?? error).slice(0, 400)));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text().slice(0, 400)); });
  rememberWarm(page, {
    url: `http://127.0.0.1:${port}/?nosplash=1&tier=desktop&gfxreset=1`, ready: BOOT_LOADED_EXPRESSION,
    after: async (p) => {
      await beginSoloBattle(p, { specId: spec.spec, mapId: MAP, gameMode: spec.mode, settleMs: 2500, timeoutMs: 900_000 });
      // every recording the family expects decoded before the hold (a muted one fails here, and never starts)
      const ids = [...new Set(spec.scenes.flatMap((s) => s.expect.flat()))];
      await p.evaluate((list) => window.__COT_AUDIO.preload(list), ids).catch(() => {});
      await p.evaluate(watchPage, WATCHED);
    },
  });
  await rewarmPage(page);
  return { browser, page };
}

/** The family's scenes, inside its hold. */
async function runFamily(tag, page, signal) {
  const family = FAMILIES[tag];
  const record = receipt.families[tag] = { mode: family.mode, spec: family.spec, staged: await page.evaluate(stagePage), scenes: [] };
  if (family.scenes.some((s) => s.sword)) {
    await page.evaluate(`window.__S2STATE = ${swordStatePage.toString()}`);
    await page.evaluate(swordWatchPage);
  }
  await sleep(600);
  for (const [index, s] of family.scenes.entries()) {
    // a blade press scene is played again from a fresh prep when VOID, twice at most (Main's ruling: still VOID = INCONCLUSIVE)
    const attempts = [];
    for (let attempt = 0; attempt <= (s.sword ? 2 : 0); attempt++) {
      if (signal.aborted) break;
      const sc = await playScene(page, s, attempt === 0 ? s.prep : swordRerunPrep(s.sword.stance), s.sword && dropPress === index + 1, attempt > 0);
      attempts.push(sc);
      if (sc.verdict !== 'VOID') break;
    }
    if (!attempts.length) break;
    const last = attempts.at(-1);
    record.scenes.push({ ...last, attempts: attempts.length > 1 ? attempts.map(({ verdict, cause, missing, context }) => ({ verdict, cause, missing, context })) : undefined });
  }
  // the player's deaths in the family (who and what killed it): a VOID's context, never its verdict
  if (family.scenes.some((s) => s.sword)) record.deaths = await page.evaluate(() => window.__S2SW?.deaths ?? null);
}

/** One play of a scene: its prep, its mark, its act, and what started over its wait. */
async function playScene(page, s, prep, drop, rerun) {
  let error = null, acted = null;
  const start = s.sword ? await page.evaluate(() => window.__S2STATE()) : null;
  dropThisPress = drop;
  if (prep) try { await prep(page); } catch (e) { error = `prep: ${String(e?.message ?? e).slice(0, 300)}`; }
  const mark = await page.evaluate(markPage);
  const evMark = await page.evaluate(() => window.__S2EV.length);
  if (!error) try { acted = await s.act(page); } catch (e) { error = String(e?.message ?? e).slice(0, 300); }
  dropThisPress = false;
  // the pool's log keeps its last 256 starts, a busy fight's few seconds: read it as the scene runs, not once at its end
  const heard = new Set(await page.evaluate(startedPage, mark));
  for (const until = Date.now() + s.waitMs; Date.now() < until;) {
    await sleep(Math.min(400, Math.max(0, until - Date.now())));
    for (const id of await page.evaluate(startedPage, mark)) heard.add(id);
  }
  const started = [...heard];
  const events = await page.evaluate((n) => window.__S2EV.slice(n).filter((x) => x.e !== 'shell:fired' || x.p.includes('"isPlayer":true')), evMark);
  // why an expected recording did not start: the pool's refusals of it, and the audio's own battle state
  const wanted = s.expect.flat();
  const refused = await page.evaluate((m, ids) => (window.__COT_AUDIO.sfxRefused ?? []).filter((e) => e.t >= m.t - 0.02 && ids.includes(e.n)), mark, wanted);
  const audio = await page.evaluate(() => { const b = window.__COT_AUDIO.battleState(); return { phase: b.phase, over: b.over, voices: window.__COT_AUDIO.activeVoices(), listener: window.__COT_AUDIO.listenerState().kind }; });
  const missing = s.expect.filter((group) => !group.some((id) => started.includes(id))).map((group) => group.join('|'));
  const pass = missing.length === 0 && !error;
  const sc = { name: s.name, pass, verdict: pass ? 'PASS' : 'FAIL', cause: null, missing, started: [...new Set(started)], error, events, refused, audio };
  if (s.sword) {
    const end = await page.evaluate(() => window.__S2STATE());
    const press = acted?.press ?? null;
    Object.assign(sc, { blade: { start, press, end }, context: sc.started.filter((id) => CONTEXT_SOUND.test(id)), dropped: drop || undefined });
    if (!pass) Object.assign(sc, swordVerdict(s, start, press, end, rerun));
  }
  return sc;
}

const port = await startServer();
receipt.serverPort = port;
try {
  for (const tag of tags) {
    let warmed = null;
    const warm = async () => (warmed = await warmFamily(tag, port), { pages: [warmed.page], close: async () => { await warmed.browser.close(); } });
    const shoot = ({ signal }) => runFamily(tag, warmed.page, signal);
    // one hold a family, released between them (Main 2026-12-08: the second render slot is shared)
    await runWarmHold({ label: `sound-census-${tag}`, lockClass: 'render', place: `sfx-coverage-283-s2-${tag}`, maxFrozenMinutes: 20,
      warm, shoot });
    writeReceipt();
  }
} finally {
  await server?.close();
}

const scenes = Object.entries(receipt.families).flatMap(([tag, f]) => f.scenes.map((s) => ({ tag, ...s })));
const failed = scenes.filter((s) => s.verdict === 'FAIL');
const voided = scenes.filter((s) => s.verdict === 'VOID');
// a VOID scene is unrun, never a pass: still VOID after its reruns, the receipt is INCONCLUSIVE (exit 75)
receipt.verdict = failed.length ? 'FAIL' : voided.length ? 'INCONCLUSIVE' : 'PASS';
writeReceipt();
for (const s of scenes) {
  const tries = s.attempts ? ` [${s.attempts.map((a) => a.verdict).join(' -> ')}]` : '';
  const why = s.cause ? `; ${s.verdict === 'VOID' ? 'void' : 'cause'}: ${s.cause}` : '';
  const ctx = s.context?.length ? `; context: ${s.context.join(', ')}` : '';
  console.log(`${s.verdict.padEnd(4)} ${s.tag.padEnd(9)} ${s.name}${s.pass ? tries : ` — missing ${s.missing.join(', ')}${s.error ? ` (${s.error})` : ''}${why}${ctx}${tries}`}`);
}
const passed = scenes.filter((s) => s.verdict === 'PASS').length;
console.log(`sound-census-receipt: ${passed}/${scenes.length} scenes${voided.length ? `, ${voided.length} VOID` : ''}${mute ? ` (control: ${mute} muted)` : ''}${dropPress ? ` (control: sword scene ${dropPress}'s press dropped)` : ''} — ${receipt.verdict}`);
if (dropPress) {
  // the dropped-press control holds when that scene FAILS as a dropped press: never VOID, never a pass
  const s = receipt.families.sword?.scenes[dropPress - 1];
  const ok = s?.verdict === 'FAIL' && /^DROPPED PRESS/.test(s.cause ?? '');
  receipt.dropControl = { scene: s?.name ?? null, verdict: s?.verdict ?? null, cause: s?.cause ?? null, ok };
  writeReceipt();
  console.log(`sound-census-receipt dropped-press control: ${ok ? 'OK (FAIL as a dropped press)' : `BROKEN (${s?.verdict ?? 'no scene'}: ${s?.cause ?? ''})`}`);
}
if (muted.length) {
  // the control holds when every family run failed on a recording it had refused
  const caught = Object.fromEntries(tags.map((tag) => [tag, (receipt.families[tag]?.scenes ?? []).some((s) => s.missing.some((g) => g.split('|').some((id) => muted.includes(id))))]));
  receipt.control = { muted, caught, ok: Object.values(caught).every(Boolean) };
  writeReceipt();
  for (const [tag, ok] of Object.entries(caught)) console.log(`control ${tag.padEnd(9)} ${ok ? 'failed on its muted recording (the receipt sees it)' : 'DID NOT FAIL on a muted recording'}`);
  console.log(`sound-census-receipt control: ${receipt.control.ok ? 'OK' : 'BROKEN'}`);
}
process.exitCode = failed.length ? 1 : voided.length ? 75 : 0;
