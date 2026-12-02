// The component kit's attributes: a host's extra attributes, each value escaped through the one escaper
// (src/htmlEscape.ts). A module of its own, so Node-run generators (tools/gallery-shell.mjs) share it. Copyright © 2026
// Kevin B. Liu.
import { escapeHtml } from '../../htmlEscape.ts';

/** Extra attributes for a host element, escaped; `true` writes a bare attribute, false/null/undefined omit it. */
export type Attrs = Readonly<Record<string, string | number | boolean | null | undefined>>;
export function attrs(extra: Attrs | undefined): string {
  if (!extra) return '';
  let out = '';
  for (const [name, value] of Object.entries(extra)) {
    if (value === false || value === null || value === undefined) continue;
    out += value === true ? ` ${name}` : ` ${name}="${escapeHtml(value)}"`;
  }
  return out;
}
