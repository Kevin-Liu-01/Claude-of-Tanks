// inputHoldToggle.selftest.mjs — hold or toggle for every hold action, and the perf meter off by default (brand-ui SPEC
// 12.1.6 and 14; PLAN BUI-F9). Copyright © 2026 Kevin B. Liu.
//
//  1. Every hold action can toggle: the input layer's (fire, handbrake, gun hold) latch on one press and release on the
//     next, from a key, a mouse button or a touch control; the physical release is ignored; a menu, a blur and a player
//     who can no longer drive release every latch; a toggled burst fires until the next press, which fires nothing. The
//     HUD's roster key toggles too. The RMB action's hold or toggle is its Right click mode alone (item 259, one datum):
//     the generic latch never takes it, a toggle saved for it before carries over to Toggle Aim once, and the Settings
//     panel sets it on Controls with Accessibility's link row pointing there.
//  2. Every hold in the shell is accounted for: each key or pointer release handler outside the input layer is a hold
//     action with a toggle path, or a gesture that is not a hold (drag, rebind capture), named below.
//  3. The FPS/ping meter is off for new profiles and for profiles saved before the default changed; an explicit choice
//     saved since is kept; the touch HUD no longer forces it on.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createInput } from './input.ts';
import { createPlayerFrameInput } from './playerFrameInput.ts';
import { A11Y } from '../ui/accessibilityPreferences.ts';
import { ACCESSIBILITY_KEY, HOLD_ACTIONS } from '../ui/accessibilitySettings.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (path) => readFileSync(`${ROOT}${path}`, 'utf8');
const prior = { window: globalThis.window, document: globalThis.document, localStorage: globalThis.localStorage };
let clock = 1000;
const realNow = performance.now.bind(performance);
performance.now = () => clock;
const key = (type, code, extra = {}) => Object.assign(new Event(type, { cancelable: true }), { code, repeat: false, ...extra });
const mouse = (type, button) => Object.assign(new Event(type, { cancelable: true }), { button });
const fresh = (stored = new Map()) => {
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { hidden: false, pointerLockElement: null });
  globalThis.localStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) };
  return createInput();
};
const toggles = (...actions) => { A11Y.toggles = new Set(actions); };

