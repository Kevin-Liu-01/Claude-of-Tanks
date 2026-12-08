// game-page-servers.selftest.mjs — a tool that serves the game page from its own Vite server resolves the page's
// demand-loaded string slices (arch-36, T-gen-4).
// The minimap bake (tools/bake-minimap-assets.mjs) built an inline server with `configFile: false`, so the cot-i18n
// plugin vite.config.ts registers never ran: since the Filter panel's fleet slice (11-21) the page asked for
// virtual:cot-i18n-fleet/en-US, got a 500, and every bake failed before its first plate. A tool that serves the game page
// either lets Vite load vite.config.ts (no configFile option) or takes the page-booting tools' shared options
// (map-probe-runtime.mjs mapProbeServerOptions, which registers the plugin).
// Pass rules, written before measuring (~/cot-lanes/arch-governance/r36/PASS-RULES.md, bake server):
// B1 every tools/*.mjs that starts a Vite dev server (createServer) and opens the game page (http://127.0.0.1:<port>/?...) and sets
//    `configFile: false` builds its options from mapProbeServerOptions. Planted control: the bake's server as it stood
//    before the fix (held in this file) fails. B2 the shared options register the plugin that serves virtual:cot-i18n-*.
// First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mapProbeServerOptions } from './map-probe-runtime.mjs';

const tools = new URL('.', import.meta.url).pathname;
/** The rule's verdict on one tool's source: null when it holds, else why not. */
function gamePageServerProblem(text) {
  // the game page: the server's root with a query (http://127.0.0.1:<port>/?qa=1), wherever the tool builds that URL
  const servesGame = /\bcreateServer\s*\(/.test(text) && /127\.0\.0\.1:(?:\$\{[^}]+\}|\d+)\/\?/.test(text);
  if (!servesGame || !/configFile\s*:\s*false/.test(text)) return null;
  return /\bmapProbeServerOptions\s*\(/.test(text) ? null
    : 'serves the game page from an inline configFile:false server without mapProbeServerOptions (the cot-i18n slices 500)';
}

// B1
const problems = readdirSync(tools).filter((name) => name.endsWith('.mjs') && !name.endsWith('.selftest.mjs'))
  .map((name) => [name, gamePageServerProblem(readFileSync(join(tools, name), 'utf8'))]).filter(([, problem]) => problem);
assert.deepEqual(problems, [], `B1: ${problems.map(([name, problem]) => `${name}: ${problem}`).join('; ')}`);
assert.equal(gamePageServerProblem(readFileSync(join(tools, 'bake-minimap-assets.mjs'), 'utf8')), null, 'B1: the minimap bake holds');
// the bake's server as it stood before the fix (f15c40df94), held here so the control needs no history
const beforeFix = [
  "import { createServer } from 'vite';",
  'const server = await createServer({',
  "  root: process.cwd(), configFile: false, cacheDir, logLevel: 'error', optimizeDeps: { noDiscovery: true },",
  "  server: { host: '127.0.0.1', port: 0, strictPort: true, hmr: false, watch: null },",
  '});',
  'const url = `http://127.0.0.1:${port}/?qa=1`;',
  "await fresh.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });",
].join('\n');
assert.match(gamePageServerProblem(beforeFix) ?? '', /without mapProbeServerOptions/, 'B1 control: the bake before the fix fails');

// B2
const plugins = mapProbeServerOptions('/tmp/root', '/tmp/cache').plugins ?? [];
assert.ok(plugins.some((plugin) => plugin?.name === 'cot-i18n-studio-catalog' && typeof plugin.resolveId === 'function'),
  'B2: the shared options register the cot-i18n slices plugin');
console.log('game-page-servers.selftest: PASS (B1 no tool serves the game page from an inline configFile:false server without the shared '
  + 'options, control: the pre-fix bake fails; B2 the shared options serve virtual:cot-i18n-*)');
