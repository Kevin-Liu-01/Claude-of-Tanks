// roomsAddress.selftest.mjs — the room host a page resolves, for the Play menu and the phone controller alike
// (src/roomsAddress.ts; T-config-1, Main's ruling 2026-11-28): a usable configured ws/wss origin, the official site's
// Worker when the build carries none (Vercel's sensitive placeholder `[SENSITIVE]`, deploy 114, 2026-09-28), the LAN
// helper on a local-network host, null elsewhere. One rule for the page overrides; one port and one local-host test in
// the runtime. First-party tooling: Kevin B. Liu.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as address from './roomsAddress.ts';
import { LAN_ROOMS_PORT, isLocalNetworkHost, padServiceOverride, resolveRoomsUrl, roomsPortOverride, roomsUrlBuildProblem } from './roomsAddress.ts';
import { OFFICIAL_ROOMS_URL, OFFICIAL_SITE_HOST, OFFICIAL_TELEMETRY_URL, isOfficialSiteHost } from './deploymentPolicy.ts';
import { SITE_ORIGIN } from './presentation/siteMetadata.ts';
import { parseModule } from '../tools/static-import-closure.mjs';

const root = resolve(import.meta.dirname, '..');
const official = { protocol: 'https:', hostname: OFFICIAL_SITE_HOST };

