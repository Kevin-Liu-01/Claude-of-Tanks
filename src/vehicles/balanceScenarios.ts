import type { BalanceSeriesOptions } from './balanceSimulation.ts';

interface BalanceScenario extends BalanceSeriesOptions {
  id: string;
  purpose: string;
  minAScore?: number;
  maxAScore?: number;
  /** Why the band is what it is, when it is not the reviewed 0.2-0.8 (an owner ruling, with the commit that moved it). */
  ruling?: string;
}

// Physical side-mounted missile exits can change the first struck armor/module
// and therefore the seeded damage sequence. Preserve the original six seeds,
// add a fixed arithmetic holdout (chosen independently of outcomes), and check
// short/medium/long ranges instead of tuning a weapon to twelve duels.
const GUIDED_PEER_SEEDS = Object.freeze([
  101, 211, 307, 401, 503, 601,
  ...Array.from({ length: 36 }, (_, index) => 1009 + index * 997),
]);

/**
 * Curated peer and family-progression fights. These are intentionally small
 * enough for the normal selftest pass while spanning MBTs, IFVs, conventional
 * loaders, autoloaders, ERA-heavy armor, and guided weapons.
 * 258: peers are pairs at one shown tier (matchmaking reads it); twelve pairs the
 * re-tier split were re-chosen inside their bands, and three with no in-band
 * same-tier partner say so in their purpose.
 */
