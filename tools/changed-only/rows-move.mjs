// rows-move.mjs — move a table's rows on disk, where every reader reads them (arch-30 follow-up, for rows-trace.mjs --rows).
// A Node load hook (rows-perturb.mjs, retired) moved the rows only inside the tool's own process: a GPU step's page, served
// by Vite from the files, never saw the move, so the trace read "does not follow" for centering and icons whatever the
// table. Here the table's file itself is rewritten for the moved run and put back after it, so a Node tool, its children and
// a browser page read the same moved rows. Every non-integer number +0.01 (a seat 1 cm), or only under the named fields of
// each row; integers (counts, indices) stay. First-party tooling: Kevin B. Liu.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The rows moved: self-contained (its source is written into a moved module table, which a browser page evaluates). */
export function shiftRows(rows, fields) {
  const shift = (value) => {
    if (typeof value === 'number') return Number.isFinite(value) && !Number.isInteger(value) ? value + 0.01 : value;
    if (Array.isArray(value)) return value.map(shift);
    if (ArrayBuffer.isView(value)) return value.map((item) => (Number.isInteger(item) ? item : item + 0.01));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shift(item)]));
    return value;
  };
  return Object.fromEntries(Object.entries(rows).map(([id, row]) => [id, fields && row && typeof row === 'object' && !Array.isArray(row)
    ? Object.fromEntries(Object.entries(row).map(([field, item]) => [field, fields.includes(field) ? shift(item) : item]))
    : shift(row)]));
}

/** How many numbers shiftRows moves in `rows`. */
export function movedNumbers(rows, fields) {
  let count = 0;
  const walk = (value) => {
    if (typeof value === 'number') { if (Number.isFinite(value) && !Number.isInteger(value)) count++; return; }
    if (ArrayBuffer.isView(value)) { for (const item of value) if (!Number.isInteger(item)) count++; return; }
    if (Array.isArray(value)) { value.forEach(walk); return; }
    if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  for (const row of Object.values(rows ?? {})) {
    if (fields && row && typeof row === 'object' && !Array.isArray(row)) { for (const field of fields) if (Object.hasOwn(row, field)) walk(row[field]); }
    else walk(row);
  }
  return count;
}

/**
 * A written file's digest for comparing runs (arch-30b follow-up): a JSON file with every `generatedAt` field masked, at
 * any depth (a run's own clock: docs/geometry-gate/ledger.json stamps one each run, so two plain runs read different and
 * the move was never judged), any other file, or JSON that does not parse, its bytes. Putting a file back compares raw
 * bytes, never this.
 */
export function writtenDigest(path, bytes) {
  const sha = (data) => createHash('sha256').update(data).digest('hex').slice(0, 16);
  if (!path.endsWith('.json')) return sha(bytes);
  let parsed;
  try { parsed = JSON.parse(bytes.toString('utf8')); } catch { return sha(bytes); }
  const mask = (value) => (Array.isArray(value) ? value.map(mask) : value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === 'generatedAt' ? 'masked' : mask(item)])) : value);
  return sha(JSON.stringify(mask(parsed)));
}

/**
 * Move `declaration`'s rows (steps.mjs TABLES: a module or json table) in its files under `root`. Returns
 * { restore, numbers }: restore() writes every file back byte for byte; numbers is how many the move shifted.
 */
export async function moveTableOnDisk(root, declaration, files, fields = null) {
  const saved = files.map((file) => [file, readFileSync(join(root, file))]);
  let numbers = 0;
  try {
    for (const [file, bytes] of saved) {
      const text = bytes.toString('utf8');
      if (declaration.kind === 'module') {
        const exported = new RegExp(`export\\s+const\\s+${declaration.exportName}\\b`);
        if (!exported.test(text)) throw new Error(`rows-move: ${file} has no export const ${declaration.exportName}`);
        const rows = (await import(`${pathToFileURL(join(root, file)).href}?rows-move=${Date.now()}`))[declaration.exportName];
        numbers += movedNumbers(rows, fields);
        const local = `__cotRowsUnmoved_${declaration.exportName}`;
        writeFileSync(join(root, file), `${text.replace(exported, `const ${local}`)}\n;export const ${declaration.exportName} = (${shiftRows.toString()})(${local}, ${JSON.stringify(fields)});\n`);
      } else if (declaration.kind === 'json') {
        const whole = JSON.parse(text);
        const holder = declaration.path.slice(0, -1).reduce((value, key) => value?.[key], whole);
        const last = declaration.path.at(-1);
        numbers += movedNumbers(holder[last], fields);
        holder[last] = shiftRows(holder[last], fields);
        writeFileSync(join(root, file), `${JSON.stringify(whole, null, 1)}\n`);
      } else {
        throw new Error(`rows-move: a ${declaration.kind} table cannot be moved`);
      }
    }
  } catch (error) {
    for (const [file, bytes] of saved) writeFileSync(join(root, file), bytes);
    throw error;
  }
  return { numbers, restore: () => { for (const [file, bytes] of saved) writeFileSync(join(root, file), bytes); } };
}
