import { roomsUrlBuildProblem } from '../src/roomsAddress.ts';

/** Vercel may redact sensitive values during a local pull. VITE_* values are browser-visible; a redaction marker is
 * never a usable runtime value. A misconfigured VITE_ROOMS_URL (credentials; ws:// on the public https build) fails
 * the build too, rather than shipping a page that silently falls back to another room host (src/roomsAddress.ts). */
export function assertPublicBuildEnv(env: Readonly<Record<string, unknown>>): void {
  const redacted = Object.entries(env)
    .filter(([key, value]) => key.startsWith('VITE_') && value === '[SENSITIVE]')
    .map(([key]) => key);
  if (redacted.length) {
    throw new Error(`Public build configuration is redacted: ${redacted.join(', ')}. Supply verified public values or use a hosted build. Do not publish this artifact.`);
  }
  const rooms = roomsUrlBuildProblem(env.VITE_ROOMS_URL, { publicBuild: env.VITE_PUBLIC_BUILD === '1' });
  if (rooms) throw new Error(`Build configuration: ${rooms}. Do not publish this artifact.`);
}
