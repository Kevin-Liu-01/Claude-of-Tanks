/**
 * layoutVars.ts — where the battle layout's variables are written. Copyright © 2026 Kevin B. Liu.
 *
 * A custom property written on the body restyles every element under it that is drawn (1,500 to 1,630 in a battle, 6 to
 * 10 ms a write), and the layout moved a notice, a kill lane or a roster mid-fight that way: a frame lost each time.
 * Every variable of the layout is written on one rule over the parts that read it instead, so a write restyles them alone:
 * a battle's first pass wrote thirty of them between its measurements, each read after a write a restyle of the whole
 * HUD, 55 to 63 ms in one frame. VAR_READERS names the parts. src/ui/layoutVars.selftest.mjs checks the table against
 * every style sheet and the layout's own writes: each variable the layout writes is in it, each rule that reads one is
 * for one of its readers, and nothing nearer a reader sets it.
 */
import { ensureStyle } from './styleLayers.ts';

const PANELS = '.cot-range-card,.cot-room-chat', LEFT_LANE = '.cot-si-toasthost,.cot-range-card', LANES = '.cot-kill-lane';
const REPORT = '.cot-si-cardhost,.cot-si-log,.cot-si-diag', DETECTION = '.cot-sixth', ALERT = '.cot-alert';
const TOASTS = '.cot-battle-notices', CAPTION = '.cot-caption-line', ROSTERS = '.cot-ear', RIBBON = '.cot-ribbon';
const LANES_AND_TOASTS = `${LANES},.cot-si-toasthost`, COUNTDOWN = '.cot-prebattle', RULES = '.cot-prebattle-rules';
const SYSTEMS = '.cot-vehicle-controls', MAP = '.cot-minimap', OBJECTIVE = '.cot-mode-status', PIPS = '.cot-pips';
const RACK = '.cot-strike-rack', BINOCULARS = '.cot-binoculars', CALL_INS = `${RACK},${BINOCULARS}`;
const HINTS = '.cot-hints', AMMO = '.cot-shells', ROUND = '.round', NETWORK = '.cot-mp-status', CARD = '.cot-tut-card';
const VISION = '.cot-scope-vision';
const ROW = `${SYSTEMS},.cot-strike-dock,${CALL_INS}`;

