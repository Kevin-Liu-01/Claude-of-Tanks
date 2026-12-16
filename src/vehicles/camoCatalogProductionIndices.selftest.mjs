import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import './tankFactory.ts';
import * as specs from './specs.ts';
import * as policy from './camoPolicy.ts';
import * as materials from './materials.ts';
import { camoBaselineRows } from './camoProductionBaseline.test-support.mjs';
import { resolveTankId } from './tankIdAliases.ts';

// fix/camo-defaults (2026-10-09). PR #9 moved 69 tanks' Factory coat, AUTO to national theatre coats, bots off their
// own paint, and the field schemes onto a shared patch-field painter. The owner on launch day: "why did you break camos?
// they only show generic camos now instead of the cool camos we had before", then "yeah our entire camo system before
// was better" (R113, 2026-09-21: "i want the default camos of our tanks to be what they were before, but just organized
// a lot better"). Production's camouflage system is restored. This receipt holds it to production row for row.
// Re-pinned 2026-10-21 (art fixes 230, coordinator-approved against R113): the hero-card critic read the Merkava Mk 3
// Baz's Caunter slate band as "a light-blue sawtooth band ... like a texture glitch". sig_merkava3d's slate patch moved
// from #68757d (blue-grey) to the same-luminance Sinai olive-grey #76735f; the preset, scheme and every default
// selection are unchanged. Exactly two rows moved: selection sig_merkava3d (2bf6987790749ba5 -> 87f9b1b959d01a99) and
// tank merkava3d's Factory visual (f2284f4ef30bcf9c -> 34f578016ea95c79).
// Re-pinned 2026-10-21 (release 233; owner: "make the m1a1 HA, AIM, FEP, HC, and SA look a lot more different
// noticeably than each other ... same with m60a3 and m60a1"): seven tanks wear their own service paint as a new
// Signature (camoPolicy.ts RELEASE_233_SIGNATURE_IDS, appended after the M6 Linebacker paint, so no index moves).
// Exactly those seven tanks' stock and Factory rows moved (m1a1ha, m1a2, m1a2_tusk, m1a2_sepv2, m1a2_sepv3, m60a1,
// m60a3 in schema-1 spelling), plus the Factory and Signature selections, which the baseline resolves on the
// m1a1_abrams_hc reference hull (factory 130188c39662f598 -> cdeb9d9dad770dc5, signature 0d9b13b723f61536 ->
// 8e14071f076cca31).
// Re-pinned 2026-10-22 (owner: "i dont like the monnocolor flat camos, just use the default americann desert for those
// kinds of cases"): the four flat coats (HA, AIM, SA, M60A1) are gone; m1a1ha, m1a2_tusk, m1a2_sepv2 and m60a1 are back
// on their production rows byte for byte, and the three patterned Signatures (HC, FEP, M60A3) stay.
// Re-pinned 2026-10-26 (main-reds-259, Main's lane R): three selections moved by their labels alone, the owner's renames
// (240: "T-64BV Donbas" -> "T-64BV mod. 2017", 96c258ae35; 253: "Type 90 Kyū-maru" / "Type 90A" -> "STC-1" / "STC-2",
// af3d1db803). Recomputed with the old labels each equals production's digest; preset and visuals are unchanged.
// sig_type90 bcd696cc3ccade87 -> fb2d08c9f545951b, sig_type90a f2858eadd71f7c88 -> a2635ecb60ebf9d2, sig_ua_t64bv
// 09903e47298549e7 -> f2e5b458815e4d65. The same 253 rename paints the prototypes' designations ("STC-1", "STC-2" for
// "73", "90-A") on schema-1 type90 / type90a's Factory coats; with the old numbers each equals production's digest
// (type90 49f13f4a7611302c -> cc5999a15cec54d1, type90a 4b4a154b8dbb9e0d -> ee30ce99e88984dd).
// Re-pinned 2026-10-27 (release 262, the Type 59 on the T-54/T-55 family construction): the Type 59's resolved Factory
// visual carries its measured 0.60 m track (spec.visual.trackWidthM, read by the track contact and track marks) for the
// retired 0.55; scheme, colours, pattern and seed are unchanged. type59 306893e0db54f6ad -> c3e94da916bc0b93. Its
// ZTZ-85-III variant keeps its own 0.55 m track (china.ts), so its row is production's.
// Re-pinned 2026-11-01 (release 267, the BMPT-72 on the T-72B3M X hull, profiles/bmpt72Station.ts): bmpt_terminator2's
// resolved Factory visual carries that hull's 0.58 m track (spec.visual.trackWidthM) for the T-80U hull's 0.60; scheme,
// colours, pattern and seed are unchanged. bmpt_terminator2 d90451c7ad569e1f -> fd8e4eb2ec22b153.
// Re-pinned 2026-11-20 (release 274, lane t80-family-274: the T-84 on the T-80U X hull, profiles/t84.ts): t84's resolved
// Factory visual carries that hull's 0.60 m track for the retired T-72B3M concept's 0.58; scheme, colours, pattern and
// seed are unchanged (recomputed with 0.58 it equals the old digest). t84 5eefa97007ca3ead -> 624ea7808ffcf33a.
// Re-pinned 2026-11-03 (release 269, the plain-coat pass; owner: "any tank without a proper camo need a proper camoo"):
// the Challenger 1 Mk 3 (schema-1 challenger1_x) keeps its stock paint_challenger1_x, whose recipe moves from plain light
// stone to the same stone under a darker sand-brown disruptive (Main: no Caunter on a 1980s hull); its Factory visual is
// the one row that moved (87eaa3d45551ed6a -> d78844a80602c170). The Magachs, the X1 and the other plain coats are tanks added since production (below).
// Re-pinned 2026-11-09 (release 271 integration): the same Mk 3 row moved once more, by 8e2e25586a (269, Main's ruling on
// the twin-aa lane's report: the MERDC scheme keeps its own fleet art, fleetCamoArtId merdc -> 'merdc'). paint_challenger1_x
// (c581c80941 / 8b3b1b590e) paints the merdc scheme, so its Factory visual gained catalogPattern 'merdc'; recipe, colours,
// number and seed are unchanged. d78844a80602c170 -> 4263613707d815e2 (red on main since 7b8d78c90b, 269).
// Re-pinned 2026-10-27 (owner: the T-90 names, display only): one selection moved by its label alone, the tier X
// chevron's Signature "T-90M Proryv Digital" -> "T-90AM II Digital" (t90m_proryv is the T-90AM II). With the old label
// it equals production's digest; preset, visuals and every tank row are unchanged. sig_t90m_proryv 01bb4984381e11db ->
// b46847ff7755abb9.
// Re-pinned 2026-10-28 (release 262; owner: the Challenger 1 Mk 1 and Mk 2 "NEED TO LOOK A LOT DIFERENT FROM MK 3"):
// two rows moved. The Mk 3 (schema-1 challenger1_x) is the Op Granby fit and wears desert sand: stock
// service_challenger_3 -> desert, Factory 24af537fcedf03bc -> ac6d88a92bedf83a. The Mk 2 (schema-1 challenger1) rides
// the Mk 3's build and dimensions, so its Factory visual is the Mk 3's production one: 51ae4983503755f0 ->
// 24af537fcedf03bc. Selections and every other row are unchanged.
// Re-pinned 2026-10-30 (release 265, the owner's 2A4-era Leopards rebuilt): one row moved. The 2A4 OTCO (schema-1
// leo2a6m) wears its own 'OTCO' number for the old build's 'A6M'; scheme, colours, pattern and seed are unchanged.
// 9372f3913461afc9 -> 53cc9f3ea41f25d5. The 2A6M (schema-1 leo2a6m_x), cloned from it, keeps 'A6M'
// (sourceXFleetSpecs.ts PRODUCTION_NUMBERS), so its row is production's.
// Re-pinned 2026-10-31 (266; the owner's pick from the Challenger 1 camo sheet, "mix of 1980s and stone"): two rows moved.
// The Mk 2 (schema-1 challenger1) wears the 1980s BAOR green with large black patches, its own authored paint: stock
// service_challenger_3 -> paint_challenger1_mk1, Factory 24af537fcedf03bc -> 469cd9bcaa3f2824. The Op Granby Mk 3
// (schema-1 challenger1_x) wears the Gulf tanks' plain stone: stock desert -> paint_challenger1_x, Factory
// ac6d88a92bedf83a -> 87eaa3d45551ed6a. Selections, AUTO and every other row are unchanged; the Mk 1, FV4030/5 and
// FV4030/6 still wear the Mk 2's stock (ADDED_IN_DONOR_COAT), now the BAOR paint.
// Re-pinned 2026-11-01 (267; the owner: "the tk x and type 10b need to look a lot more unique" than the Type 10 and the
// Kaitaku, new coats approved): three rows moved. The TK-X (schema-1 type10) wears its prototypes' pale trials finish,
// its own authored paint appended after 266: stock service_type10 -> paint_type10, Factory a29eb6eab6409d73 ->
// 79507db13e424d81 (its 'TK-X' designation for '73'). The 10B's Signature takes the upgrade fit's coyote with olive and
// dark brown blotches (nato) for the green stripes: selection sig_type10b 887b9841aac1b356 -> 83f10393f53d2535, tank
// type10b's Factory 009bf79d0c845fc0 -> a8103e9faaef602e. Its stock, AUTO and every other row are unchanged.
// Re-pinned 2026-11-03 (269 r16; the owner: "give the kf51 u a better more pertinent camo"): two rows moved. The KF51-U
// (schema-1 kf51b) wears the block livery it showed at Eurosatory 2024 (warm grey, mid grey, lime and charcoal cells) for
// the woodland three-tone, and its 'KF51-U' lettering for the number '52': selection sig_kf51b 1592088bb90a548a ->
// 4617cfd14de22d6d, its Factory e90c78e6284e68f5 -> 77da4c06a87e3a90. Only the KF51-U wears sig_kf51b; its stock, AUTO
// and every other row are unchanged.
const RELEASE_233_SIGNATURES = ['sig_m1a1_abrams_hc', 'sig_m1a1_abrams_fep', 'sig_m60a3'];
const baseline = JSON.parse(readFileSync(new URL('./camoProductionBaseline.json', import.meta.url), 'utf8'));
const now = camoBaselineRows({ specs, policy, materials });

