/**
 * hudQuery.ts — the battle HUD's queries: the document's, less the screens that hold no HUD part (local-fps-266). Any code
 * that looks for a HUD part again and again in battle asks through here (waste-292): the pointers' no-cover list, the
 * guidance's classes and the first-use hints' combat check still searched the whole document, 2 to 11 ms a search with the
 * Garage hidden under the battle.
 * Copyright © 2026 Kevin B. Liu.
 */
/** (local-fps-266) The screens the layout's queries never look into. In battle the Garage, the icon sprite and the play
 *  screen held 10,221 of the document's 12,028 elements and every one of a pass's ~30 queries walked them (2.9 ms a query
 *  against 0.14 ms under the HUD root; a pass took 20-25 ms, 21 passes in a 25 s drive). None holds a HUD part; the parts
 *  outside the root (.cot-hints, .cot-medal-toasts, the network strip) are body children of their own. */
const HUD_QUERY_SKIPS = '.cot-garage,#cot-icon-sprite,.cot-play';
/** A document stand-in without its body's children (the receipts') is queried whole. */
function hudHosts(doc: Document): HTMLCollection | null {
  return doc.body?.children ?? null;
}
/** hudQueryAll(selector) less the HUD_QUERY_SKIPS screens, in document order: each body child that is not
 *  one of them, then its matches (Element.querySelectorAll matches against the whole document, so a combinator still
 *  reads the ancestors above it). */
export function hudQueryAll<E extends Element = Element>(selector: string, doc: Document = document): E[] {
  const hosts = hudHosts(doc);
  if (!hosts) return Array.from(doc.querySelectorAll<E>(selector));
  const out: E[] = [];
  for (let i = 0; i < hosts.length; i++) {
    const host = hosts[i];
    if (host.matches(HUD_QUERY_SKIPS)) continue;
    if (host.matches(selector)) out.push(host as unknown as E);
    const found = host.querySelectorAll<E>(selector);
    for (let k = 0; k < found.length; k++) out.push(found[k]);
  }
  return out;
}
/** hudQuery(selector) less the HUD_QUERY_SKIPS screens: the first match in document order. */
export function hudQuery<E extends Element = Element>(selector: string, doc: Document = document): E | null {
  const hosts = hudHosts(doc);
  if (!hosts) return doc.querySelector<E>(selector);
  for (let i = 0; i < hosts.length; i++) {
    const host = hosts[i];
    if (host.matches(HUD_QUERY_SKIPS)) continue;
    if (host.matches(selector)) return host as unknown as E;
    const found = host.querySelector<E>(selector);
    if (found) return found;
  }
  return null;
}
