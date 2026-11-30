/**
 * Where the phone controller pairs (docs/PHONE-CONTROLLER.md): the rooms Worker's `/pad/*` routes, resolved by the one
 * rooms-address leaf (src/roomsAddress.ts; pairing never reaches src/mp). This module is the page's glue: a
 * `?padService=ws://…` override on a local-network page (local proofs), else the build's `VITE_ROOMS_URL`.
 */
import { padServiceOverride, resolveRoomsUrl } from '../roomsAddress.ts';

/** This page's pad service: the ws(s):// origin that serves `/pad/*`, or null when this deployment has none. */
export function padServiceUrl(): string | null {
  if (typeof location === 'undefined') return null;
  const override = padServiceOverride(new URLSearchParams(location.search).get('padService'), location.hostname);
  return resolveRoomsUrl({ configured: override ?? import.meta.env.VITE_ROOMS_URL, protocol: location.protocol, hostname: location.hostname });
}