// Saved selections and serialized catalog indices: production's 170 ids keep their exact positions. Only paints that
// joined after GT may follow them (camoPolicy.ts AUTHORED_PAINT_IDS_AFTER_GT).
assert.equal(baseline.ids.length, 170, 'production (deploy 206) lists 170 pattern ids');
assert.deepEqual(now.ids.slice(0, baseline.ids.length), baseline.ids, 'every production index holds the same id');
const RELEASE_265_SIGNATURES = ['sig_ztz99a2_qinglong', 'sig_vt4a1_baihu', 'sig_t72b3_zhuque', 'sig_t72b3m_xuanwu'];
assert.deepEqual(now.ids.slice(baseline.ids.length), ['paint_m6_linebacker', ...RELEASE_233_SIGNATURES, 'paint_type10_dozer', 'paint_christian2',
  'paint_bm_oplot_m', 'paint_bm_oplot_t',
  'paint_challenger3_td', 'paint_challenger3_td_rws', 'paint_ua_t84_oplot_m', 'paint_pt84_sokol', 'paint_pt84_zbik', 'paint_pt84_orzel',
  ...RELEASE_265_SIGNATURES,
  'paint_shot_kal', 'paint_olifant_mk2', 'paint_centurion5_1_aus', 'paint_leo1a5dk1', 'paint_leo2a5dk',
  'paint_challenger1_mk1', 'paint_challenger1_x', 'paint_osorio_p2', 'paint_tamoyo1', 'paint_tamoyo3',
  'paint_x1a2_carcara', 'paint_osorio_p1', 'paint_ee_t3_osorio', 'paint_ee_t4_osorio', 'paint_m41dk1', 'paint_cv9035dk',
  'paint_m41_bw', 'paint_m41_jgsdf', 'paint_leo2a7dk', 'paint_centurion5_2dk', 'paint_type90b', 'paint_type10', 'paint_bmpt_terminator',
  'paint_magach3', 'paint_magach6b', 'paint_magach7c', 'paint_x1_pioneiro',
  'paint_semel', 'paint_olifant_mk1b', 'paint_olifant_mk1', 'paint_olifant_mk1a', 'paint_leopard_as1', 'paint_m113a1_fsv', 'paint_m113a1_mrv',
  'paint_tunguska_m', 'paint_pantsir_s1', 'paint_object292',
  'paint_olifant_mk1b_2', 'sig_bm_oplot_m', 'sig_bm_oplot_t', 'paint_leo1a3dk', 'paint_leo1a5dk',
  'paint_ttd_120', 'paint_ttd_140', 'paint_olifant_mk1b_optimum', 'paint_olifant_mk2_gt9', 'paint_olifant_optimum_2'],
  'only the M6 Linebacker paint, the release-233 Signatures, the Type 10 Kaitaku paint, the Christian II paint, the 262 Oplot paints, both Challenger 3 TD paints, the T-84U 2000 three-tone and the three PT-84 paints (262), then the release-265 Signatures and the Centurion family\'s three paints (Sho\'t Kal, Olifant Mk 2, Mk 5/1), then the Danish coats, the Challenger 1 paints, the Brazilian coats and the Danish and Bundeswehr/JGSDF M41 and CV9035 DK coats (266), then the 267 coats and the original BMPT Terminator\'s three-tone, then the 269 plain-coat pass and the South Africa and Australia lines, then the Tunguska-M\'s and the Pantsir-S1\'s coats (270), then the Object 292\'s Kubinka three-tone (272), then the Olifant Mk 1B\'s repaint (273), then the Oplot-M\'s and Oplot-T\'s Ukrainian Signatures (275), then the Leopard 1 DKs\' own coats (280), then the TTD 120\'s and TTD 140\'s coats (285), append, after GT');
