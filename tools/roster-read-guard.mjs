// (arch-25) A receipt never reads a partial tank roster. src/vehicles/specs.ts alone lists 5 base ids: the fleet's other
// ids are pushed in by the spec packs src/vehicles/fleetRegistration.ts imports, and it seals the roster after them. A
// process that reads the roster before that saw 5 ids and said nothing: two receipts passed vacuously, a probe judged
// spawns against narrow hulls and a bake drew the Deploy map from 5 hulls (arch-25's census). run-selftests preloads this
// module into every receipt child (and, through NODE_OPTIONS, every process a receipt starts).
//
// It changes nothing that ships. In this process only, as they load, it rewrites two of this checkout's files: specs.ts
// exports its roster arrays (and TANK_CATALOGS's members) as guarded views of the same arrays (its own code keeps the raw
// ones), and fleetRegistration.ts gains a first import that marks the registration as begun. ES modules evaluate a
// module's imports in order before its body, so the mark lands before any pack runs. A roster access before the mark
// throws, naming the cause; after it, the views pass everything through.
// A receipt that reads the base roster on purpose says so in its own file: a line with `roster-guard: partial roster on
// purpose` and its reason. First-party tooling: Kevin B. Liu.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

export const OPT_OUT = 'roster-guard: partial roster on purpose';
const ROOT = new URL('..', import.meta.url);
const SPECS_URL = new URL('src/vehicles/specs.ts', ROOT).href;
/** The roster exports guarded (TANK_CATALOGS by its members). */
export const ROSTER_ARRAYS = ['TANK_IDS', 'ALL_TANK_IDS', 'SAVED_TANK_IDS', 'DEVELOPMENT_TANK_IDS', 'PRODUCTION_TANK_IDS', 'BOT_TANK_IDS',
  'VISIBLE_TANK_IDS', 'RUNTIME_TANK_IDS'];

/** The guard specs.ts gets, as source: a view of `target` that, until the roster is sealed (finalizeFirstPartyRoster
 *  ran), lets only registration code through (a module under src/vehicles/ that is no receipt: the spec packs and their
 *  registries push their ids in, whatever imported them first) and throws for any other reader, naming it. */
const GUARD_SOURCE = `
globalThis.__cotRosterCaller ??= (stack) => {
  for (const line of String(stack).split('\\n').slice(1)) {
    const at = /(file:\\/\\/[^\\s)]+?):\\d+:\\d+/.exec(line);
    if (at && !at[1].endsWith('/src/vehicles/specs.ts')) return at[1];
  }
  return '(unknown)';
};
globalThis.__cotRosterViews ??= new WeakMap();
// one view per array: an alias (TANK_CATALOGS.bots is PRODUCTION_TANK_IDS) stays the same object through the guard
globalThis.__cotRosterGuard ??= (name, target) => globalThis.__cotRosterViews.get(target) ?? globalThis.__cotRosterViews.set(target, new Proxy(target, {
  get(t, property, receiver) {
    if (globalThis.__cotRosterPhase !== 'sealed') {
      const caller = globalThis.__cotRosterCaller(new Error().stack);
      if (!caller.includes('/src/vehicles/') || /\\.(selftest|test-support)\\./.test(caller)) {
        throw new Error(\`roster read before the fleet registered: \${name}.\${String(property)} by \${caller} (specs.ts alone lists \${t.length} ids). \`
          + 'Import src/vehicles/fleetRegistration.ts (or a fleet facade: tankFactory, fleetFactory, authorityFleet) before reading the '
          + 'roster, or mark the file "${OPT_OUT}" with its reason (tools/roster-read-guard.mjs)');
      }
    }
    return Reflect.get(t, property, receiver);
  },
})).get(target);
`;

/** specs.ts with its roster exports guarded: each `export const NAME` becomes a plain const, re-exported as its view. */
export function guardSpecsSource(source) {
  let text = source;
  for (const name of [...ROSTER_ARRAYS, 'TANK_CATALOGS']) {
    const declaration = new RegExp(`^export const ${name}\\b`, 'm');
    if (!declaration.test(text)) throw new Error(`roster-read-guard: specs.ts no longer declares \`export const ${name}\`; update the guard`);
    text = text.replace(declaration, `const ${name}`);
  }
  const finalize = 'export function finalizeFirstPartyRoster(): void {';
  if (!text.includes(finalize)) throw new Error('roster-read-guard: specs.ts no longer declares finalizeFirstPartyRoster(); update the guard');
  // the roster is whole once it is sealed: from then on every reader passes
  text = text.replace(finalize, `${finalize}\n  globalThis.__cotRosterPhase = 'sealed';`);
  const views = ROSTER_ARRAYS.map((name) => `const __guarded_${name} = globalThis.__cotRosterGuard('${name}', ${name});`);
  const catalogs = 'const __guarded_TANK_CATALOGS = Object.freeze(Object.fromEntries(Object.entries(TANK_CATALOGS)'
    + '.map(([key, ids]) => [key, globalThis.__cotRosterGuard(`TANK_CATALOGS.${key}`, ids)])));';
  const exported = [...ROSTER_ARRAYS, 'TANK_CATALOGS'].map((name) => `__guarded_${name} as ${name}`).join(', ');
  return `${GUARD_SOURCE}\n${text}\n${views.join('\n')}\n${catalogs}\nexport { ${exported} };\n`;
}



/** Whether the process's own script opts out (a receipt that reads the base roster on purpose). */
function optedOut() {
  try { return Boolean(process.argv[1]) && readFileSync(process.argv[1], 'utf8').includes(OPT_OUT); } catch { return false; }
}

if (!optedOut()) {
  registerHooks({
    load(url, context, nextLoad) {
      const result = nextLoad(url, context);
      if (url !== SPECS_URL) return result;
      const source = typeof result.source === 'string' ? result.source : Buffer.from(result.source).toString('utf8');
      return { ...result, source: guardSpecsSource(source) };
    },
  });
}

