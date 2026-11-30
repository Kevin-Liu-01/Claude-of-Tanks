/**
 * Where a page's room host is (T-config-1, Main's ruling 2026-11-28): one resolver for the Play menu's rooms and the
 * phone controller's `/pad/*` pairing, which the same service serves. Pure and DOM-free; the pad reaches it without
 * reaching src/mp.
 *
 * - A usable `VITE_ROOMS_URL` (a ws:// or wss:// URL without credentials, never ws:// from an https page) wins.
 *   Anything else counts as unset at run time; a build refuses the misconfigured cases (`roomsUrlBuildProblem`, called
 *   by tools/publicBuildEnv.ts) so they never ship. Vercel's sensitive variables reach a CLI build as the literal
 *   `[SENSITIVE]` (deploy 114, 2026-09-28), which that build check refuses too.
 * - Unset: the official site's Worker, the LAN helper (`npm run server:mp`, server/rooms/main.ts) on a local-network host,
 *   else none.
 * - Overrides, one rule (`isLocalNetworkHost`: loopback, RFC1918, `.local`; never a public host): `?roomsPort=` names
 *   another LAN helper port (capture-slot-ports-277: a tool serving a built site runs its own rooms service on its
 *   capture slot's port, tools/capture-ports.mjs) and `?padService=` names another pad service (local proofs).
 */
import { OFFICIAL_ROOMS_URL, isOfficialSiteHost } from './deploymentPolicy.ts';

/** The LAN helper's port, which serves the rooms and `/pad/*` (server/rooms/main.ts's default). */
export const LAN_ROOMS_PORT = 8792;

interface RoomsAddressOptions {
  configured?: unknown;
  protocol?: string;
  hostname?: string;
  /** The page's `?roomsPort=` value (roomsPortOverride): honoured on a local-network host only. */
  roomsPort?: unknown;
}

/** A host on this machine or its private network: loopback, `.local`, RFC1918 (a bracketed IPv6 literal unwrapped). */
export function isLocalNetworkHost(hostname: unknown): boolean {
  const host = String(hostname ?? '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;
  if (/^127(?:\.\d{1,3}){3}$/.test(host) || /^10(?:\.\d{1,3}){3}$/.test(host) || /^192\.168(?:\.\d{1,3}){2}$/.test(host)) return true;
  const match = /^172\.(\d{1,2})(?:\.\d{1,3}){2}$/.exec(host);
  return !!match && Number(match[1]) >= 16 && Number(match[1]) <= 31;
}

/** The LAN helper port a page names with `?roomsPort=`: a whole number 1024-65535 on a local-network host, else null. */
export function roomsPortOverride(roomsPort: unknown, hostname: string): number | null {
  if (!isLocalNetworkHost(hostname) || !/^\d{4,5}$/.test(String(roomsPort ?? '').trim())) return null;
  const port = Number(String(roomsPort).trim());
  return port >= 1024 && port <= 65535 ? port : null;
}

/** The pad service a page names with `?padService=`: honoured on a local-network host only. */
export function padServiceOverride(padService: unknown, hostname: string): string | null {
  return isLocalNetworkHost(hostname) && typeof padService === 'string' && padService.trim() ? padService : null;
}

/** What is wrong with a configured socket URL for a page on `protocol`, or null when it is usable. */
function configuredProblem(url: URL, protocol: string): string | null {
  if (url.username || url.password) return 'must not contain credentials';
  if (protocol === 'https:' && url.protocol === 'ws:') return 'must be wss:// for an https page (mixed content)';
  return null;
}

/** A configured value as a socket URL: a parseable ws:// or wss:// URL, else null (unset, `[SENSITIVE]`, another scheme). */
function socketUrl(configured: unknown): URL | null {
  const explicit = String(configured ?? '').trim();
  if (!explicit) return null;
  let url: URL;
  try { url = new URL(explicit); } catch { return null; }
  return url.protocol === 'ws:' || url.protocol === 'wss:' ? url : null;
}

/**
 * Why a build must not ship this `VITE_ROOMS_URL`, or null. A public build (`VITE_PUBLIC_BUILD=1`) is the deployed
 * https site, so a ws:// value there is mixed content; a private build may name a ws:// helper (the e2e tools do).
 */
export function roomsUrlBuildProblem(configured: unknown, { publicBuild = false }: { publicBuild?: boolean } = {}): string | null {
  const url = socketUrl(configured);
  const problem = url && configuredProblem(url, publicBuild ? 'https:' : 'http:');
  return problem ? `VITE_ROOMS_URL ${problem}` : null;
}

/** The ws:// or wss:// origin of the room host: a usable configured one, the official site's Worker, the LAN helper on a
 * local-network host (at `?roomsPort=` when named), or null when this deployment has none. */
export function resolveRoomsUrl({ configured = '', protocol = 'http:', hostname = 'localhost', roomsPort = null }: RoomsAddressOptions = {}): string | null {
  const url = socketUrl(configured);
  if (url && !configuredProblem(url, protocol)) return `${url.protocol}//${url.host}`;
  if (isOfficialSiteHost(hostname)) return OFFICIAL_ROOMS_URL;
  if (!isLocalNetworkHost(hostname)) return null;
  const host = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
  return `${protocol === 'https:' ? 'wss:' : 'ws:'}//${host}:${roomsPortOverride(roomsPort, hostname) ?? LAN_ROOMS_PORT}`;
}