assert.deepEqual(now.catalog.slice(0, baseline.catalog.length), baseline.catalog, 'the garage picker lists production\'s schemes in order');
assert.deepEqual(now.catalog.slice(baseline.catalog.length), ['paint_m6_linebacker', ...RELEASE_233_SIGNATURES, 'paint_type10_dozer', 'paint_christian2',
  'paint_bm_oplot_m', 'paint_bm_oplot_t',
  'paint_challenger3_td', 'paint_challenger3_td_rws', 'paint_ua_t84_oplot_m', 'paint_pt84_sokol', 'paint_pt84_zbik', 'paint_pt84_orzel',
  ...RELEASE_265_SIGNATURES,
  'paint_shot_kal', 'paint_olifant_mk2', 'paint_centurion5_1_aus', 'paint_leo1a5dk1', 'paint_leo2a5dk',
  'paint_challenger1_mk1', 'paint_challenger1_x', 'paint_osorio_p2', 'paint_tamoyo1', 'paint_tamoyo3',
  'paint_x1a2_carcara', 'paint_osorio_p1', 'paint_ee_t3_osorio', 'paint_ee_t4_osorio', 'paint_m41dk1', 'paint_cv9035dk',
  'paint_m41_bw', 'paint_m41_jgsdf', 'paint_leo2a7dk', 'paint_centurion5_2dk', 'paint_type90b', 'paint_type10', 'paint_bmpt_terminator',
  'paint_magach3', 'paint_magach6b', 'paint_magach7c', 'paint_x1_pioneiro',
  'paint_semel', 'paint_olifant_mk1b', 'paint_olifant_mk1', 'paint_olifant_mk1a', 'paint_leopard_as1', 'paint_m113a1_fsv', 'paint_m113a1_mrv',
  'paint_tunguska_m', 'paint_pantsir_s1', 'paint_object292',
  'paint_olifant_mk1b_2', 'sig_bm_oplot_m', 'sig_bm_oplot_t', 'paint_leo1a3dk', 'paint_leo1a5dk',
  'paint_ttd_120', 'paint_ttd_140', 'paint_olifant_mk1b_optimum', 'paint_olifant_mk2_gt9', 'paint_olifant_optimum_2']);

