import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getLocale, setLocale, t } from './i18n.ts';
import { battleControlHintGroups, crewVoiceItems } from './settings.ts';
import { CREW_LANGUAGES } from '../audio/vehicleAudioProfiles.ts';
import { SETTINGS_ACTION_ICONS, SETTINGS_OPTION_ICONS } from './settingsIcons.ts';
import { uiIconIds, uiIconSVG } from './uiIcons.ts';
import { FLIGHT_ACTIONS, VEHICLE_ACTIONS } from '../game/vehicleActions.ts';

const originalLocale = getLocale();
setLocale('en-US');

// (247) the first-battle strip: driving, the gun, the right button's role (by the setting), the sight and the menu; the
// tray's tiles carry the shell and consumable caps, so the strip names none of them
const holdGroups = battleControlHintGroups('hold');
assert.deepEqual(holdGroups.map(([, actionIds]) => actionIds[0]), ['forward', 'fire', 'freeCamera', 'sniperToggle', 'settingsMenu'],
  'the strip keeps the first battle\'s essentials');
assert.deepEqual(holdGroups.find(([, actionIds]) => actionIds[0] === 'freeCamera'),
  ['Aim', ['freeCamera']],
  'default RMB role stays distinct from dedicated gun hold');

const classicGroups = battleControlHintGroups('freelook');
assert.deepEqual(classicGroups.find(([, actionIds]) => actionIds[0] === 'freeCamera'),
  ['Gun Hold', ['freeCamera']],
  'controls reference follows the selected RMB behavior');
assert.ok(!holdGroups.some(([, actionIds]) => actionIds.some((id) => /^(shell|consumable)\d$/.test(id))),
  'the strip leaves the tray\'s keys to the tray');

const iconIds = new Set(uiIconIds());
for (const action of ['smoke', 'lights', 'roofGun', 'drone', 'aerialVision']) assert.ok(SETTINGS_ACTION_ICONS[action]);
// round 30 (2026-09-20): autoAim (T) and hitboxOverlay (H) join the remappable actions with their own icons;
// multiplayer v2 status surface (2026-09-26): networkPanel (F3) and leaveBattle (F4) join them;
// six battle modes (2026-10-02): the drone launch (V) joins them; the proving ground (2026-10-20): its reset (R) and
// moving targets (Y) join them
for (const action of ['rangeReset', 'rangeMoving']) assert.ok(iconIds.has(SETTINGS_ACTION_ICONS[action].id), `${action} wears an icon of the shared set`);
// the vehicle-action table (owner 2026-10-25, src/game/vehicleActions.ts): the ATGM (Q) joins them, and every vehicle and
// flight action wears the table's glyph, as the HUD's controls row and the Garage do
// Air Support (air-support-270): the strike view's binoculars (X) join them
// (death-flow-275) the scuttle (hold Delete) joins them; turbo-spin-275: Turbo (Z) and the air spin; photo mode (P, photo-mode-271) and Hide battle UI (F10, settings-unify-278) join them
assert.equal(Object.keys(SETTINGS_ACTION_ICONS).length, 44,
  'every remappable action has a settings icon');
