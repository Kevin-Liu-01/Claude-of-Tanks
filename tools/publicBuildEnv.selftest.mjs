import assert from 'node:assert/strict';
import { assertPublicBuildEnv } from './publicBuildEnv.ts';
assert.doesNotThrow(() => assertPublicBuildEnv({ VITE_ROOMS_URL: 'wss://rooms.example.test', VITE_SELF_HOSTED: '1' }));
assert.doesNotThrow(() => assertPublicBuildEnv({ SERVER_TOKEN: '[SENSITIVE]' }));
assert.doesNotThrow(() => assertPublicBuildEnv({}));
assert.throws(() => assertPublicBuildEnv({ VITE_TELEMETRY_URL: '[SENSITIVE]', VITE_ROOMS_URL: '[SENSITIVE]', SERVER_TOKEN: 'do-not-print' }),
  error => /VITE_TELEMETRY_URL, VITE_ROOMS_URL/.test(error.message) && !error.message.includes('do-not-print'));
// A misconfigured rooms URL fails the build (Main's ruling 2026-11-28, T-config-1): credentials in any build, ws:// in the
// public build (the deployed https site); a private build may name a ws:// helper, as the e2e tools do.
assert.throws(() => assertPublicBuildEnv({ VITE_ROOMS_URL: 'wss://user:pw@rooms.example.test' }), /VITE_ROOMS_URL must not contain credentials/);
assert.throws(() => assertPublicBuildEnv({ VITE_ROOMS_URL: 'ws://rooms.example.test', VITE_PUBLIC_BUILD: '1' }), /VITE_ROOMS_URL must be wss:\/\//);
assert.doesNotThrow(() => assertPublicBuildEnv({ VITE_ROOMS_URL: 'ws://127.0.0.1:8801' }), 'a private build names a ws:// helper');
assert.doesNotThrow(() => assertPublicBuildEnv({ VITE_ROOMS_URL: 'wss://rooms.example.test', VITE_PUBLIC_BUILD: '1' }));
console.log('publicBuildEnv.selftest: redacted browser configuration blocks builds without exposing server values; a rooms URL with '
  + 'credentials, or ws:// in the public build, fails the build');