// Every production id, as a saved selection, paints the same scheme (label, preset recipe and the resolved visual on
// ten reference hulls: US, Russian, German, British, Chinese, Korean, IDF, X-series and brand).
const movedSelections = baseline.ids.filter((id) => now.selections[id] !== baseline.selections[id]);
assert.deepEqual(movedSelections, [], 'production selections resolve to production\'s schemes');

// Every tank: the default selection, the Factory/stock scheme, the Factory visual and AUTO on twelve maps.
// The baseline names tanks by their tank id schema 1 spelling (2026-10-13, SSOT 2.19): each row is read through the
// alias layer, so a renamed tank is held to its own production row.
// Tanks added since production have no production row: each is named here and wears its own stock paint (2026-10-21,
// 2facf33e95: the Type 10 (Dozer), its stock coat the Type 10 Kaitaku paint appended after GT; release 262: the
// Challenger 3 TD and its demonstrator three-tone, its field fit and that fit's coat).
// Re-pinned 2026-10-27 (release 262, the owner's approved Oplot rename): two Signature selections moved by their labels
// alone, as the 259 re-pin above: "T-84 Oplot" -> "Object 478DU2" (sig_t84 63f139a8fdd43aa6 -> e6795baf4ad95644) and
// "T-84BM Oplot-M" -> "T-84U Oplot" (sig_ua_t84_oplot_m bc4eee8139a5254c -> c1c0216eb08254c8); presets, visuals and
// every tank row are unchanged.
// Re-pinned 2026-10-27 (release 262, owner via Main: "make the now t84 u oploot look a lot more like a prototype for the
// oplot M and T"): the T-84U is rebuilt as the M/T's 2000 stage in the 2000 Ukrainian service finish (olive with brown
// and black bands, nato). Exactly one row moved: ua_t84_oplot_m's Factory visual (04509d4067f37bf6 -> 6e0c6270ea20f696);
// its stock Signature selection, AUTO and every other row are unchanged.
// Re-pinned 2026-10-28 (release 262, owner: "update the twardy to be beter and based off an actual tnak"): the PT-91A
// Twardy is rebuilt as the serial PT-91, and its Signature takes the Polish Army's green, sand and black (nato) in place
// of the dark stripes. Exactly two rows moved: selection sig_pt91_twardy (915d912d3b53bba7 -> 340718aa1aa386b0) and tank
// pt91_twardy's Factory visual (278844347910ac03 -> 3747fd7810affd87); its stock selection, AUTO and every other row are
// unchanged.
// release 262: the T-84BM Oplot-M and Oplot-T, each in its own stock paint appended after GT
// Release 262: the Christian II and its Danish tri-tone.
// The Centurion family (262, merged on 264c): the Sho't Kal and its 1973 Sinai grey, the Olifant Mk 2 and its SANDF
// coat, the Australian Mk 5/1 and its olive drab; the Centurion Mk 13 and the Mk 5 AVRE wear the Mk 5/2's British
// stock, the Strv 105 the Strv 81's Swedish stock. The PT-84 Orzeł (262) wears its own sand three-tone. Release 266: the
// Danish 1A5 DK-1 and 2A5 DK, each in its own coat; the Osório P.2 and P.1, the Tamoyo 1 and 3 and the X1A2, each in its
// own coat (the P.1's earth-brown and dark-green bands appended last, after the blind critics' second round); the
// fictional EE-T3 and EE-T4 Osório (owner 2026-10-30) in their three-tone and digital woodland, appended after; the
// Danish M41 DK-1 and CV9035 DK and the Bundeswehr and JGSDF M41s, each in its own coat. Release 267: the original BMPT
// Terminator in its Engineering Technologies 2012 three-tone desert.
const ADDED_SINCE_PRODUCTION = ['type10_dozer', 'christian2', 'challenger3_td', 'challenger3_td_rws', 'shot_kal', 'olifant_mk2',
  'centurion5_1_aus', 'pt84_orzel', 'leo1a5dk1', 'leo2a5dk', 'osorio_p2', 'tamoyo1', 'tamoyo3', 'x1a2_carcara', 'osorio_p1',
  'ee_t3_osorio', 'ee_t4_osorio', 'm41dk1', 'cv9035dk', 'm41_bw', 'm41_jgsdf', 'leo2a7dk', 'centurion5_2dk', 'type90b', 'bmpt_terminator',
  // release 269, the plain-coat pass (owner 2026-11-03: "any tank without a proper camo need a proper camoo"): the three
  // Magachs off the Merkava 2D's plain service grey and the X1 Pioneiro off its spec's plain coat, each in its own paint
  'magach3', 'magach6b', 'magach7c', 'x1_pioneiro',
  // release 269: the South Africa line in its coats (the Semel's, the Mk 1's and the Mk 1A's; the TTD wears the Mk 1B's
  // 269 coat below, the Mk 1B its 272 repaint after these lists)
  'semel', 'olifant_mk1', 'olifant_mk1a',
  // release 269: the Leopard AS1 in the Australian disruptive three-tone (the rest of the line wears it below), the M113A1
  // FSV and MRV each in its own RAAC field coat (owner 2026-11-03: no plain coats)
  'leopard_as1', 'm113a1_fsv', 'm113a1_mrv',
  // release 270: the Tunguska-M and the Pantsir-S1 each in its own Russian coat (owner 2026-11-05: "tunguska and
  // pantsir need camos")
  'tunguska_m', 'pantsir_s1',
  // release 280 (Kevin 2026-12-01: "keep todays camo as a unique camo"): the Leopard 1A3 DK's banded olive drab and the
  // 1A5 DK's 1990s three-tone, each its own named paint by the owner's call (camoPolicy.ts OWNER_OWN_PAINT_TANK_IDS)
  'leo1a3dk', 'leo1a5dk',
  // release 285 (south-africa-modern-285): the TTD 120's late-1990s bush pattern and the TTD 140's dry-season disruptive
  'ttd_120', 'ttd_140',
  // release 285 (Kevin 2026-12-14: "add the olifant mk 1b optimum"): the Optimum in its own SANDF three colours
  'olifant_mk1b_optimum',
  // south-africa-gt9-285 (Kevin 2026-12-14: "Mk 2 GT-9"): the GT-9 in its own woodland on stone
  'olifant_mk2_gt9',
  // (Kevin 2026-12-15: "a tier X version of the optimum") the Optimum 2 in its own paint
  'olifant_optimum_2',
  // (release 272 put the Object 292 here in its own Kubinka three-tone; 275 repaints it, ADDED_IN_REPAINT below)
];
// Release 267: the Danish Leopard 2A7 DK in its own coat under the Barracuda cover and the Centurion Mk 5/2 DK in its
// 1980s three-tone, appended after 266's; then the Japan line's Type 90 (B) in its JGSDF two-tone;
// then the original BMPT Terminator in its Engineering Technologies 2012 three-tone desert.
// Release 266: the US M41A3 and the T49 wear the US Factory coat (the owner's 2026-10-22 rule for plain coats).
// Release 268: the Flakpanzer Gepard 1A2 wears Germany's Factory coat with the Leopard 1A5 whose hull it rides.
// Release 269: the Type 87 wears Japan's Factory coat with the Type 74 and the Type 90, the Lvkv 9040 Sweden's with the CV90.
const ADDED_IN_NATION_COAT = { m41a3: 'service_usa_desert', t49: 'service_usa_desert', t95: 'service_usa_desert', ua_cv9040c: 'service_ua_m2a3_bradley',
  gepard_1a2: 'service_leo2a6m', type87_aw: 'service_type10', lvkv9040: 'service_strv122',
  // 274: the Strv 103E and Strv 152 concepts wear Sweden's Factory coat with the Strv 122
  strv103e: 'service_strv122', strv152: 'service_strv122',
  // Release 269: the M163 VADS wears the US Factory coat, the desert tan of the owner's photograph (no new paint)
  m163_vads: 'service_usa_desert',
  // 269: the 152 mm line: the Object 195 and the T-14 152 in the T-14's Russian service digital (272: the Object 292 has
  // its own paint, above; the Molot wears the Pantsir-S1's, below)
  object195: 'service_t90m', t14_152: 'service_t90m',
  // polish-trio-281: the heavy cast Polish concept wears Poland's Factory coat with the Husarz and Wilk
  t80u_irbis: 'service_pl01', t72b3m_szabla: 'service_pl01',
  t72b3_baszta: 'service_pl01',
  // redback-uk-285: the AS21 Redback CT40 wears the UK Factory coat with the Challenger 3 (no new paint)
  redback_uk_40: 'service_challenger_3',
  // russia-ifv-285: the T-15 Armata wears the Russian service digital with the T-14 and the Kurganets-25 (no new paint)
  t15_armata: 'service_t90m' };
