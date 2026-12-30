/**
 * layoutVars.ts — where the battle layout's variables are written. Copyright © 2026 Kevin B. Liu.
 *
 * A custom property written on the body restyles every element under it that is drawn (1,500 to 1,630 in a battle, 6 to
 * 10 ms a write), and the layout moved a notice, a kill lane or a roster mid-fight that way: a frame lost each time.
 * A variable only a few parts read is written on one rule over those parts instead, so a write restyles them alone.
 * VAR_READERS names them; a variable not named there is written on the body as before (rules elsewhere set it too, derive
 * others from it, or a script reads it off the body). src/ui/layoutVars.selftest.mjs checks the table against every
 * style sheet: each rule that reads a variable is for one of its readers, and nothing else sets it.
 */
import { ensureStyle } from './styleLayers.ts';

const PANELS = '.cot-range-card,.cot-room-chat', LEFT_LANE = '.cot-si-toasthost,.cot-range-card', LANES = '.cot-kill-lane';
const REPORT = '.cot-si-cardhost,.cot-si-log,.cot-si-diag', DETECTION = '.cot-sixth', ALERT = '.cot-alert';
const TOASTS = '.cot-battle-notices', CAPTION = '.cot-caption-line', ROSTERS = '.cot-ear', RIBBON = '.cot-ribbon';

/** The parts that read a layout variable (`--hud-<name>`), as one selector. */
export const VAR_READERS: Readonly<Record<string, string>> = {
  'left-height': PANELS, 'chat-height': PANELS, 'chat-top': PANELS,
  'left-top': LEFT_LANE, 'toast-height': LEFT_LANE,
  'kill-left-top': LANES, 'kill-left-height': LANES, 'kill-left-width': `${LANES},.cot-si-toasthost`,
  'kill-right-top': LANES, 'kill-right-height': LANES, 'kill-right-width': LANES,
  'right-top': REPORT, 'right-height': REPORT, 'report-right': REPORT, 'report-width': REPORT,
  'notice-top': DETECTION, 'center-notice-width': DETECTION, 'alert-top': ALERT, 'alert-width': ALERT,
  'banner-top': '.cot-medal-toasts',
  'battle-notices-left': TOASTS, 'battle-notices-top': TOASTS, 'battle-notices-width': TOASTS,
  'caption-left': CAPTION, 'caption-top': CAPTION, 'caption-width': CAPTION,
  'countdown-top': '.cot-prebattle', 'countdown-scale': '.cot-prebattle',
  'countdown-rules-top': '.cot-prebattle-rules', 'countdown-rules-scale': '.cot-prebattle-rules',
  'roster-left-height': ROSTERS, 'roster-right-height': ROSTERS, 'roster-top-right': ROSTERS,
  'ribbon-top': RIBBON, 'ribbon-x': RIBBON, 'ribbon-w': RIBBON,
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
