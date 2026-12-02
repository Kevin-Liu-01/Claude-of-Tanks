// Preload for the rows proof (tools/changed-only/rows-trace.mjs --rows): `node --import <this file>` (or NODE_OPTIONS, which
// child processes inherit) with COT_ROWS_PERTURB set to { table, exportName, files, fields } moves every non-integer
// number in the rows of one module table by +0.01 (a seat 1 cm), or only those under the named fields of each row. The
// table module's export is renamed and re-exported as a moved copy, so a frozen table moves too. Integers (counts,
// indices) are left alone. It writes how many numbers it moved to COT_ROWS_PERTURB_REPORT's directory, one file a
// process, so the trace knows the table was loaded and moved. First-party tooling: Kevin B. Liu.
import { registerHooks } from 'node:module';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const spec = process.env.COT_ROWS_PERTURB ? JSON.parse(process.env.COT_ROWS_PERTURB) : null;
if (spec) {
  let moved = 0;
  const shift = (value) => {
    if (typeof value === 'number') { if (Number.isFinite(value) && !Number.isInteger(value)) { moved++; return value + 0.01; } return value; }
    if (Array.isArray(value)) return value.map(shift);
    if (ArrayBuffer.isView(value)) return value.map((item) => (Number.isInteger(item) ? item : (moved++, item + 0.01)));
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shift(item)]));
    return value;
  };
  globalThis[Symbol.for('cot.rowsPerturb')] = (rows) => Object.fromEntries(Object.entries(rows).map(([id, row]) => [id,
    spec.fields && row && typeof row === 'object' && !Array.isArray(row)
      ? Object.fromEntries(Object.entries(row).map(([field, item]) => [field, spec.fields.includes(field) ? shift(item) : item]))
      : shift(row)]));
  if (process.env.COT_ROWS_PERTURB_REPORT) {
    process.on('exit', () => { try { writeFileSync(join(process.env.COT_ROWS_PERTURB_REPORT, `${process.pid}.json`), JSON.stringify({ moved })); } catch {} });
  }
  const files = new Set(spec.files);
  const exported = new RegExp(`export\\s+const\\s+${spec.exportName}\\b`);
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (!url.startsWith('file:') || !files.has(fileURLToPath(url))) return result;
      const source = String(result.source);
      // A ReferenceError or a missing export here means the table no longer declares `export const <name>`.
      if (!exported.test(source)) throw new Error(`rows-perturb: ${fileURLToPath(url)} has no export const ${spec.exportName}`);
      const local = `__cotRowsUnmoved_${spec.exportName}`;
      return { ...result, source: `${source.replace(exported, `const ${local}`)}\n;export const ${spec.exportName} = globalThis[Symbol.for('cot.rowsPerturb')](${local});\n` };
    },
  });
}
