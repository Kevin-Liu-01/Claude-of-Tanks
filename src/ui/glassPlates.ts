/**
 * glassPlates.ts — the panels drawn over the live scene read as glass (owner 2026-12-08, translucent-plates-283: "for all
 * the ui background stuff like these instead of gray backgrounds, make them like semitransparent in the backround instead
 * of gray. and do it for all applicable ui areas"). Copyright © 2026 Kevin B. Liu.
 *
 * One mechanism: every surface in GLASS_PLATES keeps reading the plate tokens it always read (--hud-plate,
 * --hud-plate-strong, --surface-plate, --plate-fill); this sheet's one scope sets what they are on that surface (the glass
 * plate, tokens.json surface-glass: hud-glass and hud-glass-strong, whose sheet main.ts loads) and draws the glass backdrop
 * (hud-glass-filter: the scene blurred, dimmed to 55 % and its colour lifted) on the box that paints the fill. Kevin chose
 * that alpha from the stills (2026-12-08: "i like variant ... the opacity is appropriate here"). A surface never sets its
 * own background: glassPlates.selftest.mjs fails any census surface whose fill is not a plate token. A surface whose own
 * layer would stay dark under the glass (an edge painted under the fill; a picture's ground) names it in `vars` or `rules`.
 *
 * Where the glass is off, the plates are the opaque ones they were:
 *  - prefers-reduced-transparency: this sheet sets the glass tokens to the plates (.92 / .96, or high contrast's), the
 *    filter to none and the lifted inks back to the plates' own (a browser without the media feature keeps the glass);
 *  - high contrast (data-contrast=high): the scope does not apply, so the high-contrast plates (.96) stand;
 *  - a touch layout: the phone HUD keeps its own thinner plates and their light blur (mobile-hud-274, battleHudLayout.css).
 * The census is what draws over a live WebGL canvas: the battle HUD's plates, the pause menu over the battle, and the Garage
 * panels over the live garage. Full-page surfaces (docs, media library, gallery) have no scene behind them.
 */
import { ensureStyle } from './styleLayers.ts';

export interface GlassPlate {
  /** A stable name (receipts and the census list). */
  readonly id: string;
  /** The stylesheet that styles the surface (the R1 receipt reads its fill there). */
  readonly owner: string;
  /** The surface's element. The plate tokens are set here, so the surface and everything in it read the glass. A selector
   *  opening on an attribute ([data-cot-panels=...]) qualifies body. */
  readonly scope: string;
  /** The box that paints the fill (the element, or its ::after where the fill is a clipped layer): the backdrop is drawn here. */
  readonly paint: string;
  /** What it is, for the census. */
  readonly what: string;
  /** Declarations only this surface needs under the glass: a layer of its own that would stay dark or grey (Kevin
   *  2026-12-08: "fix the dark part of the notification under the scoreboard"). */
  readonly vars?: string;
  /** Fills for parts inside this surface, by selector: a picture's own dark layer (its SVG fill attributes stay, CSS wins
   *  over them under the glass only). */
  readonly rules?: Readonly<Record<string, string>>;
}

