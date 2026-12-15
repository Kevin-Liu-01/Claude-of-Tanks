// The South African line's own builders (release 269, southAfricaSpecs.ts): one demand-loaded pack. The Semel and the
// Olifants build on the Centurion family in profiles/uk.ts beside the Olifant Mk 2; the TTD is its own build here.
// First-party procedural geometry: Kevin B. Liu (NOTICE.md).
import type { VehicleProfileRecord } from '../profileBuilderAdapter.ts';
import { buildTtd, buildTtd120, buildTtd140 } from './ttd.ts';

export const SOUTH_AFRICA_PROFILES = {
  ttd: { build: buildTtd },
  // south-africa-modern-285: the production TTD (120 mm GT6) and the TTD 140 (paper), on the TTD's build with their marks
  ttd_120: { build: buildTtd120 },
  ttd_140: { build: buildTtd140 },
} satisfies VehicleProfileRecord;