// (266: the Ukrainian CV9040C wears Ukraine's Bradley service coat, the national Factory coat for its IFVs)
// Added since production in a donor's coat: the tank's stock is its donor's (release 262: the T-55A wears the T-62
// obr. 1975's Soviet stock; the true T-64s wear their kept siblings' coats, the T-64BV the T-64BV1's, the T-64B1V mod.
// 2022 and the T-64BM1M the mod. 2017's Signature; the PT-64 Tur the Zubr's Polish three-tone).
// 263 (integrator): the Challenger 1 Mk 1 and the FV4030/5 and FV4030/6 wear the Mk 2's stock coat (266: the BAOR two-tone), the ZTZ-20 and its prototype
// the ZTZ-100's Signature (vickers-cr1-262 and ztz20-262 did not list them here). Release 265: the Leopard 1A2A1 wears
// the Leopard 1A5's three-tone.
const ADDED_IN_DONOR_COAT = { t55a: 't62_1975', t64bv: 't64bv1', t64b1v_2022: 't64bv_donbas', t64bm1m: 't64bv_donbas', pt64_tur: 't72b3_zubr',
  challenger1_mk1: 'challenger1_mk2', challenger_x: 'challenger1_mk2',
  challenger_x_sleek: 'challenger1_mk2', ztz20: 'ztz100', ztz20_prototype: 'ztz100',
  centurion13: 'centurion5_2', centurion5_avre: 'centurion5_2', strv105: 'strv81', leo1a2a1: 'leo1a5',
  // release 268: the M3A2 Bradley wears the M2A2's stock coat (its M2A2 spec's visual)
  m3a2_bradley: 'm2a2_bradley',
  // 274: the netted 103B is the 103B's twin in its coat
  strv103b_net: 'strv103b',
  // release 285 (Kevin 2026-12-14: "make the old mk1 and 1a into other tanks to keep the models"; Main: shared coats
  // through the stock map, no catalog index moves): the round-turret twins in the Mk 1's and Mk 1A's stock paints
  skokiaan: 'olifant_mk1', olifant_mk1a_cast: 'olifant_mk1a' };
