// Import-free ownership manifest for the demand-loaded procedural builders.
// It is deliberately plain data so asking which chunk owns a tank never
// downloads or evaluates that chunk.
export const FLEET_GROUP_IDS = Object.freeze({
  nationalModernization: Object.freeze(["t72b3_zhuque", "t72b3m_xuanwu", "t72b3m_hetman_ii", "t72b3_zubr_ii", "t80u_zoria", "t72b3m_hetman", "t72b3_sich", "t80u_husarz", "t72b3m_wilk", "t80u_irbis", "t72b3m_szabla", "t72b3_baszta", "t72b3_zubr", "t80u_yun", "t72b3m_kunlun", "t72b3_qilin", "t80u_bars_m", "t72b3m_bulat_m", "t72b3_bastion_m"]),
  sinoSovietConcepts: Object.freeze(['type96_72_long','type96_80_feng','type96_72m_lei']),
  t72Rys: Object.freeze(['t72_rys']),
  m6Linebacker: Object.freeze(['m6_linebacker']),
  m3a2Bradley: Object.freeze(['m3a2_bradley']),
  marder2: Object.freeze(['marder2']),
  amx10p: Object.freeze(['amx10p', 'amx10p_25']),
  dardo: Object.freeze(['dardo']),
  lrmvLynx: Object.freeze(['lrmv_lynx']),
  borsuk: Object.freeze(['borsuk']),
  pumaS1SourceX: Object.freeze(['puma_s1']),
  cv9040CSourceX: Object.freeze(['cv9040c', 'ua_cv9040c']),
  type89SourceX: Object.freeze(['type89']),
  griffinViper: Object.freeze(['griffin_viper']),
  tos1aTagil: Object.freeze(['tos1a_tagil']),
  aresApcX: Object.freeze(['ares_apc']),
  // 264: the Leopard 2A6 UA is the source-measured 2A6 with its field kit (profiles/leopardA6Ua.ts)
  leopardA6X: Object.freeze(['leo2a6', 'leo2a6_ua']),
  k1a1X: Object.freeze(['k1a1']),
  amx30X: Object.freeze(['amx30b']),
  t62mv1X: Object.freeze(['t62mv1']),
  t72b1987X: Object.freeze(['t72b_1987']),
  t80uX: Object.freeze(['t80u']),
  t72b3X: Object.freeze(['t72b3']),
  jagdpanzerE100X: Object.freeze(['jpz_e100']),
  type10X: Object.freeze(['type10']),
  type90X: Object.freeze(['type90']),
  christian2: Object.freeze(['christian2']),
  leopard2a3B4: Object.freeze(['leo2a3_b4', 'leo2a2', 'leo2a3']),
  leopard2a4Family: Object.freeze(['leo2a4', 'leo2a4_v', 'leo2a4m', 'leo2a4m_can', 'leo2a4_otco', 'leo2_improved', 'strv121']),
  denmark: Object.freeze(['leo1a3dk', 'leo1a5dk', 'leo1a5dk1', 'leo2a5dk', 'leo2a7dk', 'centurion5_2dk', 'cv9035dk']),
  brazil: Object.freeze(['x1_pioneiro', 'x1a2_carcara', 'tamoyo1', 'tamoyo3', 'osorio_p1', 'osorio_p2', 'ee_t3_osorio',
    'ee_t4_osorio']),
  // 269: the South African line's own builds (its Centurions are in the uk group)
  southAfrica: Object.freeze(['ttd', 'ttd_120', 'ttd_140']),
  // 269: the Australian line's own builds
  australia: Object.freeze(['m113a1_fsv', 'm113a1_mrv', 'm113as4', 'leopard_as1', 'redback', 'm1a1_aim_sa_aus', 'm1a2_sepv3_aus', 'm113a3',
    // 285: the UK offer's Redback CT40 in its donor's builder chunk, as the Ukrainian CV9040C is in cv9040CSourceX
    'redback_uk_40']),
  m41: Object.freeze(['m41a3', 'm41_bw', 'm41_jgsdf', 'm41dk1', 't49']),
  t95: Object.freeze(['t95']),
  amx40X: Object.freeze(['amx40']),
  arieteX: Object.freeze(['c1_ariete', 'c2_ariete']),
  strv122X: Object.freeze(['strv122']),
  t72b3mX: Object.freeze(['t72b3m_2016']),
  challenger1X: Object.freeze(['challenger1_mk3']),
  t72buX: Object.freeze(['t72bu']),
  // release 268b: the Mk 3 on the Mk 5 X's castings (chieftainMk3X.ts), the Mk 9 on the Mk 10 X's (chieftainMk9X.ts)
  chieftain5X: Object.freeze(['chieftain5', 'chieftain3']),
  t90AwX: Object.freeze(['t90']),
  t90BurlakX: Object.freeze(['t90a_burlak']),
  t90msX: Object.freeze(['t90ms_tagil']),
  leclercX: Object.freeze(['leclerc_xlr']),
  leclercClassicX: Object.freeze(['amx56']),
  chieftain10X: Object.freeze(['chieftain_mk10', 'chieftain_mk9']),
  leopardX: Object.freeze(['leo2a7v', 'leo2a6m', 'leo2a5m', 'leo2a5']),
  t90X: Object.freeze(['t90a', 't90a_vladimir', 't90m', 't90sm']),
  merkavaX: Object.freeze([
    'merkava4', 'merkava3d', 'merkava4_trophy', 'merkava4_barak', 'namer_ifv',
  ]),
  k2X: Object.freeze(['k2_black_panther']),
  kf51X: Object.freeze(['kf51_panther']),
  t14X: Object.freeze(['t14_armata']),
  // release 269: the Russian 152 mm line (profiles/russia152.ts)
  russia152: Object.freeze(['object292', 'object477_molot', 'object195', 't14_152']),
  kurganetsX: Object.freeze(['kurganets25']),
  // 285: the T-15 Armata on its Kinzhal 57 mm module (profiles/t15X.ts, profiles/kinzhal.ts)
  t15X: Object.freeze(['t15_armata']),
  fv510MilanX: Object.freeze(['warrior_tes_h']),
  griffin50X: Object.freeze(['griffin50mm']),
  ajaxX: Object.freeze(['ajax']),
  aft10X: Object.freeze(['aft10']),
  bmp3mDragun125X: Object.freeze(['bmp3m_dragun125']),
  k21X: Object.freeze(['k21']),
  type96bX: Object.freeze(['type96b']),
  kf41LynxSourceX: Object.freeze(['kf41_lynx']),
  cv90MkivSourceX: Object.freeze(['cv90_mk4']),
  cv90105TmlSourceX: Object.freeze(['cv90105_tml']),
  sabraMk2SourceX: Object.freeze(['sabra_mk2']),
  modern2: Object.freeze(['mbt70', 'object148_proto', 'ztz85_iii', 'ztz99_longwei', 'ztz99a', 'ztz99a2', 'vt4a1', 'type59', 'type100', 'ztz100', 'ztz100_prototype', 'ztz20', 'ztz20_prototype', 'object695', 'ztz99a2_qinglong', 'vt4a1_baihu']),
  franceCore: Object.freeze(['amx40_proto']),
  xk2: Object.freeze(['xk2_black_panther']),
  modern3Core: Object.freeze(['k1e1', 'm2a2_bradley', 'bmp2', 'hayate_ifv']),
  // These visual profiles used to be imported by every garage boot even when
  // no matching vehicle was visible. Keep their ownership in the same
  // import-free manifest as the larger authored families.
  misc: Object.freeze([
    'leclerc_s2', 'leclerc_sxxi', 'leclerc_s1', 't80uk',
    'type74', 'amx30', 'amx30b2',
  ]),
  uk: Object.freeze([
    'vickers_mk1', 'centurion3', 'centurion5_2', 'shot_kal', 'centurion13', 'olifant_mk2', 'centurion5_avre', 'centurion5_1_aus',
    'semel', 'olifant_mk1', 'olifant_mk1a', 'olifant_mk1b', 'olifant_mk1b_optimum', 'skokiaan', 'olifant_mk1a_cast',
    'olifant_mk2_gt9', 'olifant_optimum_2',
    'fv510', 'fv510_milan',
  ]),
  challenger: Object.freeze([
    'challenger1_mk1', 'challenger1_mk2', 'challenger_x', 'challenger_x_sleek', 'fv4034', 'challenger2', 'challenger2e', 'ua_challenger2', 'challenger3_proto',
    'challenger3', 'challenger3_td', 'challenger3_td_rws',
  ]),
  leopard: Object.freeze([
    'leopard2_proto', 'leo2_revolution_proto', 'leo2_revolution', 'kf51_evo', 'kf51_u', 'leo1a5', 'leo1a2a1',
  ]),
  italy: Object.freeze(['c1_ariete_preserie', 'c1_ariete_proto_serie1', 'c2_ariete_proto', 'carro45t']),
  sweden: Object.freeze([
    'udes03', 'strv103b', 'strv103a', 'strv103b_net', 'strv103e', 'strv152', 'strv81', 'strv105', 'cv90', 'cv90_mk4_concept',
  ]),
  sovietHeavy: Object.freeze(['kv2']),
  t90_1992: Object.freeze([
    't90a_2004', 't90_1992',
    't90ms_2011', 't90a_burlak_proto', 'pt91m', 't90sm_2013', 't90a_2006', 't90am', 't90m_proryv',
  ]),
  russia: Object.freeze(['t55a', 't62_1975', 't64bv1', 't64bv']),
  t72: Object.freeze(['t72b3m_2022', 't72bu_1989']),
  t80: Object.freeze(['t80', 't80b', 't80bv', 't84']),
  ukraine: Object.freeze([
    't64bv_donbas', 'ua_t80bv', 't80u_kursk', 't84bm_oplot_m', 'ua_m1a1', 'bm_oplot_m', 'bm_oplot_t', 't64bm1m', 't64b1v_2022',
    'pt84_orzel', 'pt84_sokol', 'pt84_zbik',
  ]),
  poland: Object.freeze(['t72m1_jaguar', 'pt91a_twardy', 'pl01', 'pl01_105', 'pt64_tur']),
  abramsSourceX: Object.freeze(['m1a2_abrams', 'm1a2_abrams_tusk', 'm1a2_abrams_sepv2', 'm1a2_abrams_sepv3', 'ua_m1a2_abrams']),
  abrams: Object.freeze([
    'm1a1_abrams_hc', 'm1a1', 'm1a1ha', 'm1a1_abrams_sa', 'm1a1_abrams_aim',
    'm1a1_abrams_fep', 'm1a3', 'abramsx',
  ]),
  patton: Object.freeze([
    'm46_patton', 'm47_patton', 'm48a5_patton', 'm60a2',
    'm60a1', 'm60a3', 'm48a3_patton', 'magach3', 'm48a2ga2', 'm48_super', 'magach6b', 'magach7c',
  ]),
  merkava: Object.freeze([
    'merkava1b', 'merkava2b', 'merkava2d', 'merkava3c',
    'merkava3_baz', 'merkava4b',
  ]),
  afv: Object.freeze([
    'bmp3_rok', 'ua_m2a3_bradley',
    'bmpt_terminator2', 'bwp1', 'marder1a3', 'm3a3_bradley', 'spz_puma', 'spz_wotan',
    'raiju_ifv',
    'bmp3', 'upior', 'bmpt_t90', 'bmpt_terminator',
  ]),
  korea: Object.freeze(['k2b']),
  japan: Object.freeze(['stb1', 'type90a', 'type10b', 'type10_tk_x', 'type10_dozer', 'type90b']),
  sheridan: Object.freeze(['m551_sheridan', 'm551a1_tts']),
  // 268: the twin-cannon air-defence round, three self-contained groups (the TOS-1A's pattern)
  gm352AirDefense: Object.freeze(['tunguska_m', 'pantsir_s1']),
  gepard: Object.freeze(['gepard_1a2']),
  chineseAirDefense: Object.freeze(['pgz95', 'pgz09']),
  // 269: the second air-defence round, one self-contained group per base vehicle (the 268 round's pattern); the two
  // Marksmen share one turret module on two hulls
  type87: Object.freeze(['type87_aw']),
  marksman: Object.freeze(['marksman_t55', 'itpsv_leopard2']),
  lvkv9040: Object.freeze(['lvkv9040']),
  k30Biho: Object.freeze(['k30_biho']),
  loara: Object.freeze(['pza_loara']),
  // 269: the M163 VADS, its Vulcan turret on the M113 builder's M741 hull
  m163: Object.freeze(['m163_vads']),
} as const);

export type FleetGroup = keyof typeof FLEET_GROUP_IDS;

/** A tank's fleet group by its id. No prototype (improve-271, plan 039): an id spelled like an Object member
 *  ("constructor", "toString") finds no group in any reader, rather than a function. */
export const FLEET_GROUP_BY_ID: Readonly<Record<string, FleetGroup>> = Object.freeze(Object.assign(
  Object.create(null) as Record<string, FleetGroup>,
  Object.fromEntries(
    (Object.entries(FLEET_GROUP_IDS) as [FleetGroup, readonly string[]][])
      .flatMap(([group, ids]) => ids.map((id) => [id, group])),
  ),
));