/** The census (translucent-plates-283). Each scope's own rules read only plate tokens (glassPlates.selftest.mjs). */
export const GLASS_PLATES: readonly GlassPlate[] = Object.freeze([
  // the battle HUD (mouse layouts)
  { id: 'score', owner: 'src/ui/hud.ts', scope: '.cot-hud .cot-top', paint: '.cot-hud .cot-top',
    what: 'the score plate hung from the top edge (scores, clock, team pips)' },
  { id: 'objective', owner: 'src/ui/battleHudLayout.css', scope: '.cot-hud .cot-mode-status', paint: '.cot-hud .cot-mode-status',
    what: 'the objective tab under the score (the mode, its goal)' },
  { id: 'corner', owner: 'src/ui/battleHudLayout.css', scope: '.cot-hud .cot-net', paint: '.cot-hud .cot-net',
    what: 'the top-right corner plate (readout, settings gear)' },
  { id: 'notices', owner: 'src/ui/battleHudLayout.css', scope: '.cot-battle-notices .cot-c-notice',
    paint: '.cot-battle-notices .cot-c-notice::after',
    what: 'the battle notices: first-use hints (Turbo, air spin...), key hints, condition and event notices',
    // the hint's picture (noticeDiagrams.ts): its ground clear, its key tile the glass, as the HUD's own tiles
    rules: { '.cot-art-ground': 'fill:transparent', '.cot-art-tile': 'fill:var(--hud-glass)' } },
  { id: 'hud-notices', owner: 'src/ui/hud.ts', scope: '.cot-hud :is(.cot-sixth,.cot-alert,.cot-aim-warning)',
    paint: '.cot-hud :is(.cot-sixth,.cot-alert,.cot-aim-warning)::after',
    what: 'the sixth sense, alerts and the gun-limit warning on the HUD hexagon',
    rules: { '.cot-art-ground': 'fill:transparent', '.cot-art-tile': 'fill:var(--hud-glass)' } },
  // the medal toast under the score: its edge is the element's own fill under its plate (::before), so under the glass
  // the edge is the notices' translucent line; the glass is drawn on the element (its own clip-path makes it the
  // backdrop root of its ::before)
  { id: 'medal', owner: 'src/ui/medalToast.ts', scope: '.cot-medal-toast', paint: '.cot-medal-toast',
    what: 'the medal toast under the score (MEDAL EARNED, First Blood...)', vars: '--medal-edge:var(--line-2)' },
  { id: 'medal-signature', owner: 'src/ui/medalToast.ts', scope: '.cot-medal-toast.signature', paint: '.cot-medal-toast.signature',
    what: 'a signature medal\'s toast, its edge the accent', vars: '--medal-edge:color-mix(in srgb,var(--accent-lo) 60%,transparent)' },
  { id: 'kill-card', owner: 'src/ui/hudKillRibbon.ts', scope: '.cot-ribbon', paint: '.cot-ribbon::after',
    what: 'the kill card at the foot of the screen' },
  { id: 'caption', owner: 'src/ui/battleHudLayout.css', scope: '.cot-caption-line', paint: '.cot-caption-line',
    what: 'the crew radio caption line' },
  { id: 'drive', owner: 'src/ui/hud.ts', scope: '.cot-hud .cot-drive', paint: '.cot-hud .cot-drive',
    what: 'the speed dial plate' },
  { id: 'hull', owner: 'src/ui/damagePanelStyle.ts', scope: '.cot-hud .cot-dp', paint: '.cot-hud .cot-dp',
    what: 'the hull card (hit points, modules, crew)' },
  { id: 'minimap', owner: 'src/ui/hud.ts', scope: '.cot-hud .cot-minimap', paint: '.cot-hud .cot-minimap',
    what: 'the minimap\'s frame and title (the map itself is drawn on its canvas)' },
  { id: 'ammo', owner: 'src/ui/hud.ts', scope: '.cot-hud .cot-shell', paint: '.cot-hud .cot-shell',
    what: 'the ammunition tiles' },
  { id: 'consumables', owner: 'src/ui/hud.ts', scope: '.cot-hud .cot-con', paint: '.cot-hud .cot-con',
    what: 'the consumable tiles (repair, medkit, extinguisher)' },
  { id: 'systems', owner: 'src/ui/battleHudLayout.css', scope: '.cot-hud .cot-vehicle-controls>button',
    paint: '.cot-hud .cot-vehicle-controls>button', what: 'the vehicle system tiles (smoke, lights, auto gun, ATGM)' },
  // the controls card above the systems row (WASD move, LMB fire, ...): the battle's first seconds
  { id: 'controls', owner: 'src/ui/settings.ts', scope: '.cot-hints', paint: '.cot-hints',
    what: 'the controls card over the systems row, the battle\'s opening key strip (found by the receipt\'s census check)' },
  // the battle's pause menu
  { id: 'pause', owner: 'src/ui/settings.ts', scope: '.cot-set-panel', paint: '.cot-set-panel',
    what: 'the Settings panel, the battle\'s pause menu (over the battle and the Garage)' },
  // the Garage over its live 3D bay
  { id: 'garage-stations', owner: 'src/ui/showroom.css', scope: '.cot-stations', paint: '.cot-stations',
    what: 'the Garage station tabs (Overview, Firepower, Mobility, Protection, Crew)' },
  { id: 'garage-dossier', owner: 'src/ui/showroom.css', scope: "[data-cot-panels='persistent'] .cot-garage .stats",
    paint: "[data-cot-panels='persistent'] .cot-garage .stats",
    what: 'the Garage readout column under the station tabs' },
]);

/** The one rule: the plate tokens on every census surface, and the backdrop on the box that paints each fill. */
export function glassPlateCss(plates: readonly GlassPlate[] = GLASS_PLATES): string {
  const on = ':root:not([data-contrast=high])>body:not(.cot-touch-layout)';
  // (a selector opening on an attribute qualifies body itself: [data-cot-panels] is body's)
  const at = (selector: string) => (selector.startsWith('[') ? `${on}${selector}` : `${on} ${selector}`);
  const scopes = plates.map((p) => at(p.scope)).join(',');
  const paints = plates.map((p) => at(p.paint)).join(',');
  const own = plates.filter((p) => p.vars).map((p) => `${at(p.scope)}{${p.vars}}`).join('')
    + plates.flatMap((p) => Object.entries(p.rules ?? {}).map(([sel, decls]) => `${at(p.scope)} ${sel}{${decls}}`)).join('');
  // (Kevin 2026-12-08: "brighten the small gray and red labels on glass") the inks the glass dims below 4.5:1 over snow
  // are lifted inside the scope: the greys from the glass sheet, the enemy's and danger's reds from the live colours at
  // :root (a colour-vision preset or a custom team colour lifts the same way; tokens.json hud-glass-text-l)
  return `:root{--hud-glass-enemy:oklch(from var(--team-enemy) var(--hud-glass-text-l) min(c,var(--hud-glass-text-c)) h);`
    + `--hud-glass-danger:oklch(from var(--danger) var(--hud-glass-text-l) min(c,var(--hud-glass-text-c)) h)}`
    + `${scopes}{--hud-plate:var(--hud-glass);--hud-plate-strong:var(--hud-glass-strong);--surface-plate:var(--hud-glass);`
    + `--plate-fill:var(--hud-glass);--ink-2:var(--hud-glass-ink-2);--ink-3:var(--hud-glass-ink-3);`
    + `--text-enemy:var(--hud-glass-enemy);--hud-enemy:var(--hud-glass-enemy);--danger:var(--hud-glass-danger);`
    + `--text-danger:var(--hud-glass-danger)}`
    + `${paints}{-webkit-backdrop-filter:var(--hud-glass-filter);backdrop-filter:var(--hud-glass-filter)}${own}`
    + '@media (prefers-reduced-transparency:reduce){:root{--hud-glass:var(--hud-plate);--hud-glass-strong:var(--hud-plate-strong);'
    + '--hud-glass-filter:none;--hud-glass-ink-2:var(--ink-2);--hud-glass-ink-3:var(--ink-3);--hud-glass-enemy:var(--team-enemy);'
    + '--hud-glass-danger:var(--danger)}}';
}

/** Install the sheet once (main.ts, at boot). */
export function installGlassPlates(doc: Document = document): HTMLStyleElement {
  return ensureStyle('cot-glass-plates', glassPlateCss(), 'surfaces', doc);
}