// Added since production and repainted under a new paint id, the old id keeping its recipe for the hulls and saved
// selections still wearing it (273: the Olifant Mk 1B in the SANDF's 1994 three-colour; the TTD keeps paint_olifant_mk1b).
// release 275 (Kevin 2026-11-22: "russian woodland type camo suits obj 292 much better too"): the Object 292 in the shared
// Russian Woodland (the T-80U Bars-M family's), its 272 Kubinka three-tone kept in the catalog and as its Factory coat
const ADDED_IN_REPAINT = { olifant_mk1b: 'paint_olifant_mk1b_2', object292: 'paint_ru_t80u_modern' };
// Added since production in a Signature of its own, appended after the earlier ids (release 265: the Longwei family).
// Release 275 (Kevin 2026-11-21): the T-84BM Oplot-M and Oplot-T, added in their own 262 paints (still selectable, above),
// stock in Ukrainian-coloured Signatures of their own.
const ADDED_WITH_SIGNATURE = ['ztz99a2_qinglong', 'vt4a1_baihu', 't72b3_zhuque', 't72b3m_xuanwu', 'bm_oplot_m', 'bm_oplot_t'];
// release 262: the fourth batch's Leopard 2A3 wears the 2A3 OTCO's coat (it carries that build's paint and combat data)
const ADDED_WEARING_PRODUCTION_PAINT = { leo2a3_b4: 'leo2a3' };
// Added since production in an existing coat, each named with the stock it wears (release 266: the M48A3 the A5's
// summer, the Magach 3 the IDF service coat, the German M48s the Bundeswehr's; release 262: the PT-84 Sokół in Poland's
// factory PL-01 digital, the Żbik in the urban block grey).
// (269: the Magachs left the IDF service coat for paints of their own, above)
const ADDED_IN_EXISTING_COAT = { m48a3_patton: 'summer', m48a2ga2: 'service_leo2a6m',
  m48_super: 'service_leo2a6m', pt84_sokol: 'service_pl01', pt84_zbik: 'urbanblock',
  // release 268: the twin-cannon air defence: the PGZ-95 in the Type 59's PLA green-and-sand Signature, the PGZ-09 in the
  // ZTZ-100's PLA digital woodland (no new paint, no index moves; the Russian pair wear their own coats since 270, above)
  pgz95: 'sig_type59', pgz09: 'sig_ztz100_x',
  // release 269: the TTD in the Mk 1B's 1990s three-tone
  ttd: 'paint_olifant_mk1b',
  // release 270: both Marksmen in the CV90 Mk IV's Swedish splinter woodland (Finland's three-tone's closest coat), the K30
  // Biho in the K2's ROK woodland, the PZA Loara in the PT-91 Twardy's Polish green, sand and black (no new paint)
  marksman_t55: 'paint_cv90_mkiv', itpsv_leopard2: 'paint_cv90_mkiv', k30_biho: 'sig_k2', pza_loara: 'sig_pt91_twardy',
  // release 269: the M113AS4, both Abrams and the Redback in the Leopard AS1's disruptive three-tone
  m113as4: 'paint_leopard_as1',
  m1a1_aim_sa_aus: 'paint_leopard_as1', m1a2_sepv3_aus: 'paint_leopard_as1', redback: 'paint_leopard_as1',
  // release 269: the US M113A3 in the MERDC woodland
  m113a3: 'merdc',
  // release 272: the Molot in the Pantsir-S1's Russian three-colour blotch, its era's Soviet and Russian Army coat (owner
  // 2026-11-11: "give the molot and obj 292 actual camos"; no new paint)
  object477_molot: 'paint_pantsir_s1' };