try {
  /* 1. hold or toggle ------------------------------------------------------------------------------------------ */
  assert.deepEqual([...HOLD_ACTIONS], ['fire', 'handbrake', 'freeLook', 'rosters'], 'the hold actions');
  {
    const input = fresh();
    toggles();
    window.dispatchEvent(key('keydown', 'Space'));
    assert.equal(input.getState().handbrake, true, 'Hold: the handbrake holds while Space is down');
    window.dispatchEvent(key('keyup', 'Space'));
    assert.equal(input.getState().handbrake, false, 'and releases with it');

    toggles('handbrake', 'freeLook');
    for (const [code, action, read] of [['Space', 'handbrake', () => input.getState().handbrake], ['CapsLock', 'freeLook', () => input.isDown('freeLook')]]) {
      window.dispatchEvent(key('keydown', code));
      window.dispatchEvent(key('keydown', code, { repeat: true }));
      assert.equal(read(), true, `Toggle: one press latches ${action} (key repeat never flips it)`);
      window.dispatchEvent(key('keyup', code));
      clock += 5000;
      assert.equal(read(), true, `${action} stays latched with the key up`);
      window.dispatchEvent(key('keydown', code));
      assert.equal(read(), false, `the next press releases ${action}`);
      window.dispatchEvent(key('keyup', code));
      assert.equal(read(), false, `and no queued tap reports ${action} for one more frame`);
    }
    // a touch control (the aircraft's climb button presses the handbrake action)
    input.pressVirtual('handbrake');
    input.releaseVirtual('handbrake');
    assert.equal(input.getState().handbrake, true, 'a touch press latches too');
    clock += 6000;
    assert.equal(input.virtualActive(), true, 'a touch latch keeps the touch lane live past its idle window');
    input.tapVirtual('handbrake');
    assert.equal(input.getState().handbrake, false, 'and the next tap releases it');
    // releases
    window.dispatchEvent(key('keydown', 'Space'));
    window.dispatchEvent(new Event('blur'));
    assert.equal(input.getState().handbrake, false, 'blur releases every latch');
    window.dispatchEvent(key('keydown', 'Space'));
    input.setEnabled(false);
    input.setEnabled(true);
    assert.equal(input.getState().handbrake, false, 'a menu open releases every latch');
    window.dispatchEvent(key('keydown', 'Space'));
    const frame = createPlayerFrameInput({ input, hasAmmo: () => true, forceFire: () => false });
    const player = { input: { throttle: 0, steer: 0, brake: false, fire: false, shellSlot: 0 }, combat: { destroyed: true } };
    frame.poll({ dtSeconds: 1 / 60, inBattle: true, paused: false, killcamActive: false, cameraLocked: false, rigMode: 'ARCADE', player });
    assert.equal(input.getState().handbrake, false, 'a player who can no longer drive (a wreck) loses every latch');
    frame.dispose();
  }
  {
    // Fire: a toggled burst is the full-auto hold, latched; the press that ends it fires nothing.
    const input = fresh();
    toggles('fire');
    window.dispatchEvent(mouse('mousedown', 0));
    window.dispatchEvent(mouse('mouseup', 0));
    assert.equal(input.getState().fire, true, 'the first press fires');
    clock += 3000;
    assert.equal(input.getState().fire, true, 'and keeps firing, as a held trigger does, with the button up');
    window.dispatchEvent(mouse('mousedown', 0));
    assert.equal(input.getState().fire, false, 'the next press stops the burst');
    clock += 10;
    assert.equal(input.getState().fire, false, 'without buffering one more shot');
    window.dispatchEvent(mouse('mouseup', 0));
    toggles();
    window.dispatchEvent(mouse('mousedown', 0));
    window.dispatchEvent(mouse('mouseup', 0));
    clock += 300;
    assert.equal(input.getState().fire, false, 'Hold again: a click is one buffered shot, then nothing');
  }
  {
    // RMB (item 259, one datum): its hold or toggle is the Right click mode alone; a stale latch flag never takes it.
    const input = fresh();
    toggles('freeCamera');
    input.setSetting('rmbMode', 'hold');
    window.dispatchEvent(mouse('mousedown', 2));
    assert.equal(input.isDown('freeCamera'), true, 'Hold to Aim: the aim holds while the button is down');
    window.dispatchEvent(mouse('mouseup', 2));
    assert.equal(input.isDown('freeCamera'), false, 'and lets go with it: the generic latch never takes the RMB action');
    input.setSetting('rmbMode', 'toggle');
    window.dispatchEvent(mouse('mousedown', 2));
    assert.equal(input.isDown('freeCamera'), true, 'Toggle Aim reads the button level (its own toggle runs on the edge)');
    window.dispatchEvent(mouse('mouseup', 2));
    assert.equal(input.isDown('freeCamera'), false);
    toggles();
  }
  {
    // a toggle saved for the RMB action before item 259 carries over to Toggle Aim once and leaves the record (input.ts
    // reads the record by its key's value, LEGACY_A11Y_KEY, so the accessibility module stays out of the boot graph)
    assert.equal(ACCESSIBILITY_KEY, 'cot.accessibility.v1');
    assert.match(read('src/game/input.ts'), /const LEGACY_A11Y_KEY = 'cot\.accessibility\.v1';/);
    const stored = new Map([['cot.accessibility.v1', JSON.stringify({ toggles: ['fire', 'freeCamera'] })]]);
    const input = fresh(stored);
    assert.equal(input.getSettings().rmbMode, 'toggle', 'a saved RMB toggle becomes Toggle Aim');
    assert.deepEqual(JSON.parse(stored.get('cot.accessibility.v1')).toggles, ['fire'], 'and leaves the accessibility record');
    input.setSetting('rmbMode', 'hold');
    assert.equal(fresh(stored).getSettings().rmbMode, 'hold', 'so a later Hold to Aim stands');
    const free = new Map([['cot.accessibility.v1', JSON.stringify({ toggles: ['freeCamera'] })], ['cot.settings.v1', JSON.stringify({ rmbMode: 'freelook' })]]);
    assert.equal(fresh(free).getSettings().rmbMode, 'freelook', 'a chosen mode other than Hold to Aim is kept');
  }
  // The HUD's roster key (Tab) and its blur release.
  const hud = read('src/ui/hud.ts');
  assert.match(hud, /if \(!A11Y\.toggles\.has\('rosters'\)\) root\.classList\.add\('rosters-expanded'\);\s*else if \(!event\.repeat\) root\.classList\.toggle\('rosters-expanded'\);/,
    'Tab toggles the rosters when the player chose toggle (key repeat never flips them)');
  assert.match(hud, /event\.code === 'Tab' && !A11Y\.toggles\.has\('rosters'\)\) collapseRosters\(\)/, 'and Tab up leaves them open then');
  // The settings panel offers the choice for every one of them.
  const settingsSource = read('src/ui/settings.ts');
  assert.match(settingsSource, /for \(const action of HOLD_ACTIONS\) \{\s*a11ySeg\(holds,/, 'the Accessibility settings offer Hold / Toggle for each');
  assert.match(settingsSource, /if \(def\.id === 'freeCamera'\) rmbModeRow\(card\);/, 'the Right click mode sits under the RMB binding on Controls');
  assert.equal((settingsSource.match(/className: 'cot-set-rmb'/g) || []).length, 1, 'and nowhere else (one datum, one place)');
  assert.match(settingsSource, /settingLabel\(rmbLink, t\('action\.freeCamera'\), SETTINGS_ACTION_ICONS\.freeCamera\);[\s\S]{0,200}cot-set-link/,
    'Accessibility links to it');
  // the datum is registered once, on the Controls row (src/ui/surfaceRegistry.ts: the duplicate census stays at zero)
  const { SURFACE_REGISTRY } = await import('../ui/surfaceRegistry.ts');
  assert.deepEqual(SURFACE_REGISTRY['rmb-mode']?.places.map((place) => [place.screen, place.surface]), [['settings', '#cot-set-rmb-mode']],
    'the Right click mode has one place: the Controls row');
  assert.match(settingsSource, /markDatum\(el\('div', 'cot-set-row', parent\), 'rmb-mode'\);\s*row\.id = 'cot-set-rmb-mode';/, 'which marks it');

  /* 2. every hold is accounted for ------------------------------------------------------------------------------- */
  // A release handler (keyup, pointerup / mouseup / touchend) is how a hold is built. Each one in the game shell is a
  // hold action with a toggle path above, or one of these, which are not holds a player keeps down to act.
  const NOT_HOLDS = {
    'src/ui/components/hoverTip.ts': 'the kit\'s hover tip: a touch hold shows a control\'s name and ends its own press, never an action',
    'src/ui/hud.ts': 'Tab rosters (a HOLD_ACTIONS member) and the roster lists keeping keys from the game while focused',
    'src/ui/touchControls.ts': 'drive stick and aim pad (analog drags), the fire button (drag-to-aim, then the input layer\'s fire), the climb button (the handbrake action), the free-look button (the freeLook hold action, pressVirtual: its toggle lives in the input layer), tap buttons',
    'src/ui/settings.ts': 'rebind capture: a tap cancels and holding Esc binds Escape itself (a capture gesture, not an action)',
    'src/ui/hudEditor.ts': 'dragging a HUD element',
    'src/ui/garage.ts': 'dragging the roster strip',
    'src/ui/customCamoStudio.ts': 'painting a stroke',
    'src/game/garageShowroomRuntime.ts': 'orbiting the showroom camera',
    'src/game/input.ts': 'the input layer itself (hold or toggle lives here)',
    'src/game/studio.ts': 'the Studio editor (BUI-ST1 owns its controls)',
    'src/ui/studioPanel.ts': 'dragging a Studio dial (BUI-ST1)',
    'src/ui/techTree.ts': 'panning the tech-tree board (a drag) and pinching it (zoom)',
    'src/ui/technicalDrawing.ts': 'panning the technical drawing (a drag; drawings-overhaul-259)',
    'src/ui/photoMode.ts': 'photo mode\'s camera keys (orbit, dolly, roll) held while the battle stands frozen, and its drag; never an action',
    'src/game/watchController.ts': 'a tap on the field rides the tank under it (watch-mode-243; the drone\'s climb, descend and boost are the handbrake, reloadMagazine and sniperToggle actions)',
    'src/ui/tutorial/tutorialRunner.ts': 'the first-game tutorial\'s input guard (272, 9c670553f5): a key the Garage card swallowed on its way down is swallowed on its way up too, so the Garage never sees half a press; no action is held',
    'src/ui/couchBriefing.ts': 'the couch briefing\'s Enter/Space step (pad-controls-274, 0b0296add3): the key\'s release is swallowed so a step acts once; no action is held',
    'src/ui/replayBar.ts': 'scrubbing the replay\'s timeline (replay-system, 9aa77f7e3f): a drag on its track seeks, its release ends the drag; no action is held',
  };
  const files = ['src/ui/hud.ts', 'src/ui/touchControls.ts', 'src/ui/settings.ts', 'src/ui/hudEditor.ts', 'src/ui/garage.ts',
    'src/ui/customCamoStudio.ts', 'src/game/garageShowroomRuntime.ts', 'src/game/input.ts', 'src/game/studio.ts', 'src/ui/studioPanel.ts',
    'src/game/watchController.ts', 'src/ui/components/hoverTip.ts', 'src/ui/techTree.ts', 'src/ui/technicalDrawing.ts',
    'src/ui/tutorial/tutorialRunner.ts', 'src/ui/couchBriefing.ts', 'src/ui/replayBar.ts', 'src/ui/photoMode.ts'];
  const { execFileSync } = await import('node:child_process');
  const found = execFileSync('git', ['grep', '-l', '-I', '-E', "addEventListener\\('(keyup|pointerup|mouseup|touchend)'|onpointerup=", '--', 'src/ui', 'src/game', 'src/app', 'src/main.ts'],
    { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter((f) => f && !/\.selftest\.|\.test\./.test(f)).sort();
  assert.deepEqual(found, [...files].sort(), 'every release handler in the shell is a hold action or a named non-hold');
  for (const file of files) assert.ok(NOT_HOLDS[file], `${file} is accounted for`);

  /* 3. the perf meter -------------------------------------------------------------------------------------------- */
  {
    const stored = new Map();
    assert.equal(fresh(stored).getSettings().showPerfMeter, false, 'a new profile starts with the FPS/ping meter off');
    stored.set('cot.settings.v1', JSON.stringify({ showPerfMeter: true, volMaster: 0.5 }));
    const legacy = fresh(stored);
    assert.equal(legacy.getSettings().showPerfMeter, false, 'a profile saved under the old default (on, saved wholesale) gets the new default');
    assert.equal(legacy.getSettings().volMaster, 0.5, 'and keeps every other setting');
    legacy.setSetting('showPerfMeter', true);
    assert.equal(JSON.parse(stored.get('cot.settings.v1')).revision, 2, 'saves carry the settings revision');
    assert.equal(fresh(stored).getSettings().showPerfMeter, true, 'an explicit choice saved since is kept');
    legacy.setSetting('showPerfMeter', false);
    assert.equal(fresh(stored).getSettings().showPerfMeter, false);
  }
  assert.doesNotMatch(hud, /mobileRequired|cot-touch-layout'\);\s*if \(!netOptIn/, 'the touch HUD no longer forces the FPS strip on');
  assert.match(hud, /function updateNetReadout\(frame: HudFrame\): void \{\s*if \(!netOptIn\) return;/, 'the readout follows the player\'s choice on every device');
} finally {
  performance.now = realNow;
  A11Y.toggles = new Set();
  for (const [k, v] of Object.entries(prior)) {
    if (v === undefined) delete globalThis[k];
    else globalThis[k] = v;
  }
}

console.log(`hold or toggle: ${HOLD_ACTIONS.length} hold actions latch from keys, mice and touch, release on menus, blur and wrecks; `
  + 'RMB never toggled twice; every shell release handler accounted for; perf meter off by default, legacy profiles migrated');