for (const def of [...VEHICLE_ACTIONS, ...FLIGHT_ACTIONS].filter((entry) => entry.binding !== 'selfRight')) {
  assert.equal(SETTINGS_ACTION_ICONS[def.binding].id, def.glyph, `${def.binding} wears the table's ${def.glyph}`);
  assert.ok(iconIds.has(def.glyph), `${def.glyph} is in the shared set`);
}
// sfx engine redesign (2026-10-02): crew-radio language and the concussion toggle join the sound tab; the time of day
// is a row of its own (gauntlet 250)
// (battle-camera-264) the chase camera's five settings join the gameplay tab
// (mobile-hud-274) the first-use hints' switch joins the interface rows
// (notices-audit-275) the crew radio's captions join the sound tab's crew card
// (reload-others-275) the allies' and enemies' reload strips join them
// (settings-unify-278) Mute all joins the sound tab and the sticks' dead zone the controller card
// (mobile-controls-283) the touch look drag's way joins the touch aim card
assert.deepEqual(Object.keys(SETTINGS_OPTION_ICONS).sort(), [
  'aiDifficulty', 'aimSmoothing', 'alarmHeartbeat', 'armorAimOverlay', 'audioConcussion', 'battleTimes',
  'cameraDistance', 'cameraFov', 'cameraFraming', 'cameraHeight', 'cameraShoulder', 'crewCaptions', 'crewVoice',
  'foliageSeeThrough', 'graphicsQuality', 'hideBattleUi', 'invertY', 'isometricView', 'muteAll', 'padDeadzone', 'padSensitivity', 'rmbMode', 'sensitivity',
  'showAllyReload', 'showDebugHud', 'showDirectionalHitValues', 'showEnemyReload', 'showHints', 'showPerfMeter',
  'sniperSensScale', 'touchDragCamera', 'volAmbience',
  'volCombat', 'volEngine', 'volMaster', 'volUi', 'volVoice',
  'increasedZoom', // (scope-and-names-278) Controls › Increased zoom, the sniper wheel's ×16/×25 steps
].sort(), 'every gameplay, sound, and graphics option has a settings icon');

