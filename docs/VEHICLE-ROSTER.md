# Complete vehicle roster

> Generated from `TANK_SPECS` by `npm run tank:roster`. Do not maintain a second hand-written roster.

Claude of Tanks currently retains **325 saved vehicle records**: **325 production-visible**, **0 local development models**, and **0 non-playable reference placeholders**. Production carousels, matchmaking, the Tank Gallery, and Scene Studio use the production projection.

To inspect every playable saved model locally, copy `.env.example` to `.env.local` and run the Vite development server. The `VITE_COT_DEV_FLEET_KEY` switch is accepted only when Vite reports `DEV=true`; it is ignored by production builds. Development-only entries display a blue `DEV` tag in vehicle pickers. `REF` records remain report-only because they are generic community placeholders, not first-party playable models.

| # | Status | Stable ID | Vehicle | Nation | Tier | Era | Roster reason |
| ---: | :---: | --- | --- | --- | :---: | --- | --- |
| 1 | PROD | `t55a` | T-55A | USSR/Russia | I | Cold War | Production |
| 2 | PROD | `t62_1975` | T-62 obr. 1975 | USSR/Russia | I | Cold War | Production |
| 3 | PROD | `t64bv1` | T-64BV1 | USSR/Russia | III | Cold War | Production |
| 4 | PROD | `t64bv` | T-64BV | USSR/Russia | III | Cold War | Production |
| 5 | PROD | `t72b3m_2022` | T-72B3M obr. 2022 | Russia | VI | Modern | Production |
| 6 | PROD | `t72bu_1989` | T-72BU obr. 1989 | USSR/Russia | III | Cold War | Production |
| 7 | PROD | `pt91m` | PT-91M Pendekar | Poland | IV | Modern | Production |
| 8 | PROD | `t80` | T-80 | USSR/Russia | III | Cold War | Production |
| 9 | PROD | `t80b` | T-80B | USSR/Russia | IV | Cold War | Production |
| 10 | PROD | `t80bv` | T-80BV | USSR/Russia | IV | Cold War | Production |
| 11 | PROD | `t80uk` | T-80UK | USSR/Russia | VI | Cold War | Production |
| 12 | PROD | `t84` | Object 478DU2 | Ukraine | VI | Modern | Production |
| 13 | PROD | `t90_1992` | T-90 obr. 1992 | USSR/Russia | VII | Modern | Production |
| 14 | PROD | `t90a_2004` | T-90A obr. 2004 | Russia | IX | Modern | Production |
| 15 | PROD | `t90a_2006` | T-90A obr. 2006 | Russia | IX | Modern | Production |
| 16 | PROD | `t90a_burlak_proto` | T-90A Burlak Prototype | USSR/Russia | IX | Modern | Production |
| 17 | PROD | `t90sm_2013` | T-90SM obr. 2013 | Russia | IX | Modern | Production |
| 18 | PROD | `t90am` | T-90AM | Russia | IX | Modern | Production |
| 19 | PROD | `t90ms_2011` | T-90MS obr. 2011 | USSR/Russia | IX | Modern | Production |
| 20 | PROD | `t90m_proryv` | T-90AM II | Russia | X | Modern | Production |
| 21 | PROD | `m1a1` | M1A1 Abrams | USA | VIII | Cold War | Production |
| 22 | PROD | `m1a1ha` | M1A1 Abrams HA | USA | VIII | Cold War | Production |
| 23 | PROD | `m1a1_abrams_hc` | M1A1 Abrams HC | USA | VIII | Modern | Production |
| 24 | PROD | `m1a1_abrams_sa` | M1A1 Abrams SA | USA | VIII | Modern | Production |
| 25 | PROD | `m1a1_abrams_aim` | M1A1 Abrams AIM | USA | VIII | Modern | Production |
| 26 | PROD | `m1a1_abrams_fep` | M1A1 Abrams FEP | USA | VIII | Modern | Production |
| 27 | PROD | `m1a3` | M1E3 Abrams | USA | X | Next Generation | Production |
| 28 | PROD | `abramsx` | AbramsX | USA | X | Next Generation | Production |
| 29 | PROD | `strv81` | Stridsvagn 81 | Sweden | II | Cold War | Production |
| 30 | PROD | `udes03` | UDES 03 | Sweden | I | Cold War | Production |
| 31 | PROD | `strv103a` | Stridsvagn 103A | Sweden | II | Cold War | Production |
| 32 | PROD | `strv103b` | Stridsvagn 103B | Sweden | II | Cold War | Production |
| 33 | PROD | `strv103b_net` | Stridsvagn 103B (Netted) | Sweden | II | Cold War | Production |
| 34 | PROD | `strv103e` | Stridsvagn 103E | Sweden | X | Modern | Production |
| 35 | PROD | `strv152` | Stridsvagn 152 | Sweden | X | Modern | Production |
| 36 | PROD | `strv105` | Strv 105 | Sweden | III | Cold War | Production |
| 37 | PROD | `cv90` | CV90 | Sweden | IV | Modern | Production |
| 38 | PROD | `cv9040c` | CV9040C | Sweden | IV | Modern | Production |
| 39 | PROD | `cv90105_tml` | CV90105 TML | Sweden | II | Modern | Production |
| 40 | PROD | `strv121` | Stridsvagn 121 | Sweden | X | Modern | Production |
| 41 | PROD | `cv90_mk4_concept` | CV90 Mk 4 Concept | Sweden | VII | Modern | Production |
| 42 | PROD | `cv90_mk4` | CV90 Mk 4 | Sweden | VII | Modern | Production |
| 43 | PROD | `kv2` | KV-2 | USSR | I | World War II | Production |
| 44 | PROD | `chieftain3` | Chieftain Mk 3 | UK | II | Cold War | Production |
| 45 | PROD | `chieftain_mk9` | Chieftain Mk 9 | UK | IV | Cold War | Production |
| 46 | PROD | `challenger1_mk1` | Challenger 1 Mk 1 | UK | VIII | Cold War | Production |
| 47 | PROD | `challenger1_mk2` | Challenger 1 Mk 2 | UK | VIII | Cold War | Production |
| 48 | PROD | `challenger_x` | FV4030/5 | UK | VIII | Cold War | Production |
| 49 | PROD | `challenger_x_sleek` | FV4030/6 | UK | VII | Cold War | Production |
| 50 | PROD | `fv4034` | FV4034 | UK | IV | Cold War | Production |
| 51 | PROD | `challenger2` | Challenger 2 | UK | IX | Modern | Production |
| 52 | PROD | `challenger2e` | Challenger 2E | UK | IX | Modern | Production |
| 53 | PROD | `ua_challenger2` | Challenger 2 (Ukraine) | Ukraine | IX | Modern | Production |
| 54 | PROD | `challenger3_td` | Challenger 3 TD | UK | X | Modern | Production |
| 55 | PROD | `challenger3_td_rws` | Challenger 3 TD (RWS) | UK | X | Modern | Production |
| 56 | PROD | `challenger3_proto` | Challenger 3 Prototype | UK | VIII | Modern | Production |
| 57 | PROD | `challenger3` | Challenger 3 | UK | X | Modern | Production |
| 58 | PROD | `xk2_black_panther` | XK2 Black Panther | South Korea | VI | Modern | Production |
| 59 | PROD | `k1e1` | K1E1 | South Korea | IV | Modern | Production |
| 60 | PROD | `stb1` | STB-1 | Japan | I | Cold War | Production |
| 61 | PROD | `type74` | Type 74 | Japan | I | Cold War | Production |
| 62 | PROD | `type90a` | STC-2 | Japan | VIII | Cold War | Production |
| 63 | PROD | `type90b` | Type 90 (B) | Japan | VIII | Modern | Production |
| 64 | PROD | `type10_tk_x` | Type 10 (TK-X) | Japan | IX | Modern | Production |
| 65 | PROD | `type10_dozer` | Type 10 Kaitaku | Japan | X | Modern | Production |
| 66 | PROD | `type10b` | Type 10B | Japan | IX | Modern | Production |
| 67 | PROD | `m2a2_bradley` | M2A2 Bradley | USA | II | Cold War | Production |
| 68 | PROD | `bmp2` | BMP-2 | USSR | I | Cold War | Production |
| 69 | PROD | `spz_puma` | Schützenpanzer Puma | Germany | IV | Modern | Production |
| 70 | PROD | `spz_wotan` | SPz Wotan | Germany | VI | Modern | Production |
| 71 | PROD | `raiju_ifv` | Raijū IFV | Japan | X | Next Generation | Production |
| 72 | PROD | `hayate_ifv` | Hayate IFV | Japan | II | Cold War | Production |
| 73 | PROD | `dardo` | Dardo | Italy | IV | Modern | Production |
| 74 | PROD | `lrmv_lynx` | LRMV Lynx | Italy | V | Modern | Production |
| 75 | PROD | `carro45t` | Carro 45t | Italy | II | Cold War | Production |
| 76 | PROD | `c1_ariete_preserie` | C1 Ariete Preserie | Italy | IV | Modern | Production |
| 77 | PROD | `c1_ariete_proto_serie1` | C1 Ariete Prototype (Serie 1) | Italy | VI | Modern | Production |
| 78 | PROD | `c2_ariete_proto` | C2 Ariete Prototype | Italy | VII | Modern | Production |
| 79 | PROD | `c1_ariete` | C1 Ariete | Italy | VI | Modern | Production |
| 80 | PROD | `c2_ariete` | C2 Ariete | Italy | VII | Modern | Production |
| 81 | PROD | `amx40_proto` | AMX-40 Prototype | France | III | Cold War | Production |
| 82 | PROD | `leo1a5` | Leopard 1A5 | Germany | I | Cold War | Production |
| 83 | PROD | `leopard2_proto` | Leopard 2 Prototype | Germany | III | Cold War | Production |
| 84 | PROD | `leo2a2` | Leopard 2A2 | Germany | III | Cold War | Production |
| 85 | PROD | `leo2a3` | Leopard 2A3 OTCO | Germany | IV | Modern | Production |
| 86 | PROD | `leo2a3_b4` | Leopard 2A3 | Germany | IV | Modern | Production |
| 87 | PROD | `leo2a4m_can` | Leopard 2A4M CAN | Germany | VIII | Modern | Production |
| 88 | PROD | `leo2a4_v` | Leopard 2A4 V | Germany | VIII | Modern | Production |
| 89 | PROD | `leo2a4m` | Leopard 2A4M | Germany | VIII | Modern | Production |
| 90 | PROD | `leo2a4` | Leopard 2A4 | Germany | VIII | Modern | Production |
| 91 | PROD | `leo2a4_otco` | Leopard 2A4 OTCO | Germany | VIII | Modern | Production |
| 92 | PROD | `leo2_revolution_proto` | Leopard 2 Revolution Proto | Germany | VIII | Modern | Production |
| 93 | PROD | `leo2_revolution` | Leopard 2 Revolution | Germany | VIII | Modern | Production |
| 94 | PROD | `leo2_improved` | Leopard 2 Improved | Germany | VIII | Modern | Production |
| 95 | PROD | `leclerc_s2` | Leclerc S2 | France | IX | Modern | Production |
| 96 | PROD | `leclerc_sxxi` | Leclerc SXXI | France | IX | Modern | Production |
| 97 | PROD | `leclerc_s1` | Leclerc S1 | France | VIII | Modern | Production |
| 98 | PROD | `type59` | Type 59 | China | I | Cold War | Production |
| 99 | PROD | `ztz85_iii` | ZTZ-85-III | China | I | Cold War | Production |
| 100 | PROD | `ztz99_longwei` | ZTZ-99 Longwei | China | VI | Modern | Production |
| 101 | PROD | `type96b` | Type 96B | China | VI | Modern | Production |
| 102 | PROD | `type96_72_long` | Type 96-72 Lóng (Concept) | China | V | Modern | Production |
| 103 | PROD | `type96_80_feng` | Type 96-80 Fēng | China | VI | Modern | Production |
| 104 | PROD | `type96_72m_lei` | Type 96-72M Léi | China | VI | Modern | Production |
| 105 | PROD | `aft10` | AFT-10 | China | III | Modern | Production |
| 106 | PROD | `ztz99a` | ZTZ-99A | China | IX | Modern | Production |
| 107 | PROD | `ztz99a2` | ZTZ-99A2 | China | X | Modern | Production |
| 108 | PROD | `ztz99a2_qinglong` | ZTZ-99A2 Qinglong | China | IX | Modern | Production |
| 109 | PROD | `vt4a1` | VT-4A1 | China | VIII | Modern | Production |
| 110 | PROD | `vt4a1_baihu` | VT-4A1 Baihu | China | VII | Modern | Production |
| 111 | PROD | `type100` | Type 100 IFV | China | X | Next Generation | Production |
| 112 | PROD | `ztz100` | ZTZ-100 | China | X | Next Generation | Production |
| 113 | PROD | `ztz100_prototype` | ZTZ-100 Prototype | China | X | Next Generation | Production |
| 114 | PROD | `ztz20_prototype` | ZTZ-20 Prototype | China | X | Next Generation | Production |
| 115 | PROD | `ztz20` | ZTZ-20 | China | X | Next Generation | Production |
| 116 | PROD | `mbt70` | MBT-70 | Germany | III | Cold War | Production |
| 117 | PROD | `object148_proto` | Object 148 Proto | Russia | X | Next Generation | Production |
| 118 | PROD | `kf51_evo` | KF51 EVO | Germany | X | Next Generation | Production |
| 119 | PROD | `kf51_u` | KF51-U | Germany | X | Next Generation | Production |
| 120 | PROD | `fv510` | FV510 Warrior | UK | II | Cold War | Production |
| 121 | PROD | `fv510_milan` | FV510 Warrior MILAN | UK | III | Cold War | Production |
| 122 | PROD | `warrior_tes_h` | Warrior TES(H) | UK | V | Modern | Production |
| 123 | PROD | `ajax` | Ajax | UK | V | Modern | Production |
| 124 | PROD | `ares_apc` | Ares APC | UK | II | Modern | Production |
| 125 | PROD | `redback_uk_40` | AS21 Redback CT40 | UK | VI | Modern | Production |
| 126 | PROD | `m60a1` | M60A1 Patton | USA | I | Cold War | Production |
| 127 | PROD | `magach3` | Magach 3 | Israel | I | Cold War | Production |
| 128 | PROD | `magach6b` | Magach 6B | Israel | I | Cold War | Production |
| 129 | PROD | `merkava1b` | Merkava Mk 1B | Israel | I | Cold War | Production |
| 130 | PROD | `magach7c` | Magach 7C | Israel | II | Cold War | Production |
| 131 | PROD | `sabra_mk2` | Sabra Mk 2 | Israel | II | Modern | Production |
| 132 | PROD | `shot_kal` | Sho't Kal | Israel | III | Cold War | Production |
| 133 | PROD | `merkava2b` | Merkava Mk 2B | Israel | III | Cold War | Production |
| 134 | PROD | `merkava2d` | Merkava Mk 2D | Israel | III | Cold War | Production |
| 135 | PROD | `namer_ifv` | Namer IFV | Israel | IV | Modern | Production |
| 136 | PROD | `merkava3c` | Merkava Mk 3C | Israel | VIII | Modern | Production |
| 137 | PROD | `merkava3_baz` | Merkava Mk 3 Baz | Israel | VIII | Modern | Production |
| 138 | PROD | `merkava3d` | Merkava Mk 3D | Israel | VIII | Modern | Production |
| 139 | PROD | `merkava4` | Merkava Mk 4 | Israel | IX | Modern | Production |
| 140 | PROD | `merkava4b` | Merkava Mk 4B | Israel | IX | Modern | Production |
| 141 | PROD | `merkava4_trophy` | Merkava Mk 4 Trophy | Israel | IX | Modern | Production |
| 142 | PROD | `merkava4_barak` | Merkava Mk 4 Barak | Israel | IX | Modern | Production |
| 143 | PROD | `amx30` | AMX-30 | France | I | Cold War | Production |
| 144 | PROD | `amx30b2` | AMX-30B2 | France | I | Cold War | Production |
| 145 | PROD | `m48a5_patton` | M48A5 Patton | USA | I | Cold War | Production |
| 146 | PROD | `m60a2` | M60A2 Starship | USA | II | Cold War | Production |
| 147 | PROD | `vickers_mk1` | Vickers MBT Mk 1 | UK | II | Cold War | Production |
| 148 | PROD | `centurion3` | Centurion Mk 3 | UK | II | Cold War | Production |
| 149 | PROD | `centurion5_2` | Centurion Mk 5/2 | UK | III | Cold War | Production |
| 150 | PROD | `m46_patton` | M46 Patton | USA | I | Cold War | Production |
| 151 | PROD | `m47_patton` | M47 Patton | USA | I | Cold War | Production |
| 152 | PROD | `m60a3` | M60A3 | USA | I | Cold War | Production |
| 153 | PROD | `t64bv_donbas` | T-64BV mod. 2017 | Ukraine | IV | Modern | Production |
| 154 | PROD | `t64b1v_2022` | T-64B1V mod. 2022 | Ukraine | IV | Modern | Production |
| 155 | PROD | `t64bm1m` | T-64BM1M | Ukraine | IV | Modern | Production |
| 156 | PROD | `ua_t80bv` | T-80BV (Ukraine) | Ukraine | V | Modern | Production |
| 157 | PROD | `t80u_kursk` | T-80U Kursk | Ukraine | VI | Modern | Production |
| 158 | PROD | `t84bm_oplot_m` | T-84U Oplot | Ukraine | VI | Modern | Production |
| 159 | PROD | `bm_oplot_m` | T-84BM Oplot-M | Ukraine | X | Modern | Production |
| 160 | PROD | `bm_oplot_t` | T-84BM Oplot-T | Ukraine | X | Modern | Production |
| 161 | PROD | `ua_m1a1` | M1A1 SA (Ukraine) | Ukraine | IX | Modern | Production |
| 162 | PROD | `leo2a6_ua` | Leopard 2A6 UA | Ukraine | IX | Modern | Production |
| 163 | PROD | `ua_cv9040c` | CV9040C (Ukraine) | Ukraine | IV | Modern | Production |
| 164 | PROD | `t80u_husarz` | T-80U Husarz | Poland | VII | Modern | Production |
| 165 | PROD | `t72b3m_wilk` | T-72B3M Wilk | Poland | VII | Modern | Production |
| 166 | PROD | `t80u_irbis` | T-80U Irbis | Poland | VIII | Modern | Production |
| 167 | PROD | `t72b3m_szabla` | T-72B3M Szabla | Poland | VIII | Modern | Production |
| 168 | PROD | `t72b3_baszta` | T-72B3 Baszta | Poland | VIII | Modern | Production |
| 169 | PROD | `t72b3_zubr` | T-72B3 Zubr | Poland | VI | Modern | Production |
| 170 | PROD | `t72b3_zubr_ii` | T-72B3 Zubr II | Poland | VI | Modern | Production |
| 171 | PROD | `pt64_tur` | PT-64 Tur | Poland | IV | Modern | Production |
| 172 | PROD | `pt84_sokol` | PT-84 Sokół | Poland | IX | Modern | Production |
| 173 | PROD | `pt84_orzel` | PT-84 Orzeł | Poland | X | Modern | Production |
| 174 | PROD | `pt84_zbik` | PT-84 Żbik | Poland | X | Modern | Production |
| 175 | PROD | `object695` | Object 695 | Russia | X | Next Generation | Production |
| 176 | PROD | `leo1a2a1` | Leopard 1A2A1 | Germany | I | Cold War | Production |
| 177 | PROD | `t72m1_jaguar` | T-72M1 Jaguar | Poland | IV | Modern | Production |
| 178 | PROD | `t72_rys` | T-72 Ryś (Concept) | Poland | V | Modern | Production |
| 179 | PROD | `pt91a_twardy` | PT-91A Twardy | Poland | V | Modern | Production |
| 180 | PROD | `pl01` | PL-01 | Poland | X | Next Generation | Production |
| 181 | PROD | `borsuk` | Borsuk | Poland | V | Modern | Production |
| 182 | PROD | `pl01_105` | PL-01 (105) | Poland | X | Next Generation | Production |
| 183 | PROD | `k2b` | K2B | South Korea | VIII | Modern | Production |
| 184 | PROD | `bmp3_rok` | BMP-3 (ROK) | South Korea | III | Modern | Production |
| 185 | PROD | `ua_m2a3_bradley` | M2A3 Bradley (Ukraine) | Ukraine | IV | Modern | Production |
| 186 | PROD | `bmpt_terminator2` | BMPT Terminator 2 | Russia | V | Modern | Production |
| 187 | PROD | `bwp1` | BWP-1 (Bojowy Wóz Piechoty 1) | Poland | III | Cold War | Production |
| 188 | PROD | `marder1a3` | Schützenpanzer Marder 1A3 | Germany | II | Cold War | Production |
| 189 | PROD | `m3a3_bradley` | M3A3 Bradley CFV | USA | V | Modern | Production |
| 190 | PROD | `bmp3` | BMP-3 | Russia | II | Cold War | Production |
| 191 | PROD | `bmp3m_dragun125` | BMP-3M Dragun 125 | Russia | X | Next Generation | Production |
| 192 | PROD | `kurganets25` | Kurganets-25 | Russia | X | Next Generation | Production |
| 193 | PROD | `tos1a_tagil` | TOS-1A Tagil | Russia | V | Modern | Production |
| 194 | PROD | `upior` | Upiór IFV | Poland | X | Next Generation | Production |
| 195 | PROD | `bmpt_t90` | BMPT T-90 | Russia | VI | Modern | Production |
| 196 | PROD | `bmpt_terminator` | BMPT Terminator | Russia | VI | Modern | Production |
| 197 | PROD | `m551_sheridan` | M551 Sheridan | USA | II | Cold War | Production |
| 198 | PROD | `m551a1_tts` | M551A1 TTS | USA | IV | Modern | Production |
| 199 | PROD | `leo2a7v` | Leopard 2A7V | Germany | X | Modern | Production |
| 200 | PROD | `leo2a6m` | Leopard 2A6M | Germany | IX | Modern | Production |
| 201 | PROD | `leo2a5m` | Leopard 2A5M | Germany | IX | Modern | Production |
| 202 | PROD | `leo2a5` | Leopard 2A5 | Germany | IX | Modern | Production |
| 203 | PROD | `k2_black_panther` | K2 Black Panther | South Korea | X | Modern | Production |
| 204 | PROD | `kf51_panther` | KF51 Panther | Germany | X | Next Generation | Production |
| 205 | PROD | `t90a` | T-90A | Russia | IX | Modern | Production |
| 206 | PROD | `t90a_vladimir` | T-90A Vladimir | Russia | IX | Modern | Production |
| 207 | PROD | `t90m` | T-90M Proryv | Russia | X | Modern | Production |
| 208 | PROD | `t90sm` | T-90SM | Russia | IX | Modern | Production |
| 209 | PROD | `t14_armata` | T-14 Armata | Russia | X | Next Generation | Production |
| 210 | PROD | `griffin50mm` | Griffin 50 mm | USA | X | Next Generation | Production |
| 211 | PROD | `kf41_lynx` | KF41 Lynx | Germany | V | Modern | Production |
| 212 | PROD | `k21` | K21 | South Korea | V | Modern | Production |
| 213 | PROD | `leo2a6` | Leopard 2A6 | Germany | IX | Modern | Production |
| 214 | PROD | `k1a1` | K1A1 | South Korea | VIII | Modern | Production |
| 215 | PROD | `amx30b` | AMX-30B | France | I | Cold War | Production |
| 216 | PROD | `t62mv1` | T-62MV-1 | USSR/Russia | II | Cold War | Production |
| 217 | PROD | `t72b_1987` | T-72B obr. 1987 | USSR/Russia | III | Modern | Production |
| 218 | PROD | `t80u` | T-80U | USSR/Russia | VI | Modern | Production |
| 219 | PROD | `leclerc_xlr` | Leclerc XLR | France | X | Modern | Production |
| 220 | PROD | `amx56` | AMX 56 | France | IX | Modern | Production |
| 221 | PROD | `chieftain_mk10` | Chieftain Mk 10 | UK | IV | Modern | Production |
| 222 | PROD | `t72b3` | T-72B3 | Russia | VI | Modern | Production |
| 223 | PROD | `jpz_e100` | Jagdpanzer E100 | Germany | I | World War II | Production |
| 224 | PROD | `type10` | Type 10 | Japan | X | Modern | Production |
| 225 | PROD | `type90` | Type 90 | Japan | VIII | Modern | Production |
| 226 | PROD | `amx40` | AMX-40 | France | III | Cold War | Production |
| 227 | PROD | `strv122` | Stridsvagn 122 | Sweden | X | Modern | Production |
| 228 | PROD | `t72b3m_2016` | T-72B3M obr. 2016 | Russia | VI | Modern | Production |
| 229 | PROD | `challenger1_mk3` | Challenger 1 Mk 3 | UK | VIII | Cold War | Production |
| 230 | PROD | `t72bu` | T-72BU | USSR/Russia | III | Cold War | Production |
| 231 | PROD | `chieftain5` | Chieftain Mk 5 | UK | II | Cold War | Production |
| 232 | PROD | `t90` | T-90 | USSR/Russia | VII | Modern | Production |
| 233 | PROD | `t90a_burlak` | T-90A Burlak | USSR/Russia | IX | Modern | Production |
| 234 | PROD | `t90ms_tagil` | T-90MS Tagil | USSR/Russia | IX | Modern | Production |
| 235 | PROD | `m1a2_abrams` | M1A2 Abrams | USA | IX | Modern | Production |
| 236 | PROD | `m1a2_abrams_tusk` | M1A2 Abrams TUSK | USA | IX | Modern | Production |
| 237 | PROD | `m1a2_abrams_sepv2` | M1A2 Abrams SEPv2 | USA | IX | Modern | Production |
| 238 | PROD | `m1a2_abrams_sepv3` | M1A2 Abrams SEPv3 | USA | X | Modern | Production |
| 239 | PROD | `ua_m1a2_abrams` | M1A2 Abrams UA | Ukraine | IX | Modern | Production |
| 240 | PROD | `object292` | Object 292 | USSR | VII | Modern | Production |
| 241 | PROD | `object477_molot` | Object 477 Molot | USSR | IX | Next Generation | Production |
| 242 | PROD | `object195` | Object 195 | Russia | X | Next Generation | Production |
| 243 | PROD | `t14_152` | T-14 152 | Russia | X | Next Generation | Production |
| 244 | PROD | `centurion5_2dk` | Centurion Mk 5/2 DK | Denmark | III | Cold War | Production |
| 245 | PROD | `leo1a3dk` | Leopard 1A3 DK | Denmark | I | Cold War | Production |
| 246 | PROD | `leo1a5dk` | Leopard 1A5 DK | Denmark | I | Cold War | Production |
| 247 | PROD | `leo1a5dk1` | Leopard 1A5 DK-1 | Denmark | I | Cold War | Production |
| 248 | PROD | `cv9035dk` | CV9035 DK | Denmark | V | Modern | Production |
| 249 | PROD | `leo2a5dk` | Leopard 2A5 DK | Denmark | IX | Modern | Production |
| 250 | PROD | `leo2a7dk` | Leopard 2A7 DK | Denmark | X | Modern | Production |
| 251 | PROD | `christian2` | Christian II | Denmark | VIII | Modern | Production |
| 252 | PROD | `m48a3_patton` | M48A3 Patton | USA | I | Cold War | Production |
| 253 | PROD | `m48a2ga2` | Kpz M48A2GA2 | Germany | I | Cold War | Production |
| 254 | PROD | `m48_super` | M48 Super | Germany | II | Cold War | Production |
| 255 | PROD | `centurion13` | Centurion Mk 13 | UK | III | Cold War | Production |
| 256 | PROD | `semel` | Semel | South Africa | II | Cold War | Production |
| 257 | PROD | `skokiaan` | Skokiaan | South Africa | II | Cold War | Production |
| 258 | PROD | `olifant_mk1` | Olifant Mk 1 | South Africa | II | Cold War | Production |
| 259 | PROD | `olifant_mk1a_cast` | Olifant Mk 1A (cast turret) | South Africa | II | Cold War | Production |
| 260 | PROD | `olifant_mk1a` | Olifant Mk 1A | South Africa | II | Cold War | Production |
| 261 | PROD | `olifant_mk1b` | Olifant Mk 1B | South Africa | III | Cold War | Production |
| 262 | PROD | `olifant_mk1b_optimum` | Olifant Mk 1B Optimum | South Africa | III | Modern | Production |
| 263 | PROD | `olifant_mk2` | Olifant Mk 2 | South Africa | III | Modern | Production |
| 264 | PROD | `olifant_mk2_gt9` | Olifant Mk 2 GT-9 | South Africa | IV | Modern | Production |
| 265 | PROD | `olifant_optimum_2` | Olifant Optimum 2 | South Africa | X | Modern | Production |
| 266 | PROD | `ttd` | Olifant TTD | South Africa | III | Modern | Production |
| 267 | PROD | `ttd_120` | Olifant TTD 120 | South Africa | VI | Modern | Production |
| 268 | PROD | `ttd_140` | Olifant TTD 140 | South Africa | VIII | Modern | Production |
| 269 | PROD | `centurion5_avre` | Centurion Mk 5 AVRE | UK | II | Cold War | Production |
| 270 | PROD | `centurion5_1_aus` | Centurion Mk 5/1 (Aust) | Australia | II | Cold War | Production |
| 271 | PROD | `m41a3` | M41A3 Walker Bulldog | USA | I | Cold War | Production |
| 272 | PROD | `m41_bw` | M41 (Bundeswehr) | Germany | I | Cold War | Production |
| 273 | PROD | `m41_jgsdf` | M41 (JGSDF) | Japan | I | Cold War | Production |
| 274 | PROD | `m41dk1` | M41 DK-1 | Denmark | II | Cold War | Production |
| 275 | PROD | `t49` | T49 | USA | II | Cold War | Production |
| 276 | PROD | `puma_s1` | Puma S1 | Germany | VI | Modern | Production |
| 277 | PROD | `type89` | Type 89 | Japan | VI | Modern | Production |
| 278 | PROD | `m113a1_fsv` | M113A1 FSV | Australia | I | Cold War | Production |
| 279 | PROD | `m113a1_mrv` | M113A1 MRV | Australia | I | Cold War | Production |
| 280 | PROD | `leopard_as1` | Leopard AS1 | Australia | I | Cold War | Production |
| 281 | PROD | `m113as4` | M113AS4 | Australia | III | Modern | Production |
| 282 | PROD | `m1a1_aim_sa_aus` | M1A1 AIM SA | Australia | VIII | Modern | Production |
| 283 | PROD | `m1a2_sepv3_aus` | M1A2 SEPv3 (Aus) | Australia | IX | Modern | Production |
| 284 | PROD | `redback` | AS21 Redback | Australia | VI | Modern | Production |
| 285 | PROD | `m113a3` | M113A3 | USA | II | Modern | Production |
| 286 | PROD | `x1_pioneiro` | CCL X1 Pioneiro | Brazil | I | Cold War | Production |
| 287 | PROD | `x1a2_carcara` | CCL X1A2 Carcará | Brazil | I | Cold War | Production |
| 288 | PROD | `tamoyo1` | MB-3 Tamoyo 1 | Brazil | II | Cold War | Production |
| 289 | PROD | `tamoyo3` | MB-3 Tamoyo 3 | Brazil | III | Cold War | Production |
| 290 | PROD | `osorio_p1` | EE-T1 Osório (105) | Brazil | III | Cold War | Production |
| 291 | PROD | `osorio_p2` | EE-T1 Osório (120) | Brazil | IV | Cold War | Production |
| 292 | PROD | `ee_t3_osorio` | EE-T3 Osório | Brazil | IX | Modern | Production |
| 293 | PROD | `ee_t4_osorio` | EE-T4 Osório | Brazil | X | Modern | Production |
| 294 | PROD | `t95` | T95 (152 mm) | USA | II | World War II | Production |
| 295 | PROD | `griffin_viper` | Griffin Viper | USA | III | Modern | Production |
| 296 | PROD | `amx10p` | AMX-10P | France | III | Cold War | Production |
| 297 | PROD | `amx10p_25` | AMX-10P 25 | France | IV | Cold War | Production |
| 298 | PROD | `marder2` | Marder 2 | Germany | V | Modern | Production |
| 299 | PROD | `m6_linebacker` | M6 Linebacker | USA | V | Modern | Production |
| 300 | PROD | `m3a2_bradley` | M3A2 Bradley | USA | II | Cold War | Production |
| 301 | PROD | `t80u_zoria` | T-80U Zoria | Ukraine | VII | Modern | Production |
| 302 | PROD | `t72b3m_hetman` | T-72B3M Hetman | Ukraine | VII | Modern | Production |
| 303 | PROD | `t72b3m_hetman_ii` | T-72B3M Hetman II | Ukraine | VII | Modern | Production |
| 304 | PROD | `t72b3_sich` | T-72B3 Sich | Ukraine | VII | Modern | Production |
| 305 | PROD | `t80u_yun` | T-80U Yun | China | VII | Modern | Production |
| 306 | PROD | `t72b3m_kunlun` | T-72B3M Kunlun | China | VII | Modern | Production |
| 307 | PROD | `t72b3_qilin` | T-72B3 Qilin | China | VII | Modern | Production |
| 308 | PROD | `t72b3m_xuanwu` | T-72B3M Xuanwu | China | VII | Modern | Production |
| 309 | PROD | `t72b3_zhuque` | T-72B3 Zhuque | China | VII | Modern | Production |
| 310 | PROD | `t80u_bars_m` | T-80U Bars-M | Russia | VIII | Modern | Production |
| 311 | PROD | `t72b3m_bulat_m` | T-72B3M Bulat-M | Russia | VIII | Modern | Production |
| 312 | PROD | `t72b3_bastion_m` | T-72B3 Bastion-M | Russia | VIII | Modern | Production |
| 313 | PROD | `tunguska_m` | 2K22M Tunguska-M | Russia | V | Modern | Production |
| 314 | PROD | `pantsir_s1` | Pantsir-S1 (tracked) | Russia | VI | Modern | Production |
| 315 | PROD | `gepard_1a2` | Flakpanzer Gepard 1A2 | Germany | V | Modern | Production |
| 316 | PROD | `pgz95` | PGZ-95 | China | V | Modern | Production |
| 317 | PROD | `pgz09` | PGZ-09 | China | VI | Modern | Production |
| 318 | PROD | `type87_aw` | Type 87 Self-Propelled Anti-Aircraft Gun | Japan | V | Cold War | Production |
| 319 | PROD | `marksman_t55` | Marksman (T-55) | UK | V | Modern | Production |
| 320 | PROD | `itpsv_leopard2` | ItPsv Leopard 2 (Leopard 2 Marksman) | UK | VI | Modern | Production |
| 321 | PROD | `lvkv9040` | Lvkv 9040 | Sweden | V | Modern | Production |
| 322 | PROD | `k30_biho` | K30 Biho | South Korea | V | Modern | Production |
| 323 | PROD | `pza_loara` | PZA Loara | Poland | VI | Modern | Production |
| 324 | PROD | `m163_vads` | M163 VADS | USA | IV | Cold War | Production |
| 325 | PROD | `t15_armata` | T-15 Armata | Russia | X | Next Generation | Production |

## Policy ownership

- `src/vehicles/rosterPolicy.ts` owns explicit production exclusions and the local-development gate.
- `src/vehicles/taxonomy.ts` owns the public era taxonomy and every saved vehicle assignment.
- `src/vehicles/specs.ts` owns the central `TANK_CATALOGS` registry, publishes saved, production, visible, and runtime projections, and stamps every spec with canonical roster metadata.
- Production visibility is independent from record retention: hiding a vehicle never deletes its authored spec or tooling access.