// Release 274 (the owner 2026-11-20: "remove the stc 1"): the STC-1 (schema-1 type90, type90_kyumaru since 253) is
// retired into the STC-2 (tankIdAliases.ts schema 4, a merge), so its production row has no tank of its own; its id now
// reads as the STC-2, which keeps its own row. Its Signature sig_type90 stays a production paint, worn by no tank.
const RETIRED_SINCE_PRODUCTION = ['type90'];
assert.equal(resolveTankId('type90'), 'type90a', 'the STC-1 resolves to the STC-2');
assert.equal(Object.keys(now.tanks).length, Object.keys(baseline.tanks).length - RETIRED_SINCE_PRODUCTION.length + ADDED_SINCE_PRODUCTION.length
  + Object.keys(ADDED_IN_DONOR_COAT).length + ADDED_WITH_SIGNATURE.length + Object.keys(ADDED_IN_EXISTING_COAT).length
  + Object.keys(ADDED_WEARING_PRODUCTION_PAINT).length + Object.keys(ADDED_IN_NATION_COAT).length
  + Object.keys(ADDED_IN_REPAINT).length,
  'the same fleet, plus the tanks added since');
for (const id of ADDED_WITH_SIGNATURE) assert.equal(now.tanks[id]?.stock, `sig_${id}`, `${id} wears its own Signature`);
for (const [id, coat] of Object.entries(ADDED_IN_NATION_COAT)) assert.equal(now.tanks[id]?.stock, coat, `${id} wears ${coat}`);
for (const id of ADDED_SINCE_PRODUCTION) assert.equal(now.tanks[id]?.stock, `paint_${id}`, `${id} wears its own stock paint`);
for (const [id, donor] of Object.entries(ADDED_IN_DONOR_COAT)) assert.equal(now.tanks[id]?.stock, now.tanks[donor]?.stock, `${id} wears ${donor}'s stock`);
for (const [id, stock] of Object.entries(ADDED_IN_EXISTING_COAT)) assert.equal(now.tanks[id]?.stock, stock, `${id} wears ${stock}`);
for (const [id, stock] of Object.entries(ADDED_IN_REPAINT)) assert.equal(now.tanks[id]?.stock, stock, `${id} wears its repaint ${stock}`);
for (const [id, donor] of Object.entries(ADDED_WEARING_PRODUCTION_PAINT)) {
  // its own factory coat (its number) and its own per-id map picks; the stock and the selection are the donor's
  assert.deepEqual([now.tanks[id]?.selection, now.tanks[id]?.stock], [now.tanks[donor].selection, now.tanks[donor].stock],
    `${id} wears ${donor}'s production camouflage`);
}
const nowTank = (id) => now.tanks[resolveTankId(id, baseline.tankIdSchema)];
const movedTanks = Object.keys(baseline.tanks).filter((id) => !RETIRED_SINCE_PRODUCTION.includes(id)).filter((id) => JSON.stringify(nowTank(id)) !== JSON.stringify(baseline.tanks[id]));
assert.deepEqual(movedTanks, [], 'every tank\'s default camouflage is production\'s');

console.log(`camoCatalogProductionIndices.selftest: ${baseline.ids.length}/${baseline.ids.length} production ids at their `
  + `indices with the same schemes; ${Object.keys(baseline.tanks).length - RETIRED_SINCE_PRODUCTION.length}/${Object.keys(baseline.tanks).length - RETIRED_SINCE_PRODUCTION.length} tanks' `
  + 'selection, stock, Factory visual and AUTO equal production (afc5018e9)');