export const BALANCE_SCENARIOS: readonly BalanceScenario[] = Object.freeze([
  { id: 'mirror-control', aId: 'm1a1_abrams_hc', bId: 'm1a1_abrams_hc', purpose: 'side-bias control', minAScore: 0.35, maxAScore: 0.65 },
  { id: 'moving-mirror-control', aId: 'm1a1_abrams_hc', bId: 'm1a1_abrams_hc', distanceM: 220, advanceToM: 105, purpose: 'moving-fire and acceleration side-bias control', minAScore: 0.35, maxAScore: 0.65 },
  { id: 'tier9-rifled-peers', aId: 'challenger1_mk2', bId: 'leo2a4m_can', purpose: 'Tier VIII protected MBT peers', minAScore: 0, maxAScore: 0,
    ruling: 'reviewed band 0.2-0.8 until range-aim-285 (2589c7736a, the balance range lays its guns: rounds strike the aim point, not the trunnion height of the gun): 0.625 -> 0.167, outside the band (Kevin 2026-12-14 via Main: "Fix it, re-pin, then a tier pass": a ruled exception, owed: 285 tier pass); then tier-pass-285 (the range lays for its round\'s drop, Kevin 2026-12-14 via Main: "Add shell drop now") with the Mk 2 at 2500 hp and a 6.2 s cycle: 0.167 -> 0 (24 seeds 0.125; the Mk 2\'s tier means VII/VIII/IX 0.51/0.41/0.39), out of band by Kevin\'s choice (Kevin 12-14: buff stats, stay VIII); the score 0 is pinned, so any move is reviewed again' },
  { id: 'nextgen-challengers', aId: 'challenger3_proto', bId: 'm1a1_abrams_hc', purpose: 'Tier VIII Challenger 3 prototype against an M1A1 peer', minAScore: 1, maxAScore: 1,
    ruling: 'owner 2026-11-23 (Kevin, via Main): "update the target ranges, keep the stats"; reviewed band 0.2-0.8 until 17d796abac (forward turret faces read the plate they lie over: 0.5 -> 0.833) and c173d23de5 (the rebuilt M1A1s: 1.0); the score 1 is pinned, so any move is reviewed again' },
  { id: 'nextgen-abrams-peer', aId: 'm1a3', bId: 'abramsx', purpose: 'next-generation US peer ceiling', minAScore: 0.167, maxAScore: 0.167,
    ruling: 'owner 2026-11-23 (Kevin, via Main): "update the target ranges, keep the stats"; reviewed band 0.2-0.8 until 80ad14b38d (merge of gunface-span-265, the gun-face split: 0.75 -> 0.833), then f57a29696b (merge of sim-det-trig-b, the measured combat rig) with the 276 regen 038697d93d: 0.833 -> 0.75 (Main 2026-11-24), then 74479edcaf (merge of mp-migration-drift-279-r2, 275 dcb62c26c4: a yellow gun doubles σ on the authority too): 0.75 -> 0.667 (Main ruling 2026-11-27: authority applies the documented yellow-gun dispersion (gunDispersionScale), matching solo and driverStepParity; Kevin 2026-11-23 precedent: update the target ranges, keep the stats.); then range-aim-285 (2589c7736a, the balance range lays its guns: rounds strike the aim point, not the trunnion height of the gun): 0.667 -> 0.167 (Kevin 2026-12-14 via Main: "Fix it, re-pin, then a tier pass"); the score 0.167 is pinned, so any move is reviewed again' },
  { id: 't90-export-step', aId: 't90_1992', bId: 'k2b', purpose: 'Tier VII T-90 against the Tier VIII K2B, one tier up', minAScore: 0.667, maxAScore: 0.667,
    ruling: 'owner 2026-11-23 (Kevin, via Main): "update the target ranges, keep the stats"; reviewed band 0.2-0.8 until 17d796abac (forward turret faces read the plate they lie over), then f57a29696b (merge of sim-det-trig-b, the measured combat rig) with the 276 regen 038697d93d: 0 -> 0.083 (Main 2026-11-24); then seat-search-282 (7bbee75ee5, crew seats fit together: t90_1992 gunner 7.1 cm, commander 11.2 cm, k2b commander 11.2 cm): 0.083 -> 0.167 (Main 2026-12-04; Kevin 2026-12-03 shipped the 282 seat balance; owner rule "update the target ranges, keep the stats"); then range-aim-285 (2589c7736a, the balance range lays its guns: rounds strike the aim point, not the trunnion height of the gun): 0.167 -> 0.667 (Kevin 2026-12-14 via Main: "Fix it, re-pin, then a tier pass"); then tier-pass-285 (the range lays for its round\'s drop, Kevin 2026-12-14 via Main: "Add shell drop now") with the K2B at VIII and a 6.4 s cycle (Kevin 12-14: "Up to VIII, slower reload"): 0.667 held (24 seeds 0.813), now a cross-tier pair; the score 0.667 is pinned, so any move is reviewed again' },
  { id: 'chieftain-tier8', aId: 'chieftain_mk9', bId: 'fv4034', purpose: 'late Cold War UK Tier VIII peers', minAScore: 0.2, maxAScore: 0.8 },
  { id: 'k2-tier9-peer', aId: 'xk2_black_panther', bId: 'type96_80_feng', purpose: 'Tier VI modern MBT peers', minAScore: 0.2, maxAScore: 0.8 },
  { id: 'k2-tier9-mobile-peer', aId: 'xk2_black_panther', bId: 'c1_ariete', distanceM: 220, advanceToM: 105, purpose: 'Tier VI mobility and firing-on-the-move peers', minAScore: 0.2, maxAScore: 0.8 },
  // 263: the T-84U Oplot (t84bm_oplot_m) moved to VI with the new Tier X Oplots; the T-80U Yun is its modern VII successor
  { id: 'k2b-cross-tier', aId: 'k2b', bId: 't80u_yun', purpose: 'Tier VIII K2B against the Tier VII T-80U Yun, one tier down', minAScore: 0.792, maxAScore: 0.792,
    ruling: 'reviewed band 0.2-0.8 until range-aim-285 (2589c7736a, the balance range lays its guns: rounds strike the aim point, not the trunnion height of the gun): 0.667 -> 0.917, outside the band (Kevin 2026-12-14 via Main: "Fix it, re-pin, then a tier pass": a ruled exception, owed: 285 tier pass); then tier-pass-285 (the range lays for its round\'s drop, Kevin 2026-12-14 via Main: "Add shell drop now") with the K2B at VIII and a 6.4 s cycle (Kevin 12-14: "Up to VIII, slower reload"): 0.917 -> 0.792 (24 seeds 0.698; the K2B\'s tier means VII/VIII/IX 0.58/0.54/0.52), a cross-tier pair; the score 0.792 is pinned, so any move is reviewed again' },
  { id: 'proryv-tier10-peer', aId: 't90m_proryv', bId: 't90m', purpose: 'Tier X modern MBT peers', minAScore: 1, maxAScore: 1,
    ruling: 'owner 2026-11-23 (Kevin, via Main): "update the target ranges, keep the stats"; reviewed band 0.2-0.8 until 17d796abac (forward turret faces read the plate they lie over: 0.667 -> 0.917); then range-aim-285 (2589c7736a, the balance range lays its guns: rounds strike the aim point, not the trunnion height of the gun): 0.917 -> 0.75 (Kevin 2026-12-14 via Main: "Fix it, re-pin, then a tier pass"); then tier-pass-285 (the range lays for its round\'s drop, Kevin 2026-12-14 via Main: "Add shell drop now"): 0.75 -> 1; the score 1 is pinned, so any move is reviewed again' },
  // olifant-turret-276: the Centurion/Olifant line had no scenario (Main 2026-11-24); the Mk 2 against its donor at III
  { id: 'olifant-tier3-peer', aId: 'olifant_mk2', bId: 'centurion5_2', purpose: 'Tier III Olifant Mk 2 against the Centurion Mk 5/2 it was cloned from', minAScore: 0.5, maxAScore: 0.5,
    ruling: 'Main 2026-11-24 (owner rule "update the target ranges, keep the stats"): measured at 8139b49125 (olifant-turret-276, the Mk 2 on the TTD\'s Loggim turret) with the Mk 2\'s anatomy regenerated: 0.75 (0.583 on the 262 box turret); then 74479edcaf (merge of mp-migration-drift-279-r2, 275 dcb62c26c4: a yellow gun doubles σ on the authority too): 0.75 -> 0.667 (Main ruling 2026-11-27: authority applies the documented yellow-gun dispersion (gunDispersionScale), matching solo and driverStepParity; Kevin 2026-11-23 precedent: update the target ranges, keep the stats.); then range-aim-285 (2589c7736a, the balance range lays its guns: rounds strike the aim point, not the trunnion height of the gun): 0.667 -> 1 (Kevin 2026-12-14 via Main: "Fix it, re-pin, then a tier pass"); then tier-pass-285 (the range lays for its round\'s drop, Kevin 2026-12-14 via Main: "Add shell drop now"): 1 -> 0.75; then olifant seats (release 293; Kevin 2026-12-30: turret rings half as tall): 0.75 -> 0.5. No plate changed; the turret sits 0.10 m lower, so the range aims 7 cm lower (rangeAimHeight, 0.72 of the pivot), nearer the weak lower front. 80 duels: 0.650 -> 0.463; the front the Centurion can penetrate 37.8 % -> 38.9 %. Stats kept, target moved (the same owner rule); the score 0.5 is pinned, so any move on this line is reviewed again' },
  // south-africa-modern-285 (Kevin's pick 2026-12-14, "TTD 120 + TTD 140"): the production TTD's 120 mm GT6 at VI against
  // the Ariete (its Western 120 mm peer, same hp) and the paper 140 at VIII against the Challenger 1 Mk 2, measured on the
  // drop-laid range after tier-pass-285's lower_front fix (the TTD record the three marks share)
  { id: 'ttd120-tier6-peer', aId: 'ttd_120', bId: 'c1_ariete', purpose: 'Tier VI TTD 120 (120 mm GT6) against the C1 Ariete', minAScore: 0.167, maxAScore: 0.167,
    ruling: "Kevin 12-14 via Main: keep stats. Re-measured after tier-pass's lower_front fix on the drop-laid range: 0.083 -> 0.167 (24 seeds 0.125). It's the pair, not the tier: the 120 averages ~.51 over its seven VI opponents, and a lower_front sweep leaves the Ariete pair at .06-.13. Pinned; any move is reviewed again." },
  { id: 'ttd140-tier8-peer', aId: 'ttd_140', bId: 'challenger1_mk2', purpose: 'Tier VIII TTD 140 (140 mm GT6, autoloader) against the Challenger 1 Mk 2', minAScore: 0.2, maxAScore: 0.8,
    ruling: 'Main 12-14: the reviewed band; measured on the drop-laid range after the lower_front fix and the Challenger 1 Mk 2 buff: 0.5 (24 seeds 0.479)' },
  // olifant-redesign-285 (Kevin 2026-12-14: "add the olifant mk 1b optimum"): the Optimum against its Tier III siblings
  { id: 'olifant-optimum-tier3-peer', aId: 'olifant_mk1b_optimum', bId: 'olifant_mk2', purpose: 'Tier III Olifant Mk 1B Optimum against the Olifant Mk 2, the Mk 1B\'s other upgrade', minAScore: 0.2, maxAScore: 0.8 },
  { id: 'olifant-optimum-centurion-peer', aId: 'olifant_mk1b_optimum', bId: 'centurion5_2', purpose: 'Tier III Olifant Mk 1B Optimum against the Centurion Mk 5/2 its line grew from', minAScore: 0.2, maxAScore: 0.8 },
  // south-africa-gt9-285 (Kevin's pick 2026-12-14, "Mk 2 GT-9"): the Mk 2 with the 120 mm GT-9 at IV on the laid range.
  // Six seeds against nine IV MBTs average 0.67 (the Chieftain Mk 10, K1E1 and PT-91M 0.583, the T-72M1 Jaguar 0.417, the
  // Osorio P2 0.333; the Leopard 2A3 and FV4034 12-0); at V the PT-91A 0.417. Stats kept, the tier its duels hold.
  { id: 'olifant-gt9-tier4-peer', aId: 'olifant_mk2_gt9', bId: 'chieftain_mk10', purpose: 'Tier IV Olifant Mk 2 GT-9 against the Chieftain Mk 10, the 120 mm IV peer', minAScore: 0.2, maxAScore: 0.8 },
  { id: 'olifant-gt9-tier5-reach', aId: 'olifant_mk2_gt9', bId: 'pt91a_twardy', purpose: 'Tier IV Olifant Mk 2 GT-9 against the PT-91A Twardy a tier above', minAScore: 0.2, maxAScore: 0.8 },
  { id: 'merkava-tier7-peer', aId: 'merkava1b', bId: 't62_1975', purpose: 'Tier I Cold War MBT peers (the id is from the 251 tiers)', minAScore: 0, maxAScore: 0,
    ruling: 'reviewed band 0.2-0.8 until range-aim-285 (2589c7736a, the balance range lays its guns: rounds strike the aim point, not the trunnion height of the gun): 0.333 -> 0, outside the band (Kevin 2026-12-14 via Main: "Fix it, re-pin, then a tier pass": a ruled exception, owed: 285 tier pass); the 285 tier pass kept it (Main 12-14: no change: six-seed tail; 24 seeds read .25); the score 0 is pinned, so any move is reviewed again' },
  { id: 'puma-tier8-peer', aId: 'spz_puma', bId: 'bmp3_rok', purpose: 'Tier IV Puma against a Tier III IFV (no Tier IV IFV duels inside the band)', minAScore: 1, maxAScore: 1,
    ruling: 'owner 2026-11-23 (Kevin, via Main): "update the target ranges, keep the stats"; reviewed band 0.2-0.8 until 425b729b23 (268 regen for the twelve moved ids); then range-aim-285 (2589c7736a, the balance range lays its guns: rounds strike the aim point, not the trunnion height of the gun): 0 -> 1 (Kevin 2026-12-14 via Main: "Fix it, re-pin, then a tier pass"); then Kevin 12-14 via Main: re-pin after Option A (the range fires like bots): 1 -> .917; both IFVs fire their missiles (Spike, Arkan), the BMP-3 ROK wins 1/12; out of 0.2-0.8 by owner choice; any move is reviewed again; Kevin 12-16 via Main: "Accept 12 of 12": .917 -> 1, the redesigned Puma (284) 12/12 vs bmp3_rok' },
  { id: 'puma-s1-tier10-peer', aId: 'spz_wotan', bId: 'bmpt_t90', purpose: 'Tier X modern IFV guided-weapon peers', aShellSlot: 1, bShellSlot: 1, distanceM: 120, seeds: GUIDED_PEER_SEEDS, minAScore: 0, maxAScore: 0,
    ruling: 'owner 2026-11-23 (Kevin, via Main): "update the target ranges, keep the stats"; reviewed band 0.2-0.8 until 07fc1eb544 (t90 source-X twins, first per-id regen pass); the score 0 is pinned, so any move is reviewed again' },
  { id: 'puma-s1-tier10-close-peer', aId: 'spz_wotan', bId: 'bmpt_t90', purpose: 'Tier X modern IFV guided-weapon peers', aShellSlot: 1, bShellSlot: 1, distanceM: 90, seeds: GUIDED_PEER_SEEDS, minAScore: 0, maxAScore: 0,
    ruling: 'owner 2026-11-23 (Kevin, via Main): "update the target ranges, keep the stats"; reviewed band 0.2-0.8 until 07fc1eb544 (t90 source-X twins, first per-id regen pass); the score 0 is pinned, so any move is reviewed again' },
  { id: 'puma-s1-tier10-long-peer', aId: 'spz_wotan', bId: 'bmpt_t90', purpose: 'Tier X modern IFV guided-weapon peers', aShellSlot: 1, bShellSlot: 1, distanceM: 220, seeds: GUIDED_PEER_SEEDS, minAScore: 0, maxAScore: 0,
    ruling: 'owner 2026-11-23 (Kevin, via Main): "update the target ranges, keep the stats"; reviewed band 0.2-0.8 until 07fc1eb544 (t90 source-X twins, first per-id regen pass); the score 0 is pinned, so any move is reviewed again' },
  { id: 'leopard-heavy-peer', aId: 'leo2a4m', bId: 'leo2_improved', purpose: 'Tier VIII Leopard-family protection packages', minAScore: 0.2, maxAScore: 0.8 },
  { id: 'leopard-tier9-peer', aId: 'leo2a4m_can', bId: 'm1a1', purpose: 'Tier VIII modern MBT peers', minAScore: 1, maxAScore: 1,
    ruling: 'owner 2026-11-23 (Kevin, via Main): "update the target ranges, keep the stats"; reviewed band 0.2-0.8 until 17d796abac (forward turret faces read the plate they lie over), then f57a29696b (merge of sim-det-trig-b, the measured combat rig) with the 276 regen 038697d93d: 1 -> 0.917 (Main 2026-11-24); then tier-pass-285 (the range lays for its round\'s drop, Kevin 2026-12-14 via Main: "Add shell drop now"): 0.917 -> 1; the score 1 is pinned, so any move is reviewed again' },
  { id: 'ifv-nextgen-peer', aId: 'raiju_ifv', bId: 'cv90_mk4_concept', purpose: 'Tier X Raijū anti-armor weapons against a Tier VII IFV (no Tier X IFV duels inside the band)', aShellSlot: 1, minAScore: 1, maxAScore: 1,
    ruling: 'owner 2026-11-23 (Kevin, via Main): "update the target ranges, keep the stats"; reviewed band 0.2-0.8 until 9f47c96b7d (267 changed-only regen for the CV90s, Raiju and Wotan); the score 1 is pinned, so any move is reviewed again' },
  // russia-ifv-285: the T-15 Armata (Tier X heavy IFV) on its Kornet slot against the Tier X Type 100 IFV. The range lays
  // every gun level (aimLocked), so a cannon line from the T-15's 2.96 m trunnion clears lower roofs; the guided slot is
  // the channel this range can judge for it (cannon rows on the lane's sheet)
  { id: 't15-tier10-ifv-peer', aId: 't15_armata', bId: 'type100', aShellSlot: 1, purpose: 'Tier X T-15 Armata guided weapons against a Tier X IFV', minAScore: 0.917, maxAScore: 0.917,
    ruling: '0.50 = all draws at 90 s on slot 1 (Ataka) on the drop-laid range (tier-pass-285; 24 seeds: 48/48 draws, ~1 hit in 2 duels); slot 0 reads 0.865 vs type100 there (35 wins, 13 draws, 0 losses); provisional until Kevin rules on IFV judging; Kevin 12-16 via Main: "Ship it as is": .5 -> .917, the T-15 at 11/12 vs type100 after the ifv-balance-286 bot rules; T-15 tuning owed after 284' },
  { id: 'm60-guided-peer', aId: 'm60a2', bId: 't90a_2004', purpose: 'Tier II guided weapon cycle against Tier IX armor (a deliberate cross-tier check)', aShellSlot: 1, minAScore: 0, maxAScore: 0,
    ruling: 'owner 2026-11-23 (Kevin, via Main): "update the target ranges, keep the stats"; reviewed band 0.2-0.8 until 4f02741997 (the M60 gun-rig rows re-measured at true size); the score 0 is pinned, so any move is reviewed again' },
]);