// battle-camera-264 (owner 2026-10-28: "be able to change and alter this camera angle as u like in settins"): the
// Gameplay tab's Camera card, the panel's own slider (its range and number field, both named) for height, distance,
// framing and field of view at their ranges, the kit's segmented control for the shoulder, and a named reset on each row
{
  const source = readFileSync(new URL('./settings.ts', import.meta.url), 'utf8');
  // (improve-271 plan 028) a preset picked in the same visit as a language switch is applied before the reload
  assert.match(source, /if \(item\.id === getLocale\(\)\) return;\s*(?:\/\/[^\n]*\n\s*)*commitGraphics\(\);\s*setLocale\(item\.id\);[\s\S]{0,300}window\.location\.assign\(/,
    'the language switch commits the staged graphics preset before it navigates');
  // (settings-unify-278) in a battle a language is saved and waits: the Garage's phase switches it, never the battle
  assert.match(source, /if \(inBattle\) \{\s*(?:\/\/[^\n]*\n\s*)*pendingLocale = item\.id === getLocale\(\) \? null : item\.id;\s*rememberLocale\(item\.id\);/,
    'a language picked in battle is saved, not switched');
  assert.match(source, /if \(phase === 'garage'\) applyPendingLocale\(\);/, 'the Garage switches a language the battle saved');
  assert.match(source, /cameraCard\(body\);/, 'the Gameplay tab carries the Camera card');
  for (const key of ['cameraHeight', 'cameraDistance', 'cameraFraming', 'cameraFov']) {
    assert.match(source, new RegExp(String.raw`slider\(t\('settings\.camera\.[a-z]+'\), '${key}'`), `${key} is a slider row`);
  }
  assert.match(source, /const \[min, max\] = CHASE_CAMERA_RANGES\[key\];/, 'each slider spans its setting\'s range (chaseFraming.ts)');
  assert.match(source, /segmented\(\{ label: shoulderLabel, className: 'cot-set-shoulder'/, 'the shoulder is the kit\'s segmented control');
  assert.match(source, /el\('button', 'cot-c-btn cot-c-btn--36 cot-c-btn--icon cot-c-btn--quiet cot-set-reset', host\);/,
    'each row\'s reset is the kit\'s quiet icon button (by its classes: the factory stays off the Gallery\'s boot chunk)');
  assert.match(source, /reset\.setAttribute\('aria-label', t\('settings\.camera\.reset', \{ label \}\)\);/, 'named for its row');
  assert.match(source, /input\.setSetting\(key, CHASE_CAMERA_DEFAULTS\[key\]\);/, 'a reset returns the setting to its default');
  assert.match(source, /range\.setAttribute\('aria-label', label\);/, 'a slider\'s range is named');
  for (const [key, en] of [['title', 'Camera'], ['height', 'Camera height'], ['distance', 'Camera distance'], ['shoulder', 'Camera shoulder'],
    ['framing', 'Vertical framing'], ['fov', 'Field of view'], ['shoulderLeft', 'Left'], ['shoulderCentre', 'Center'],
    ['shoulderRight', 'Right']]) assert.equal(t(`settings.camera.${key}`), en);
  assert.equal(t('settings.camera.reset', { label: 'Field of view' }), 'Reset Field of view to default');
  const zh = JSON.parse(readFileSync(new URL('./i18nCatalog.zh-CN.json', import.meta.url), 'utf8'));
  for (const key of ['title', 'height', 'distance', 'shoulder', 'shoulderLeft', 'shoulderCentre', 'shoulderRight', 'framing', 'fov',
    'reset', 'unitMetres', 'note']) {
    assert.ok(zh[`settings.camera.${key}`] && zh[`settings.camera.${key}`] !== t(`settings.camera.${key}`), `zh-CN translates settings.camera.${key}`);
  }
  assert.match(zh['settings.camera.reset'], /\{label\}/, 'the zh reset keeps its placeholder');
}

for (const [key, spec] of Object.entries({ ...SETTINGS_ACTION_ICONS, ...SETTINGS_OPTION_ICONS })) {
  assert.ok(iconIds.has(spec.id), `${key} references a shared UI icon`);
  assert.match(uiIconSVG(spec.id, 16), /^<svg[\s\S]*<\/svg>$/, `${key} renders valid inline SVG`);
}
// the shell slots' number is their label's (Shell slot 1), not a badge over the glyph (gauntlet 250: a badge read as a
// stray accent chip against the label)
assert.ok(['shell1', 'shell2', 'shell3'].every((id) => !('badge' in SETTINGS_ACTION_ICONS[id])), 'shell slots carry no badge');
// The armour-overlay glyph follows the one icon rule (brand-ui BUI-F4): drawn once in the sprite, coloured by its
// row's tone through currentColor, never with baked thickness colours.
const armorSvg = uiIconSVG(SETTINGS_OPTION_ICONS.armorAimOverlay.id, 16);
assert.match(armorSvg, /href="#i-armorFlashlight-s"/, 'the armour overlay draws its own glyph (its 16-unit master: item 259)');
assert.doesNotMatch(armorSvg, /#[0-9a-f]{6}/i, 'the armour overlay glyph carries no baked colour');

// (settings-unify-278, Kevin 2026-11-25: "combine the pause modal and settings modal (we take settings modal)") the
// battle's one pause screen is Settings: no veil, and its footer holds the battle's actions, Resume its one primary
{
  const source = readFileSync(new URL('./settings.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /cot-resume|rz-go|showResumeVeil|hideResumeVeil|inputOwner\.(show|hide)Veil/, 'the click-to-resume veil is gone');
  assert.match(source, /cot-set-btn resume cot-c-btn cot-c-btn--36 cot-c-btn--primary" type="button" hidden>\$\{t\('settings\.pauseResume'\)\}/,
    'Resume is the footer\'s one primary');
  assert.match(source, /resumeBtn\.addEventListener\('click', \(\) => api\.close\(\)\);/, 'Resume closes the panel (its relock rides the click)');
  assert.match(source, /show\(resumeBtn, isGamePaused\(\)\);\n    show\(photoBtn, !!opts\.photo\?\.available\(\)\);\n    show\(leaveBtn, !!\(canLeaveBattle\(\) && onLeaveBattle\)\);/,
    'Resume shows while the panel pauses a live battle, Photo where a solo battle may open it, Leave while there is a battle to leave');
  assert.match(source, /if \(document\.hasFocus\(\) && !document\.hidden\) openPanel\(\);\n      else pauseToSettings\('pause'\);/,
    'a lost page pauses into Settings');
  // (photo-from-pause-279) a refused relock keeps the battle paused in Settings unless a mode that owns the free pointer
  // (photo mode) holds it. The receipt reads the order inside relockRefused (the closed-battle return, the owner guard
  // and its return, then the pause), not adjacency; a planted body with no pause must fail it.
  const relockOrderHolds = (text) => {
    const body = text.match(/function relockRefused\(retryInMs: number\): void \{\n([\s\S]*?)\n  \}\n/)?.[1];
    if (!body) return false;
    let at = 0;
    for (const step of [
      /if \(open \|\| !isBattleActive\(\)\) return;/,
      /const owner = input\.pointerUnlockOwner\(\);/,
      /if \(owner !== null && owner !== 'settings'\) return;/,
      /pauseToSettings\('relock'\);/,
    ]) {
      const hit = body.slice(at).match(step);
      if (!hit) return false;
      at += hit.index + hit[0].length;
    }
    return true;
  };
  assert.ok(relockOrderHolds(source), 'a refused relock keeps the battle paused in Settings, after the pointer owner\'s guard');
  const plantNoPause = source.replace(/(function relockRefused[\s\S]*?)    pauseToSettings\('relock'\);\n/, '$1');
  const plantPauseFirst = source.replace(/(    const owner = input\.pointerUnlockOwner\(\);\n    if \(owner !== null && owner !== 'settings'\) return;\n)(    pauseToSettings\('relock'\);\n)/, '$2$1');
  assert.ok(plantNoPause !== source && !relockOrderHolds(plantNoPause), 'planted control: a relockRefused with no pause fails the order receipt');
  assert.ok(plantPauseFirst !== source && !relockOrderHolds(plantPauseFirst), 'planted control: a pause before the pointer owner\'s guard fails the order receipt');
  assert.match(source, /if \(RESETTABLE_TABS\.has\(activeTab\)\) el\('div', 'cot-set-reset-row', body\)\.appendChild\(resetBtn\);/,
    'each resettable tab ends in its own Reset to defaults');
  assert.match(source, /const SETTINGS_TABS: readonly SettingsTab\[\] = \['controls', 'gameplay', 'interface', 'sound', 'graphics', 'accessibility'\];/,
    'six tabs: Interface took Language\'s picker');
  assert.equal(t('settings.pauseResume'), 'Resume');
  // the first battles show the strip at the rollout, and only on a keyboard and mouse; never over the first-game tutorial,
  // which teaches the controls itself (272's tutorial clause, re-pinned at 274.0)
  assert.match(source, /bus\.on\('battle:rollout', \(\) => \{ if \(!open && !document\.body\.classList\.contains\('cot-tutorial'\) && takeFirstBattleHint\(\)\) showHints\(\); \}\);/,
    'the rollout shows the first battles\' strip, never over the tutorial');
  assert.match(source, /if \(input\.isTouchLayout\?\.\(\) \|\| input\.isPadConnected\(\)\) return false;/,
    'a touch layout and a pad show no keyboard caps');
  // (owner 2026-10-25: "only make it come up when its needed") the strip shows the groups still unused; each leaves as
  // its control is pressed and stays learned; the strip leaves at the player's first engagement and with a kill cam
  assert.match(source, /const HINT_GROUP_IDS = \['move', 'fire', 'aim', 'sniper', 'menu'\] as const;/, 'one id per group, in the strip\'s order');
  assert.match(source, /if \(record\.battles >= HINT_BATTLES \|\| HINT_GROUP_IDS\.every\(\(id\) => record\.learned\.has\(id\)\)\) return false;/,
    'a player who has used every control sees no strip');
  assert.match(source, /\.filter\(\(\{ id \}\) => !record\.learned\.has\(id\)\)/, 'only the groups still unused show');
  assert.match(source, /hintListeners\.push\(input\.onAction\(action, \(\) => learnHint\(id\)\)\)/, 'a group leaves as its control is pressed');
  assert.match(source, /bus\.on\('ui:playerEngaged', \(\) => fadeHints\(\)\);/, 'the first engagement ends the strip');
  // (2026-11-02 audit F4: the kill-cam latch is the input owner's, battleInputOwner.ts; the panel's handler only clears up)
  assert.match(source, /bus\.on\('killcam:begin', \(\) => \{\s*hideHints\(\);/, 'a kill cam ends the strip');
  // the footer's actions write only on change: updateGear's 150 ms sweep calls the sync while the panel is up, and a
  // rewritten attribute at rest fails the idle census (266; tools/hud-self-measure.browser.selftest.mjs)
  assert.match(source, /const show = \(button: HTMLButtonElement, on: boolean\): void => \{ if \(button\.hidden === on\) button\.hidden = !on; \};/,
    'the footer\'s sync writes only when a button must change');
  assert.match(source, /setInterval\(updateGear, 150\);/, 'the sweep it guards is still the 150 ms one');
  // its seat: over the vehicle-controls row (battleHudLayout.ts); never over the scope, a flight, Watch or a spectated battle
  // (gauntlet r3: the planner's place, over the rack's centre or beside the speedometer, battleHudLayout.ts hintsPlace)
  assert.match(source, /\.cot-hints\{position:fixed;left:var\(--hud-hints-x,50%\);top:var\(--hud-hints-bottom,calc\(var\(--hud-systems-top,/, 'the strip seats over the controls row');
  assert.match(source, /body\.cot-hud-aerial \.cot-hints,html\[data-cot-scoped\] \.cot-hints,html\[data-cot-strike-view\] \.cot-hints,html\[data-watch\] \.cot-hints,body\.cot-spectating \.cot-hints\{display:none;\}/,
    'the scope, the strike view, a flight, Watch and spectating hide the strip');
}

// crew-languages-270 (owner 2026-11-06: "also that selection should be in languages"): Crew voices lists National crews,
// then every pack as a language named in the interface's language (its own name beside it where that differs), sorted
// by that name, with no flags; the stored value stays the pack's tag
for (const locale of ['en-US', 'zh-CN']) {
  setLocale(locale);
  const items = crewVoiceItems();
  assert.equal(items[0].id, 'national', `${locale}: National crews comes first`);
  const languages = items.slice(1);
  assert.deepEqual(languages.map((item) => item.id).sort(), [...CREW_LANGUAGES].sort(), `${locale}: every pack is listed once, by its tag`);
  for (const item of languages) {
    assert.ok(item.name.trim() && item.name !== item.id, `${locale}: ${item.id} renders a name`);
    assert.ok(!item.chip, `${locale}: ${item.id} carries no flag: a language is not a country`);
    if (item.facts) assert.ok(item.facts.length === 1 && item.facts[0].trim() && item.facts[0] !== item.name, `${locale}: ${item.id}'s own name`);
  }
  assert.equal(new Set(languages.map((item) => item.name)).size, languages.length, `${locale}: no two packs share a name`);
  const collator = new Intl.Collator(locale);
  assert.deepEqual(languages.map((item) => item.name), languages.map((item) => item.name).sort(collator.compare), `${locale}: sorted by name`);
}
setLocale('en-US');
assert.deepEqual(['de', 'en-AU', 'ar'].map((id) => crewVoiceItems().find((item) => item.id === id)).map((item) => [item.name, item.facts?.[0] ?? null]),
  [['German', 'Deutsch'], ['English (Australia)', null], ['Arabic', 'العربية']], 'German · Deutsch; English (Australia)');

console.log('settingsControls.selftest: controls references, exhaustive setting icons and the crew voice languages passed');
setLocale(originalLocale);
