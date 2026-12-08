import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_BINDINGS } from './input.ts';
import { createBus } from './stateCore.ts';
import { createMobileAutoAimRuntime } from './mobileAutoAimRuntime.ts';
import { PerspectiveCamera, Vector3 } from 'three';
import ts from 'typescript';

// Round 30 (owner 2026-09-20): "make auto aim a keybind in desktop mode and keybind turning on hitboxes too";
// "the gravity jump should have a little rocket icon and be a lot more powerful, and work even when you're not
// on ground. and make it easier to press in mobile."
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

// --- bindings: T locks the sight, H flips the armour overlay; neither collides with an existing default
assert.equal(DEFAULT_BINDINGS.autoAim, 'KeyT');
assert.equal(DEFAULT_BINDINGS.hitboxOverlay, 'KeyH');
const codes = Object.values(DEFAULT_BINDINGS);
assert.equal(new Set(codes).size, codes.length, 'every default binding is unique');
const input = read('./input.ts');
assert.match(input, /\{ id: 'autoAim', label: 'action.autoAim', group: 'settings.group.combat' \}/, 'auto-aim is a rebindable combat action');
assert.match(input, /\{ id: 'hitboxOverlay', label: 'action.hitboxOverlay', group: 'settings.group.combat' \}/, 'the armour overlay is a rebindable combat action');
for (const catalog of ['../ui/i18nCatalog.en-US.json', '../ui/i18nCatalog.zh-CN.json']) {
  const text = JSON.parse(read(catalog));
  for (const key of ['action.autoAim', 'action.hitboxOverlay', 'hud.alert.armorOverlayOn', 'hud.alert.armorOverlayOff', 'touch.jump', 'touch.jumpAria']) {
    assert.ok(typeof text[key] === 'string' && text[key].length > 0, `${catalog}: ${key}`);
  }
}
const icons = read('../ui/settingsIcons.ts');
assert.match(icons, /autoAim: \{ id: 'autoAim'/, 'the settings panel has an icon for the auto-aim action');
assert.match(icons, /hitboxOverlay: \{ id: 'armorFlashlight' \}/, 'the overlay action reuses the armour flashlight icon');

// --- the key presses reach the battle: the auto-aim toggle and the overlay setting flip
const actions = read('./playerBattleActions.ts');
assert.match(actions, /onAction\('autoAim', \(\) => \{\n\s*if \(!battleInputAllowed\(\)\) return;\n\s*bus\.emit\('ui:autoAimToggle', \{\}\);/, 'T emits the same toggle the touch button does');
assert.match(actions, /onAction\('hitboxOverlay', \(\) => \{[\s\S]*?const on = !input\.getSettings\(\)\.armorAimOverlay;\n\s*input\.setSetting\('armorAimOverlay', on\);\n\s*bus\.emit\('ui:armorOverlayState', \{ on \}\);/, 'H flips the live armour overlay setting and announces it');
const hud = read('../ui/hud.ts');
// (notices-audit-275) the confirmation is the battle notices' event lane's, its key line the overlay's own key. (replay-hold-276)
// Read by its call's shape, not its fields' order (notices-276b put `kind` first and the regex lost it): the HUD's
// on('ui:armorOverlayState', handler) raises on its event lane an object whose kind is 'armorOverlay' and whose text is
// the overlay's on or off line, whatever else it carries and in whatever order.
{
  const file = ts.createSourceFile('hud.ts', hud, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const handlers = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'on'
      && ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text === 'ui:armorOverlayState') handlers.push(node.arguments[1]);
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.equal(handlers.length, 1, 'the HUD listens for the overlay state once');
  const raises = [];
  const inHandler = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.getText(file) === 'events.raise'
      && ts.isObjectLiteralExpression(node.arguments[0])) raises.push(node.arguments[0]);
    ts.forEachChild(node, inHandler);
  };
  inHandler(handlers[0]);
  const fields = (literal) => Object.fromEntries(literal.properties.filter(ts.isPropertyAssignment)
    .map((property) => [property.name.getText(file), property.initializer.getText(file).replace(/\s+/g, ' ')]));
  const confirms = raises.map(fields).filter((raised) => raised.kind === "'armorOverlay'"
    && raised.text === "t(on ? 'hud.alert.armorOverlayOn' : 'hud.alert.armorOverlayOff')");
  assert.equal(confirms.length, 1, `the HUD confirms the overlay state (its event lane raises the armorOverlay kind with the on or off line; raised: ${JSON.stringify(raises.map(fields))})`);
}

// --- the auto-aim runtime no longer needs a touch layout (the runtime receipt covers acquisition)
const runtimeSource = read('./mobileAutoAimRuntime.ts');
assert.doesNotMatch(runtimeSource, /!input\.isTouchLayout\(\)/, 'the layout no longer gates the lock');
const access = read('./mobileBattleInputAccess.ts');
assert.match(access, /if \(!input\.isTouchLayout\(\)\) return autoAim \? Promise\.resolve\(null\) : ensureAutoAim\(\)\.then\(\(\) => null\);/,
  'a desktop layout loads the auto-aim runtime and no touch controls');
{
  const bus = createBus(); const enemy = { id: 'e', team: 'b', state: { pos: new Vector3(0, 0, 10) }, spec: { name: 'E', dims: { heightM: 2 } }, combat: { destroyed: false } };
  const player = { id: 'p', team: 'a', state: { pos: new Vector3() }, spec: { name: 'P', dims: { heightM: 2 } }, combat: { destroyed: false } };
  const runtime = createMobileAutoAimRuntime({ bus, input: { isTouchLayout: () => false }, camera: new PerspectiveCamera(), getPhase: () => 'battle', getTanks: () => [player, enemy], getPlayer: () => player, getTankById: (id) => (id === 'e' ? enemy : player), isVisible: () => true, pickTarget: () => enemy, targetCenter: (tank, out) => out.copy(tank.state.pos) });
  bus.emit('ui:autoAimToggle', {});
  assert.equal(runtime.targetId, 'e', 'a fine-pointer layout acquires the lock');
  runtime.dispose();
}

// The equal-size controls row owns the desktop and touch jump action.
assert.match(hud, /jumpHint.innerHTML = `[^`]*uiIconSVG\('rocket', 18\)[^`]*system-status/, 'jump has its rocket, keycap and status');
assert.match(hud, /setControlsJumpMode\(isJumpMode\(ruleset\),\{turbo:!!ruleset\?\.turbo,airSpin:!!ruleset\?\.airSpin,charges:ruleset\?\.airSpin\?\.charges\?\?0\}\)/, 'only jump rulesets expose the control (turbo-spin-275: and their Turbo and boost; thrust-boosts-279: and its charges)');
assert.match(hud, /function setControlsJumpMode\(on:boolean,moves:[^)]*\):void\{\n\s*jumpHint\.classList\.toggle\('on',on\);/, 'the jump flag shows the control');
// the shared control fires the real jump edge through the HUD's one binder (bindControl: a mouse press acts on its
// pointerdown, a touch tap on its release inside the slop; raw hold handlers trip the a11y census)
assert.match(hud, /bindControl\(jumpHint, \(\) => bus\.emit\('ui:selfRight', \{\}\)\)/, 'the shared control fires the real jump edge');
assert.match(hud, /const bindControl = \(button: HTMLButtonElement, act: \(\) => void\): void => \{[\s\S]*?button\.addEventListener\('pointerdown', \(event\) => \{[\s\S]*?if \(event\.pointerType === 'mouse'\) \{ act\(\); return; \}/,
  'a mouse press on the control acts on its pointerdown, the same edge as the F key');
// (phone-jump-274) one of each: a phone's row stands its jump tile down for the touch kit's round button (mobile-hud-274),
// which the HUD kept hidden in every ruleset, so a phone had no jump; the round button now shows in jump rulesets and stands
// down wherever the row shows its tile. turbo-spin-275: Turbo and the air spin's round buttons follow the same rule
assert.match(hud, /bus\.emit\('ui:jumpAvailable', \{ on: isJumpMode\(ruleset\), turbo: !!ruleset\?\.turbo, airSpin: !!ruleset\?\.airSpin \}\)/, 'the touch kit\'s jump shows in jump rulesets');
assert.doesNotMatch(hud, /bus\.emit\('ui:jumpAvailable', \{ on: false \}\)/, 'never hidden in every ruleset (a phone had no jump)');
const layoutCss = read('../ui/battleHudLayout.css');
assert.match(layoutCss, /\.cot-touch-layout:is\(\[data-cot-width='phone'\],\[data-cot-height='short'\]\) \.cot-vehicle-controls>\.cot-jump\{display:none\}/, 'a phone\'s row stands its jump tiles down');
assert.match(layoutCss, /\.cot-touch-layout:is\(\[data-cot-width='phone'\],\[data-cot-height='short'\]\) \.cot-touch \.round\.jump\{left:calc\(var\(--hud-jump-x\)/, 'and seats the round jump in the right thumb\'s arc (mobile-controls-283)');
assert.match(layoutCss, /\.cot-touch-layout:not\(\[data-cot-width='phone'\]\):not\(\[data-cot-height='short'\]\) \.cot-touch \.round:is\(\.jump,\.turbo,\.air-spin\)\{display:none\}/, 'elsewhere the round buttons stand down for the row\'s tiles: one of each');
const touch = read('../ui/touchControls.ts');
assert.match(touch, /<button class="round jump" type="button" aria-label="\$\{t\('touch\.jumpAria'\)\}" hidden>\$\{ROCKET\}/, 'a hidden rocket button waits in the touch layer');
assert.match(touch, /bus\.on\('ui:jumpAvailable', \(payload\) => \{\n\s*const \{ on, turbo, airSpin \} = payload as \{ on\?: boolean; turbo\?: boolean; airSpin\?: boolean \};\n\s*jumpButton\.hidden = !on;/, 'it appears in rulesets with a jump');
assert.match(touch, /const selfRight = \(\): void => \{ bus\.emit\('ui:selfRight', \{\}\);/, 'the jump is the F key\'s edge: jump upright, flip when overturned');
assert.match(touch, /jumpButton\.addEventListener\('pointerdown', \(e\) => \{\n\s*e\.preventDefault\(\); e\.stopPropagation\(\);\n\s*selfRight\(\);/, 'a press is the same edge as the F key: jump upright, flip when overturned');
assert.match(touch, /\.cot-touch \.jump\{right:134px;bottom:124px;width:84px;height:84px;/, 'the rocket button is as big as the fire button family, above the scope');
const sprite = read('../ui/icons/sprite.svg');
assert.match(sprite, /<symbol id="i-rocket"><path d="M12 2\.5/, 'the shared icon set has a rocket glyph');
// The vehicle-action table (owner 2026-10-25, src/game/vehicleActions.ts; its own receipt proves the table): each row
// tile's keycap is its own binding's, never a shell digit or the old shared E.
assert.equal(DEFAULT_BINDINGS.atgm, 'KeyQ', 'Q is the ATGM on every launcher');
assert.match(input, /\{ id: 'atgm', label: 'systems\.atgm', group: 'settings\.group\.vehicle' \}/, 'the ATGM is a rebindable vehicle action');
for (const [tile, action, fallback] of [['missileKey', 'atgm', 'Q'], ['reloadKey', 'reloadMagazine', 'C'], ['specialKey', 'specialAction', 'E']]) {
  // (?? keeps an empty pad cap empty: || set the keyboard's key over it, tools/battle-key-caps.browser.mjs)
  assert.match(hud, new RegExp(`setText\\(${tile},frame\\.auxiliaryKeyLabels\\.${action} \\?\\? '${fallback}'\\);`), `${tile} names the ${action} binding`);
}
assert.doesNotMatch(read('./battleHudFrameRuntime.ts'), /keys\.missile =/, 'the ATGM no longer takes its shell slot\'s digit');
// (273) H pressed twice in a moment: the newer state replaces the older alert in place, one slot for the setting, no
// "×2" (the chapter walk's ARMOR OVERLAY OFF outlived the ON pressed a moment after it)
{
  const { NoticeQueue } = await import('../ui/components/notice.ts');
  const shown = [];
  const queue = new NoticeQueue(1, () => 0, { show: (t) => shown.push(t), hide() {}, update() {} });
  const off = queue.push('alert-armorOverlay', { text: 'ARMOR OVERLAY OFF', severity: 'info', dedupeKey: 'info|ARMOR OVERLAY OFF' });
  const on = queue.push('alert-armorOverlay', { text: 'ARMOR OVERLAY ON', severity: 'success', dedupeKey: 'success|ARMOR OVERLAY ON' });
  assert.equal(on, off, 'one alert for the setting');
  assert.equal(on.options.text, 'ARMOR OVERLAY ON', 'showing the newer state');
  assert.equal(on.count, 1, 'not counted as a repeat');
  // (notices-audit-275: the event lane keeps one event per slot, battleNoticeEvents.selftest)
  assert.match(read('../ui/hud.ts'), /icon: 'armorFlashlight', slot: 'armorOverlay',/, 'the HUD raises the overlay alert in its slot');
}
console.log('battleKeyActions.selftest: T auto-aim and H armour overlay bindings, desktop auto-aim runtime, rocket jump keycap and touch button, and the row tiles\' table keys (Q ATGM, C reload, E suspension)');
