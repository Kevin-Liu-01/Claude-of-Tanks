// seatSecretRule.selftest.mjs — one rule says which seat secret is long enough to sign with (arch-4, T-auth-1):
// `isUsableSeatSecret` in server/match/seatClaims.ts. The signer, the rooms Worker, the Node room services, the browser
// host and the match session all ask it; none keeps its own length. The signer refuses a secret one character short
// and takes one at the bound, and no module in the services, the Worker or the page compares
// a secret's length to a number of its own outside the shrink-only pin (a planted copy is caught). First-party tooling:
// Kevin B. Liu.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { SEAT_SECRET_MIN_CHARS, isUsableSeatSecret } from './seatClaims.ts';
import { signSeatToken } from './seatToken.ts';
import { parseModule } from '../../tools/static-import-closure.mjs';

const root = resolve(import.meta.dirname, '../..');

// 1. The rule.
assert.equal(SEAT_SECRET_MIN_CHARS, 16, 'the bound every room service and signer has used since the charter');
const short = 's'.repeat(SEAT_SECRET_MIN_CHARS - 1);
const enough = 's'.repeat(SEAT_SECRET_MIN_CHARS);
assert.equal(isUsableSeatSecret(short), false);
assert.equal(isUsableSeatSecret(enough), true);
for (const value of [undefined, null, 16, {}, ['x'.repeat(20)]]) assert.equal(isUsableSeatSecret(value), false, `not a secret: ${JSON.stringify(value)}`);

// 2. The signer holds it at the bound (the room's Node signer is the only one; the browser host only verifies).
const claims = { v: 1, roomId: 'room-a', playerId: 'p1', name: 'Tester', seat: 0, team: 'alpha', specId: 'm1a1', iat: 1, exp: 2 };
assert.throws(() => signSeatToken(short, claims), /at least 16 characters/);
assert.equal(typeof signSeatToken(enough, claims), 'string');

// 3. The census: a secret's `.length` compared to a number anywhere but the rule's own module.
/** Modules that still compare a secret's length themselves, by `file#name`, with why. Shrink-only. */
const PINNED = Object.freeze({
  'server/match/service.ts#controlSecret': "the admin API's bearer secret, not a seat secret: its own bound, the same length by coincidence",
  'src/mp/host/migrationState.ts#hostSecret': 'the same rule; migrated once integ/279 (which rewrites this module) ships (BACKLOG T-auth-1)',
});
const RULE_FILE = 'server/match/seatClaims.ts';
const SECRET_NAME = /secret/i;
const COMPARE = new Set(['<', '<=', '>', '>=', '===', '!==']);
const nameOf = (node) => (node?.type === 'Identifier' ? node.name : node?.type === 'MemberExpression' && !node.computed ? node.property?.name : null);
/** `file#name` for each comparison of `<secret>.length` with a numeric literal. */
function secretLengthChecks(source, file) {
  const found = new Set();
  const isSecretLength = (node) => node?.type === 'MemberExpression' && !node.computed && node.property?.name === 'length'
    && SECRET_NAME.test(nameOf(node.object) ?? '');
  const visit = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const child of node) visit(child); return; }
    if (node.type === 'BinaryExpression' && COMPARE.has(node.operator)) {
      for (const [side, other] of [[node.left, node.right], [node.right, node.left]]) {
        if (isSecretLength(side) && other?.type === 'Literal' && typeof other.value === 'number') found.add(`${file}#${nameOf(side.object)}`);
      }
    }
    for (const key of Object.keys(node)) if (key !== 'parent' && node[key] && typeof node[key] === 'object') visit(node[key]);
  };
  visit(parseModule(source, file));
  return [...found];
}
const scanned = execFileSync('git', ['ls-files', 'server', 'src', 'cloudflare', 'api'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n')
  .filter((file) => /\.(?:[cm]?[jt]s)$/.test(file) && !/\.(?:selftest|test-support|test|fixture)\.|\/test\/|\.d\.ts$/.test(file) && file !== RULE_FILE);
const checks = scanned.flatMap((file) => secretLengthChecks(readFileSync(resolve(root, file), 'utf8'), file));
assert.deepEqual(checks.filter((key) => !(key in PINNED)), [], 'a seat secret is judged by isUsableSeatSecret (server/match/seatClaims.ts), not a length of its own');
assert.deepEqual(Object.keys(PINNED).filter((key) => !checks.includes(key)), [], 'a pinned check is gone: unpin it');
// Planted controls: the old copies, by name and by member, are caught; a non-secret length is not.
assert.deepEqual(secretLengthChecks("export function ok(secret: unknown) { return typeof secret === 'string' && secret.length >= 16; }\n", 'cloudflare/planted.ts'),
  ['cloudflare/planted.ts#secret']);
assert.deepEqual(secretLengthChecks("if (!next || next.hostSecret.length < 16) throw new Error('short');\n", 'src/mp/planted.ts'), ['src/mp/planted.ts#hostSecret']);
assert.deepEqual(secretLengthChecks("if (name.length < 16) throw new Error('short');\n", 'src/mp/planted.ts'), []);

console.log(`seatSecretRule.selftest: one seat-secret rule (${SEAT_SECRET_MIN_CHARS} characters) held by the signer at the bound; `
  + `${scanned.length} service, Worker and page modules compare no secret length of their own (${Object.keys(PINNED).length} pinned); planted copies caught`);
