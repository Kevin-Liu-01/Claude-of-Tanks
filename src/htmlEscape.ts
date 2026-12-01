/**
 * htmlEscape.ts — the one HTML escaper and its decoder (arch-29, T-ui-1 part b; Kevin B. Liu, NOTICE.md).
 *
 * Every string a template writes into markup that is not markup itself goes through escapeHtml: player names and a room's
 * event fields (a host's browser writes them, src/mp/presentation/hitEventAdoption.ts), catalog text and the values t()
 * fills in (t() never escapes), the docs' copy, a generator's names and links. One escaper for text and for attribute
 * values alike: the five characters that can end a text run or a quoted attribute (`& < > " '`), so a value is safe in
 * a text node and in a single- or double-quoted attribute. Every other character passes through.
 *
 * unescapeHtml reads back what escapeHtml writes (and `&apos;`), in one pass, so `&amp;lt;` reads `&lt;`, never `<`. It
 * is for text taken out of markup (a search index, a page's plain words), never for deciding what is safe.
 *
 * A leaf at the src root that imports nothing (tools/module-boundaries.mjs html-escape-is-a-leaf): the page, the docs,
 * the public shell, the pad, the room services and the Node generators all import it. tools/html-escape-copies.mjs fails
 * on any other encoder or decoder, and on any module that re-exports these.
 */

const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const UNESCAPES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" };

/** A value as text in markup: `& < > " '` become entities, everything else stays; null and undefined read as ''. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ESCAPES[character]!);
}

/** Markup's entities for those five characters read back as the characters (`&apos;` too); every other entity stays. */
export function unescapeHtml(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#39|apos);/g, (_, name: string) => UNESCAPES[name]!);
}
