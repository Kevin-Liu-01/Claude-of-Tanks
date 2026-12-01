// A module's code, path-blind (T-graph-3, arch-18): what a changed-only key holds for a file reached only through import
// statements, so a move or a rename re-keys nothing and an edit to what the code computes re-keys what loads it.
// First-party tooling: Kevin B. Liu.
//
// codeTokens(text, filename) -> { l1, specs } | null
//   l1    = sha256 of the module's token stream, as the TypeScript parser reads it, with
//           - whitespace and comments dropped, except a bundler annotation (`@__PURE__`, `#__PURE__`, `#__NO_SIDE_EFFECTS__`,
//             any `@__X__`/`#__X__`, `@vite-ignore`), which changes what esbuild and Vite shake or resolve: kept as a token;
//           - a run of line breaks kept as one marker (automatic semicolon insertion reads them: `return\nx`);
//           - each import specifier (`import … from 'x'`, `export … from 'x'`, `import('x')`, `require('x')`,
//             `import x = require('x')`, `new URL('x', import.meta.url)`) replaced by a slot.
//   specs = the specifiers in slot order. The graph fills each slot with its target's identity (graph.mjs rowsOf).
//   null  = not a module this reads (JSON, a parse error): the file keeps its path-and-bytes row.
//   A page (.html) is its markup byte for byte with each inline <script> read as a module in its place (a step's page
//   imports the fleet through them: tools/icons-page.html); `src`/`href` attributes stay markup, so what they name keeps
//   its path.
// selfLocated(text): the module reads its own location (`import.meta.url` outside a Worker/asset `new URL('…',
//   import.meta.url)`, `import.meta.dirname`/`filename`, `__dirname`, `__filename`, `process.cwd()`), so moving it can change
//   what it does: it keeps its path-and-bytes row.
import { createHash } from 'node:crypto';
import ts from 'typescript-compiler-api';

const LINE = /[\n\r\u2028\u2029]/;
const ANNOTATION = /[@#]__[A-Z][A-Z_]*__|@vite-ignore/g;
const SLOT = '\u0001';
const BREAK = '\n';
const SCRIPT_KIND = { '.ts': ts.ScriptKind.TS, '.mts': ts.ScriptKind.TS, '.cts': ts.ScriptKind.TS, '.tsx': ts.ScriptKind.TSX,
  '.mjs': ts.ScriptKind.JS, '.js': ts.ScriptKind.JS, '.cjs': ts.ScriptKind.JS, '.jsx': ts.ScriptKind.JSX };
const TRIVIA = new Set([ts.SyntaxKind.WhitespaceTrivia, ts.SyntaxKind.NewLineTrivia, ts.SyntaxKind.SingleLineCommentTrivia,
  ts.SyntaxKind.MultiLineCommentTrivia, ts.SyntaxKind.ShebangTrivia, ts.SyntaxKind.ConflictMarkerTrivia]);

const extensionOf = (filename) => filename.slice(filename.lastIndexOf('.'));
const isLiteralSpecifier = (node) => node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node));
const isImportMetaUrl = (node) => node && ts.isPropertyAccessExpression(node) && node.name.text === 'url'
  && ts.isMetaProperty(node.expression) && node.expression.keywordToken === ts.SyntaxKind.ImportKeyword;

/** The literal nodes that name a module the file loads, as the graph's import edges read them. */
function specifierNode(node) {
  if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && isLiteralSpecifier(node.moduleSpecifier)) return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node) && isLiteralSpecifier(node.expression)) return node.expression;
  if (ts.isCallExpression(node) && node.arguments.length >= 1 && isLiteralSpecifier(node.arguments[0])
    && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
    return node.arguments[0];
  }
  if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'URL' && node.arguments?.length === 2
    && isLiteralSpecifier(node.arguments[0]) && isImportMetaUrl(node.arguments[1])) return node.arguments[0];
  return null;
}

/** The token stream described above, as strings (a slot for each specifier), or null. Exported for the receipt. */
export function codeTokenStream(text, filename) {
  const kind = SCRIPT_KIND[extensionOf(filename)];
  if (kind === undefined) return null;
  const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, false, kind);
  if (source.parseDiagnostics?.length) return null;
  const parts = [], specs = [];
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard);
  const trivia = (slice) => {
    if (!slice) return;
    if (LINE.test(slice) && parts.at(-1) !== BREAK && parts.length) parts.push(BREAK);
    if (slice.includes('__') || slice.includes('@vite-ignore')) for (const match of slice.matchAll(ANNOTATION)) parts.push(`/*${match[0]}*/`);
  };
  // Text between leaves holds only punctuation and keywords the parser does not keep as nodes, and trivia: a regular
  // expression, a template part and every operator are leaves, so the scanner never has to guess a slash or a brace here.
  let cursor = 0, ordered = true;
  const gap = (end) => {
    if (end <= cursor) return;
    scanner.setText(text, cursor, end - cursor);
    let pending = '';
    for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
      if (TRIVIA.has(token)) { pending += scanner.getTokenText(); continue; }
      trivia(pending); pending = '';
      parts.push(scanner.getTokenText());
    }
    trivia(pending);
    cursor = end;
  };
  const slots = new Set();
  const visit = (node) => {
    if (!ordered) return;
    if (node.kind <= ts.SyntaxKind.LastToken) {
      if (node.pos < cursor) { ordered = false; return; }
      gap(node.pos);
      const start = ts.skipTrivia(text, node.pos);
      trivia(text.slice(node.pos, start));
      if (slots.has(node)) { parts.push(SLOT); specs.push(node.text); }
      else if (node.kind !== ts.SyntaxKind.EndOfFileToken) parts.push(text.slice(start, node.end));
      cursor = node.end;
      return;
    }
    const specifier = specifierNode(node);
    if (specifier) slots.add(specifier);
    ts.forEachChild(node, visit, (nodes) => { for (const child of nodes) visit(child); });
    if (ordered) gap(node.end);
  };
  visit(source);
  if (!ordered) return null;
  gap(text.length);
  return { parts, specs };
}

const INLINE_SCRIPT = /(<script\b[^>]*>)([\s\S]*?)(<\/script>)/gi;
/** A page: its markup kept whole, each inline script's token stream in its place. */
function pageTokenStream(text, filename) {
  const parts = [], specs = [];
  let at = 0;
  for (const match of text.matchAll(INLINE_SCRIPT)) {
    const [, open, body] = match;
    const inner = match.index + open.length;
    parts.push(`markup:${text.slice(at, inner)}`);
    const script = codeTokenStream(body, `${filename}.mjs`);
    if (!script) return null;
    parts.push(SLOT.repeat(2), ...script.parts, SLOT.repeat(3));
    specs.push(...script.specs);
    at = inner + body.length;
  }
  parts.push(`markup:${text.slice(at)}`);
  return { parts, specs };
}

export function codeTokens(text, filename) {
  const stream = filename.endsWith('.html') ? pageTokenStream(text, filename) : codeTokenStream(text, filename);
  if (!stream) return null;
  return { l1: createHash('sha256').update(stream.parts.join('\0')).digest('hex'), specs: stream.specs };
}

const WORKER_URL = /new\s+URL\(\s*(['"`])[^'"`\n]*\1\s*,\s*import\.meta\.url\s*\)/g;
const OWN_LOCATION = /\bimport\.meta\.(?:url|dirname|filename)\b|\b__dirname\b|\b__filename\b|\bprocess\.cwd\s*\(/;
export function selfLocated(text) {
  return OWN_LOCATION.test(text.replace(WORKER_URL, ''));
}