// 1. The resolver.
assert.equal(resolveRoomsUrl({ configured: 'wss://rooms.example.test/', ...official }), 'wss://rooms.example.test', 'a configured wss origin wins');
assert.equal(resolveRoomsUrl({ configured: '[SENSITIVE]', ...official }), OFFICIAL_ROOMS_URL, 'the sensitive placeholder on the site → its Worker');
assert.equal(resolveRoomsUrl({ configured: undefined, ...official }), OFFICIAL_ROOMS_URL, 'an unset value on the site → its Worker');
assert.equal(resolveRoomsUrl({ configured: 'https://not-a-socket.test', ...official }), OFFICIAL_ROOMS_URL, 'a non-socket URL is not configured');
assert.equal(resolveRoomsUrl({ configured: '', protocol: 'https:', hostname: 'COT.kevinliu.studio' }), OFFICIAL_ROOMS_URL, 'the host compares case-insensitively');
assert.equal(resolveRoomsUrl({ configured: '[SENSITIVE]', protocol: 'https:', hostname: 'claude-of-tanks-abc.vercel.app' }), null, 'a preview host has no rooms host');
assert.equal(resolveRoomsUrl({ configured: '[SENSITIVE]', protocol: 'http:', hostname: '127.0.0.1' }), `ws://127.0.0.1:${LAN_ROOMS_PORT}`, 'a local host keeps the LAN helper');
assert.equal(resolveRoomsUrl({ configured: '', protocol: 'https:', hostname: '192.168.1.20' }), `wss://192.168.1.20:${LAN_ROOMS_PORT}`, 'RFC1918 over https → wss helper');
assert.equal(resolveRoomsUrl({ configured: '', protocol: 'http:', hostname: '::1' }), `ws://[::1]:${LAN_ROOMS_PORT}`, 'an IPv6 literal is bracketed');
// A misconfigured value counts as unset at run time and takes the fallback (the build refuses it, section 3); the Play
// menu used to show "room service unavailable" for it even on the official site, the pad fell back: one answer now.
assert.equal(resolveRoomsUrl({ configured: 'wss://user:pw@rooms.example.test', ...official }), OFFICIAL_ROOMS_URL, 'credentials: unset');
assert.equal(resolveRoomsUrl({ configured: 'ws://rooms.example.test', ...official }), OFFICIAL_ROOMS_URL, 'ws:// on an https page: unset');
assert.equal(resolveRoomsUrl({ configured: 'ws://rooms.example.test', protocol: 'http:', hostname: '10.0.0.5' }), 'ws://rooms.example.test', 'ws:// on an http page is usable');
assert.ok(isOfficialSiteHost(' Cot.Kevinliu.Studio ') && !isOfficialSiteHost('cot.kevinliu.studio:443') && !isOfficialSiteHost(undefined));
for (const host of ['localhost', '127.0.0.9', '::1', '[::1]', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.1', 'box.local']) {
  assert.ok(isLocalNetworkHost(host), `${host} is local`);
}
for (const host of ['172.15.0.1', '172.32.0.1', '8.8.8.8', 'example.com', 'cot.kevinliu.studio', 'local', '', undefined]) {
  assert.ok(!isLocalNetworkHost(host), `${host} is not local`);
}

// 2. The page overrides, one rule: a local-network host only (Main's ruling 2026-11-28; ?roomsPort= was loopback-only).
assert.equal(resolveRoomsUrl({ configured: '', protocol: 'http:', hostname: '127.0.0.1', roomsPort: '8801' }), 'ws://127.0.0.1:8801', 'a loopback page dials the named helper port');
assert.equal(resolveRoomsUrl({ configured: '', protocol: 'http:', hostname: 'localhost', roomsPort: 8800 }), 'ws://localhost:8800');
assert.equal(resolveRoomsUrl({ configured: '', protocol: 'http:', hostname: '::1', roomsPort: '8800' }), 'ws://[::1]:8800');
assert.equal(resolveRoomsUrl({ configured: '', protocol: 'http:', hostname: '192.168.1.20', roomsPort: '8801' }), 'ws://192.168.1.20:8801', 'a LAN page may name it too');
assert.equal(resolveRoomsUrl({ configured: '', protocol: 'https:', hostname: 'claude-of-tanks-abc.vercel.app', roomsPort: '8801' }), null, 'a public host ignores it');
assert.equal(resolveRoomsUrl({ configured: '', ...official, roomsPort: '8801' }), OFFICIAL_ROOMS_URL, 'the official site ignores it');
assert.equal(resolveRoomsUrl({ configured: 'ws://127.0.0.1:9000', protocol: 'http:', hostname: '127.0.0.1', roomsPort: '8801' }), 'ws://127.0.0.1:9000', 'a configured host wins');
for (const bad of ['80', '0', '70000', '88a1', ' ', null, undefined, '8801.5', '+8801']) {
  assert.equal(roomsPortOverride(bad, '127.0.0.1'), null, `${JSON.stringify(bad)} is no port`);
}
assert.equal(padServiceOverride('ws://127.0.0.1:8801', '192.168.1.20'), 'ws://127.0.0.1:8801', 'a LAN page names its pad service');
assert.equal(padServiceOverride('ws://127.0.0.1:8801', OFFICIAL_SITE_HOST), null, 'the official site ignores it');
assert.equal(padServiceOverride('ws://127.0.0.1:8801', 'example.vercel.app'), null, 'a public host ignores it');
assert.equal(padServiceOverride('  ', 'localhost'), null);
// The phone controller's cases (src/pad/padEndpoint.ts feeds the override, else VITE_ROOMS_URL, to this resolver).
assert.equal(resolveRoomsUrl({ configured: '', ...official }), OFFICIAL_ROOMS_URL, 'the site pairs through its rooms Worker');
assert.equal(resolveRoomsUrl({ configured: '', protocol: 'http:', hostname: '192.168.1.20' }), `ws://192.168.1.20:${LAN_ROOMS_PORT}`, 'a LAN page pairs through the LAN helper');
assert.equal(resolveRoomsUrl({ configured: '', protocol: 'https:', hostname: 'example.vercel.app' }), null, 'a host with no rooms Worker has no pad service');

// 3. The build refuses what the run time would ignore: credentials anywhere, ws:// in the public (https) build.
assert.equal(roomsUrlBuildProblem('wss://user:pw@rooms.example.test'), 'VITE_ROOMS_URL must not contain credentials');
assert.match(roomsUrlBuildProblem('ws://rooms.example.test', { publicBuild: true }) ?? '', /must be wss:\/\//);
for (const fine of ['ws://127.0.0.1:8801', 'wss://rooms.example.test', '', undefined, '[SENSITIVE]']) assert.equal(roomsUrlBuildProblem(fine), null, `${fine} builds privately`);

// 4. The constants agree with the site's canonical origin and the Workers' names in the repo; the dependency-free entry
// telemetry module repeats two literals verbatim.
assert.equal(new URL(SITE_ORIGIN).host, OFFICIAL_SITE_HOST, 'OFFICIAL_SITE_HOST is the canonical site host');
for (const [url, dir] of [[OFFICIAL_ROOMS_URL, 'rooms'], [OFFICIAL_TELEMETRY_URL, 'telemetry']]) {
  const name = /"name":\s*"([^"]+)"/.exec(readFileSync(resolve(root, `cloudflare/${dir}/wrangler.jsonc`), 'utf8'))?.[1];
  assert.equal(new URL(url).hostname.split('.')[0], name, `${dir}: the official URL names the Worker in cloudflare/${dir}/wrangler.jsonc`);
}
const telemetrySource = readFileSync(resolve(root, 'src/entry/telemetry.ts'), 'utf8');
assert.equal(/OFFICIAL_SITE_HOST = '([^']+)'/.exec(telemetrySource)?.[1], OFFICIAL_SITE_HOST, 'telemetry.ts repeats OFFICIAL_SITE_HOST verbatim');
assert.equal(/OFFICIAL_TELEMETRY_URL = '([^']+)'/.exec(telemetrySource)?.[1], OFFICIAL_TELEMETRY_URL, 'telemetry.ts repeats OFFICIAL_TELEMETRY_URL verbatim');
// No ICE credential endpoint beside the room host (2026-10-02, docs/MULTIPLAYER-V2.md §13.14: the room mints them).
assert.equal('resolveIceConfigUrl' in address, false);
assert.doesNotMatch(readFileSync(resolve(root, 'src/roomsAddress.ts'), 'utf8'), /api\/ice|VITE_ICE_CONFIG_URL/);

