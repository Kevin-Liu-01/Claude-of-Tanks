// tools/media-r5/fleet-cap.mjs: the fleet takes' per-battlefield bound, shared by fleet-plan.mjs and fleet.selftest.mjs
// (kept out of site50.mjs, which the size ratchet holds).
// The fleet's per-battlefield bound (280): derived, not a literal. 6494b8ce04 set 7 when 165 takes shared 33 maps (about
// five each, plus headroom); a capacity number for that roster, which 280's 258 fleet vehicles outgrew (23 maps at 7, 37
// tanks unplaceable). The bound is the even share of the vehicles the fleet must lead (the production ids no site take
// leads) over the battlefields every vehicle may take (Mars and the Moon take only a few of the newest), plus one, so it
// grows with the roster. Sets stay 150 m apart (60 m at the least) and the spread stays 25 maps or more: those are their
// own rules (fleet-plan.mjs anchorFor, fleet.selftest).
export const FLEET_SPACE_MAPS = Object.freeze(['mars', 'moon']);
export const fleetMapCap = (vehicles, battlefields) => Math.ceil(vehicles / battlefields) + 1;
