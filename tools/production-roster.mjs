// production-roster.mjs — the production tank ids, read without building a tank (tank-photos-281). First-party tooling:
// Kevin B. Liu.
//
// The fleet's ids are registered by src/vehicles/fleetRegistration.ts (specs.ts alone holds only the seed ids); importing
// it loads specs, never a builder (about 1 s). The per-tank picture planners (hero-cards-plan, drawings-plan) hold their
// families to this list, so a production tank with no tank-asset row, no card or no drawing is reported by name, not
// skipped because the manifest they key on never listed it.

/** The production tank ids, in roster order. */
export async function productionTankIds() {
  await import('../src/vehicles/fleetRegistration.ts');
  const { PRODUCTION_TANK_IDS } = await import('../src/vehicles/specs.ts');
  return [...PRODUCTION_TANK_IDS];
}