// 5. The census: the LAN port as a numeric literal and a function named isLocalNetworkHost live in the leaf alone.
const LEAF = 'src/roomsAddress.ts';
function addressCopies(source, file) {
  const found = [];
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const child of node) visit(child); return; }
    if (node.type === 'Literal' && node.value === LAN_ROOMS_PORT) found.push(`${file}#${LAN_ROOMS_PORT}`);
    if ((node.type === 'FunctionDeclaration' || node.type === 'VariableDeclarator') && node.id?.name === 'isLocalNetworkHost') found.push(`${file}#isLocalNetworkHost`);
    for (const key of Object.keys(node)) if (key !== 'parent' && node[key] && typeof node[key] === 'object') visit(node[key]);
  };
  visit(parseModule(source, file));
  return found;
}
// A runtime module the census reads: hand-written source, never a test or a generated table. Generated tables are packed
// data (redback-uk-285: the AS21 Redback CT40's smoke set quantised a discharger to 8792 in
// auxiliaryInventory.generated.ts), so any integer can turn up in them by chance and none of them can hold a host test.
function censusFile(file) {
  return /\.(?:[cm]?[jt]s)$/.test(file) && !/\.(?:selftest|test-support|test|fixture|generated)\.|\/test\/|\.d\.ts$/.test(file)
    && file !== LEAF;
}
const scanned = execFileSync('git', ['ls-files', 'src', 'server', 'api', 'cloudflare'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n')
  .filter((file) => censusFile(file));
const copies = scanned.flatMap((file) => addressCopies(readFileSync(resolve(root, file), 'utf8'), file));
assert.deepEqual(copies, [], 'the LAN port and the local-host test come from src/roomsAddress.ts');
assert.deepEqual(addressCopies(readFileSync(resolve(root, LEAF), 'utf8'), LEAF), [`${LEAF}#${LAN_ROOMS_PORT}`, `${LEAF}#isLocalNetworkHost`]);
// Planted: a port copy and a second local-host test are caught; generated data holding 1.8792 is not.
assert.deepEqual(addressCopies('const LAN_PAD_PORT = 8792;\n', 'src/pad/planted.ts'), ['src/pad/planted.ts#8792']);
assert.deepEqual(addressCopies('function isLocalNetworkHost(h: string) { return h === "localhost"; }\n', 'src/pad/planted.ts'), ['src/pad/planted.ts#isLocalNetworkHost']);
assert.deepEqual(addressCopies('export const anchor = { centerYM: 1.8792 };\n', 'src/vehicles/planted.ts'), []);
assert.equal(censusFile('src/vehicles/auxiliaryInventory.generated.ts'), false, 'a generated table is data, not a census module');
assert.equal(censusFile('src/pad/planted.ts'), true, 'a hand-written module is still read');

console.log(`roomsAddress.selftest: configured / official / LAN / preview room hosts for the menu and the pad; misconfigured values `
  + `unset at run time and refused by the build; ?roomsPort= and ?padService= on local-network hosts only; ${scanned.length} runtime `
  + `modules hold no port ${LAN_ROOMS_PORT} or local-host test of their own (planted copies caught)`);