/** The parts that read a layout variable (`--hud-<name>`), as one selector. */
export const VAR_READERS: Readonly<Record<string, string>> = {
  'left-height': PANELS, 'chat-height': PANELS, 'chat-top': PANELS,
  'left-top': LEFT_LANE, 'toast-height': LEFT_LANE, 'feed-width': '.cot-si-toasthost',
  'kill-left-top': LANES, 'kill-left-height': LANES, 'kill-left-width': LANES_AND_TOASTS, 'left-inset': LANES_AND_TOASTS,
  'kill-right-top': LANES, 'kill-right-height': LANES, 'kill-right-width': LANES, 'right-inset': LANES,
  'right-top': REPORT, 'right-height': REPORT, 'report-right': REPORT, 'report-width': REPORT,
  'notice-top': DETECTION, 'center-notice-width': DETECTION,
  'alert-top': ALERT, 'alert-width': ALERT, 'touch-alert-w': ALERT,
  'banner-top': '.cot-medal-toasts', 'notices-bottom': BINOCULARS,
  'battle-notices-left': TOASTS, 'battle-notices-top': TOASTS, 'battle-notices-width': TOASTS,
  'caption-left': CAPTION, 'caption-top': CAPTION, 'caption-width': CAPTION,
  'guidance-card-left': CARD, 'guidance-card-top': CARD, 'guidance-card-width': CARD, 'guidance-card-max-h': CARD,
  'countdown-top': COUNTDOWN, 'countdown-scale': COUNTDOWN, 'touch-countdown-top': COUNTDOWN, 'touch-countdown-scale': COUNTDOWN,
  'countdown-rules-top': RULES, 'countdown-rules-scale': RULES, 'touch-rules-top': RULES, 'touch-rules-scale': RULES,
  'sight-shift': `.cot-aim-warning,${RULES}`,
  'roster-left-height': ROSTERS, 'roster-right-height': ROSTERS, 'roster-top-right': ROSTERS,
  'roster-wide-left': ROSTERS, 'roster-wide-right': ROSTERS, 'ears-top': `${ROSTERS},.cot-couch-seat-tag`,
  'ribbon-top': RIBBON, 'ribbon-x': RIBBON, 'ribbon-w': RIBBON,
  'objective-top': OBJECTIVE, 'objective-left': OBJECTIVE, 'objective-width': OBJECTIVE,
  'objective-bottom': `${NETWORK},.cot-net,.mobile-chrome,${MAP},.cot-medal-toasts,.cot-watch-rail,${AMMO}`,
  'pips-top': PIPS, 'pips-left': PIPS, 'pips-shift': PIPS,
  'map-max': MAP, 'map-lift': MAP, 'score-left': MAP,
  'systems-top': `${RIBBON},${HINTS},${ROW}`, 'systems-left': ROW, 'systems-width': `${SYSTEMS},.cot-strike-dock`,
  'systems-rows': SYSTEMS, 'systems-per-row': SYSTEMS, 'systems-beside-dy': SYSTEMS,
  'tray-shift': AMMO, 'tray-x': CALL_INS, 'hints-x': `${HINTS},${CALL_INS}`, 'hints-width': `${HINTS},${CALL_INS}`, 'hints-bottom': HINTS,
  'strike-rack-room': RACK, 'strike-rack-rows': BINOCULARS, 'strike-rack-x': RACK, 'strike-rack-y': RACK,
  'strike-readout-x': BINOCULARS, 'strike-readout-y': BINOCULARS, 'strike-call-x': BINOCULARS, 'strike-call-y': BINOCULARS,
  'ammo-x': AMMO, 'ammo-y': AMMO, 'smoke-x': SYSTEMS, 'smoke-y': SYSTEMS, 'fold-x': '.quick', 'fold-y': '.quick',
  'autoaim-x': ROUND, 'autoaim-y': ROUND, 'scope-x': ROUND, 'scope-y': ROUND, 'freelook-x': ROUND, 'freelook-y': ROUND,
  'jump-x': ROUND, 'jump-y': ROUND, 'turbo-x': ROUND, 'turbo-y': ROUND, 'spin-x': ROUND, 'spin-y': ROUND,
  'joy-mid': '.flight-climb', 'flight-right-clearance': '.cot-flight-hud', 'status-lift': '.cot-vehicle-status',
  'network-left': `${NETWORK},.cot-net`, 'network-top': NETWORK, 'network-corner-right': NETWORK, 'fps-top': '.cot-net',
  'mouse-rack-x': CALL_INS, 'mouse-rack-w': CALL_INS, 'mouse-rack-top': CALL_INS, 'mouse-rack-slot': RACK, 'mouse-rack-gap': RACK,
  'event-line-w': ALERT, 'spec-max': '.cot-spec', 'spec-x': '.cot-spec', 'vision-shift': VISION, 'vision-rise': VISION, 'watch-top': '.cot-watch', 'watch-x': '.cot-watch', 'watch-max': '.cot-watch',
};
const STYLE_ID = 'cot-hud-layout-vars';
const SCOPES = [...new Set(Object.values(VAR_READERS))];
const CSS = SCOPES.map((selector) => `${selector}{}`).join('');
const SCOPE_OF = new Map(Object.entries(VAR_READERS).map(([name, selector]) => [`--hud-${name}`, SCOPES.indexOf(selector)]));

/** The declaration `property` (`--hud-<name>`) is written in and read back from: its readers' rule, or the body's own
 *  style (also where the document has no style sheets, the Node receipts' stand-ins). `doc` is the document of the HUD
 *  that is laid out: a split-screen pane's own, never the page's by default. */
export function layoutVarStyle(property: string, doc: Document): CSSStyleDeclaration {
  const scope = SCOPE_OF.get(property);
  if (scope === undefined || typeof doc.getElementById !== 'function' || !doc.head) return doc.body.style;
  const sheet = ensureStyle(STYLE_ID, CSS, 'surfaces', doc).sheet;
  const layer = sheet?.cssRules[sheet.cssRules.length - 1] as CSSLayerBlockRule | undefined;
  return (layer?.cssRules?.[scope] as CSSStyleRule | undefined)?.style ?? doc.body.style;
}
