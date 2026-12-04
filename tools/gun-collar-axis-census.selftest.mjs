import assert from 'node:assert/strict';
import { spawnBudgeted } from './receipt-child.mjs';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Gun-collar axis receipt (object292-gun-center-280, Kevin 2026-11-30: "center the object 292s cannon on here, also the
// super black components there are out of place"; his markup: the Object 292's gunMountDark front face at gun z .6525,
// its centre 52 mm over the bore). The Object 292's cradle flange, recoil housing, clamp bands, dark lip, step and cone
// stood at hard-coded heights over the bore (+.012 to +.052 m since 67dcb69c5d) to hold their undersides over the deck;
// they are now built by onBore (profiles/object292X.ts), which takes no x or y, with radii that keep those undersides.
// Re-measured on the built tank: every round face the bore passes through is centred on it within 2 mm (R1), and every
// dark band, ring and lip sits on its neighbour with an even reveal of at least 1 mm all round (R2). The planted control
// lifts the gunMountDark meshes 4 mm, which must read as a ~4 mm offset and an uneven reveal; the reverted control (the
// base 56aeaffc64) read 52 mm on the lip, recorded in the lane's evidence.
const run = (...args) => spawnBudgeted(process.execPath, ['--max-old-space-size=4096', 'tools/gun-collar-axis-census.mjs', ...args],
  { encoding: 'utf8', budgetS: 600 });

const live = run('--ids=object292', '--gate', '--verbose');
assert.equal(live.status, 0, `object292's gun assembly is coaxial with its bore (exit ${live.status})\n${live.stdout}\n${live.stderr}`);
const faces = [...live.stdout.matchAll(/^ {3}collar (\w+) at ([\d.-]+) mm fwd of trunnion, half ([\d.]+) mm: offset ([\d.]+) mm(.*)$/gm)];
const dark = faces.filter((m) => m[1] === 'gunMountDark' && /seat ok/.test(m[5]));
// The receipt is not vacuous: the lip, the two clamp bands and the cone's band are all measured as seated dark faces.
assert.ok(dark.length >= 4, `at least 4 seated gunMountDark collar faces (read ${dark.length})\n${live.stdout}`);
assert.ok(dark.some((m) => Math.abs(Number(m[2]) - 652.5) < 2), `Kevin's face (the lip's front, 652.5 mm ahead of the trunnion) is measured\n${live.stdout}`);

const seeded = run('--ids=object292', '--gate', '--seed-collar-dy=0.004');
assert.equal(seeded.status, 1, `the planted 4 mm lift must fail the gate (exit ${seeded.status})\n${seeded.stdout}\n${seeded.stderr}`);
const lifted = [...seeded.stdout.matchAll(/collar gunMountDark .*?offset ([\d.]+) mm/g)].map((m) => Number(m[1]));
assert.ok(lifted.length && lifted.every((mm) => mm >= 3.5 && mm <= 4.5), `the planted lift reads 3.5-4.5 mm on every dark collar face (read ${lifted.join(', ')})\n${seeded.stdout}`);
assert.match(seeded.stdout, /seat FAIL/, `the planted lift makes an uneven reveal\n${seeded.stdout}`);
// gun-collar-fleet-280 (Main 2026-11-30): the same class across the fleet, one family per commit, each against its photos.
// Every id here has every ROUND collar face within 2 mm of its bore (R1); r2: true ids also seat every gunMountDark
// face (R2); r2: 'triage' ids still carry a buried or floating dark ring that the lane's R2 visibility pass rules on
// (fix, delete, or keep with its reader), so only R1 is held for them until then. pins: a face the source puts off
// the bore in height (eccentric, pinned with its source): it must sit on the bore in u (2 mm) and read its pinned v range;
// every other round collar face of the id is held to R1 as usual.
const FLEET = {
  // M81 run (sheridan.ts): the mouth and fire anchor on the measured tube's axis 7.2 mm over the pivot, rear rings on it.
  m551_sheridan: { r2: true }, m551a1_tts: { r2: true }, t49: { r2: true },
  // Merkava 4 sleeve and five clamp bands (merkavaX.ts, MerkavaMk4_ZE001m.jpg): round on the bore, radius = old underside.
  merkava4: { r2: true }, merkava4_barak: { r2: true }, merkava4_trophy: { r2: true },
  // Challenger 2 L30 boot rings (challenger.ts): round about the tube at their own radii; buried in the mantlet boxes.
  challenger2: { r2: 'triage' }, challenger2e: { r2: 'triage' }, ua_challenger2: { r2: 'triage' }, fv4034: { r2: 'triage' },
  // Chieftain L11 root hood (chieftain5XSourceGun.ts): symmetric about the bore, it stood 5.9 mm to the side.
  chieftain3: { r2: true }, chieftain5: { r2: true },
  // Dardo sleeve flange (dardo.ts): the flange of the on-bore sleeve, 10 mm under it.
  dardo: { r2: true },
  // CV90105 TML collar and seal (cv90105TmlSourceX.ts): round on the bore; the elliptical boot and bands keep their line.
  cv90105_tml: { r2: true },
  // KF51-U mantlet cone, hex clamp, jacket courses and cinch rings (leopard.ts): on the bore, radius = old underside.
  kf51_u: { r2: 'triage' },
  // ARES APC L111A1 (aresApcX.ts): its mouth and fire anchor on the weapon's measured bore, 9 mm over the trunnion.
  ares_apc: { r2: 'triage' },
  // AMX-40 canvas boot (france.ts, Kevin 2026-12-01 option C): its end section round on the bore at r .120; the 268 egg
  // mounting ring is not round and keeps its line.
  amx40_proto: { r2: 'triage' },
  // Longwei turret canvas boot (longwei.ts buildLongweiTurret, Main 2026-12-02): squared off the mantlet, round from z .68
  // under its clamp band, so the band seats evenly (its corners stood 8 mm past the band, its flats 7 mm under it).
  ...Object.fromEntries(['ztz99_longwei', 'ztz99a2_qinglong', 'vt4a1_baihu', 't72b3_zhuque', 't72b3m_xuanwu'].map((id) => [id, { r2: true }])),
  // ZTZ-85-III gun cover (ztz85iii.ts, Main 2026-12-02): oval off the mantlet, round from z .58 under its clamp band.
  ztz85_iii: { r2: true },
  // Magach 6B gun sleeve (pattonCast.ts, Main 2026-12-02): its canvas folds unfold to a round section 16 mm either side
  // of each strap, so both straps seat evenly (they sat on the folds, their reveal 3 to 15 mm).
  magach6b: { r2: true },
  // R1 2-5 mm class (Main 2026-12-03..04): round collars 2-5 mm off the bore go on it where every gun row holds (sweep rows
  // byte-identical, no clearance row closer): the ZTZ-100 guide collar and the T-14 bracket ring at y 0, the AMX-56
  // reflective collar on the trunnion, the Leopard 2A5 evacuator's fore and aft collars on the bore at their measured
  // underside (height grown 3.15 mm, width held). leclerc_xlr and jpz_e100 stay off it (their rows move / no probe).
  ...Object.fromEntries(['ztz100_prototype', 't14_armata', 'amx56', 'leo2a5', 'leo2a5dk'].map((id) => [id, { r2: true }])),
  // Source-eccentric parts, pinned (Main 2026-11-30): each stays off the bore in height as its source measures it.
  // M1A1 family bore evacuator: r .183 about an axis 18 mm over the bore (m1a1GunMount.ts:86-88, the sliced model).
  ...Object.fromEntries(['m1a1', 'm1a1ha', 'm1a1_abrams_hc', 'm1a1_abrams_sa', 'm1a1_abrams_aim', 'm1a1_abrams_fep', 'ua_m1a1',
    'm1a1_aim_sa_aus'].map((id) => [id, { r2: true, pins: [{ slot: 'gun', fwdMm: [1785, 1805], dvMm: [17, 19] }] }])),
  // Challenger 3 TD evacuator 3 cm high of the bore line, the oracle's 2.063 centre (challenger3Td.ts:397-400).
  ...Object.fromEntries(['challenger3_td', 'challenger3_td_rws'].map((id) => [id,
    { r2: true, pins: [{ slot: 'gun', fwdMm: [1965, 2545], dvMm: [25, 34] }] }])),
  // M48A5 / Magach 3 evacuator band, 15 mm offset in the measured tube table (pattonCast.ts:2593).
  ...Object.fromEntries(['m48a5_patton', 'magach3'].map((id) => [id,
    { r2: true, pins: [{ slot: 'gun', fwdMm: [2340, 2356], dvMm: [14, 16] }] }])),
  // K1A1 KM256 eccentric evacuator (k1a1_x.md:90 "an eccentric evacuator, not a concentric long taper"); the XK2
  // reuses the K1A1's gun (its real CN08 is concentric: a fidelity card for later, not this lane).
  ...Object.fromEntries(['k1a1', 'xk2_black_panther'].map((id) => [id,
    { r2: true, pins: [{ slot: 'gun', fwdMm: [1725, 2292], dvMm: [26, 36] }] }])),
  // C1 Ariete preserie gun-shield collar, 30 mm over the bore so its underside holds the published -4.3/-5.3 stops
  // (misc.ts:805-808). A known compromise: the photo (Ariete_front_view.JPG) shows a round collar about the tube;
  // centring it at its true radius moved 62 floors, and the underside radius would shrink it 60 mm. Centre it when the
  // curve owner re-derives the stops (TESTS-OWED).
  c1_ariete_preserie: { r2: 'triage', pins: [{ slot: 'gunMount', fwdMm: [1515, 1525], dvMm: [29, 31] }] },
  // Leopard 2A6 shoulder and evacuator (leopardA6X.ts, Leo2A6M_li.jpg): on the bore at their own radii.
  leo2a6: { r2: true }, leo2a6_ua: { r2: true },
  // T-90A Vladimir boot-shoulder ring (t90X.ts vMantlet): centred in x like its boot; its height follows the boot,
  // which the source measures off the bore (t90a_vladimir_x.md:125-127), so v is pinned, not gated.
  t90a_vladimir: { r2: true, pins: [{ slot: 'gunMount', fwdMm: [185, 215], dvMm: [24, 28] }] },
  t90a_2006: { r2: true, pins: [{ slot: 'gunMount', fwdMm: [185, 215], dvMm: [24, 28] }] },
  // Seat classes (Main 2026-12-02): dark collars centred on the bore and set into a square, cast or faceted face (the
  // CV90 cradle front, the Leopard 1 and Type 74 mantlets, the T-14 152 and Type 90 shields), evenly on a round one
  // (MBT-70, AMX-30), on a neighbour of their own polygon (the Ariete prototypes), or under a ghillie net (Olifant Mk1A).
  ...Object.fromEntries(['cv90', 'cv9040c', 'ua_cv9040c', 'type74', 'type90a', 'c1_ariete_proto_serie1', 'c2_ariete_proto',
    'mbt70', 'amx30', 'amx30b2', 'leo1a2a1', 'leo1a3dk', 'leopard_as1', 't14_152', 'olifant_mk1a'].map((id) => [id, { r2: true }])),
};
const dir = mkdtempSync(join(tmpdir(), 'gun-collar-fleet-'));
try {
  const fleet = run(`--ids=${Object.keys(FLEET).join(',')}`, `--json=${join(dir, 'fleet.json')}`);
  assert.equal(fleet.status, 0, `fleet census ran (exit ${fleet.status})\n${fleet.stderr}`);
  const rows = JSON.parse(readFileSync(join(dir, 'fleet.json'), 'utf8')).rows;
  for (const [id, want] of Object.entries(FLEET)) {
    const row = rows.find((r) => r.id === id);
    assert.equal(row?.status, 'measured', `${id} measured`);
    const round = row.faces.filter((f) => f.kind === 'collar' && f.round);
    assert.ok(round.length >= 1, `${id}: at least one round collar face measured`);
    const pinOf = (f) => (want.pins ?? []).find((p) => p.slot === f.slot && f.fwdOfTrunnionMm >= p.fwdMm[0] && f.fwdOfTrunnionMm <= p.fwdMm[1]);
    for (const p of want.pins ?? []) {
      const hits = round.filter((f) => pinOf(f) === p);
      assert.ok(hits.length >= 1 && hits.every((f) => Math.abs(f.duMm) <= 2 && f.dvMm >= p.dvMm[0] && f.dvMm <= p.dvMm[1]),
        `${id}: pinned ${p.slot} face on the bore in u, v in ${p.dvMm} mm (${hits.map((f) => `u ${f.duMm} v ${f.dvMm}`).join(', ') || 'none'})`);
    }
    const off = round.filter((f) => !pinOf(f) && f.offsetMm > 2);
    assert.ok(want.pins ? !off.length : row.r1, `${id}: every round collar face within 2 mm of the bore (${off.map((f) => `${f.slot}@${f.fwdOfTrunnionMm} ${f.offsetMm} mm`).join(', ')})`);
    if (want.r2 === true) assert.ok(row.r2, `${id}: every gunMountDark collar face seated`);
  }
  // The 152 mm line's clamp bands (profiles/gun152.ts) never run inside buildGun's muzzle reference collar (90 mm long):
  // each dark band lies wholly ahead of the collar's front face or wholly behind its back (the LP-83's last band ran
  // 46 mm and the 2A83's 10 mm inside it, gun-collar-fleet-280).
  const g152 = run('--ids=object292,object477_molot,object195,t14_152', `--json=${join(dir, 'g152.json')}`);
  assert.equal(g152.status, 0, `152 mm census ran (exit ${g152.status})\n${g152.stderr}`);
  for (const row of JSON.parse(readFileSync(join(dir, 'g152.json'), 'utf8')).rows) {
    const mouth = Math.max(...row.faces.map((f) => f.fwdOfTrunnionMm));
    const collar = row.faces.filter((f) => f.slot === 'gun' && f.round && f.fwdOfTrunnionMm > mouth - 800)
      .sort((x, y) => y.halfExtentMm - x.halfExtentMm)[0];
    const front = collar.fwdOfTrunnionMm, back = front - 90;
    const inside = row.faces.filter((f) => f.slot === 'gunDark' && f.seat && f.fwdOfTrunnionMm > back + 0.5
      && f.fwdOfTrunnionMm - f.seat.lengthMm < front - 0.5);
    assert.ok(!inside.length, `${row.id}: no clamp band inside the muzzle collar (${back}..${front} mm): ${inside.map((f) => `${f.fwdOfTrunnionMm} len ${f.seat.lengthMm}`).join(', ')}`);
  }
  // Planted control on a family drawn in the 'gun' slot (no gunMountDark faces): its collars lifted 4 mm off the
  // unmoved mouth must fail R1, so a fleet pass is not the seed missing the parts.
  const planted = run('--ids=merkava4', '--gate', '--seed-collar-dy=0.004', '--seed-slot=gun', `--json=${join(dir, 'planted.json')}`);
  assert.equal(planted.status, 1, `merkava4's gun slot lifted 4 mm must fail the gate (exit ${planted.status})\n${planted.stdout}`);
  const lift = JSON.parse(readFileSync(join(dir, 'planted.json'), 'utf8')).rows[0].faces.filter((f) => f.kind === 'collar' && f.round && f.slot === 'gun');
  assert.ok(lift.length >= 5 && lift.every((f) => f.offsetMm >= 3.5 && f.offsetMm <= 4.5), `every round gun collar face reads ~4 mm (${lift.map((f) => f.offsetMm).join(', ')})`);
  // Main 2026-11-30: a round collar planted 4 mm off the bore still fails R1 on a family with a box over the gun (the
  // Challenger 2's TOGS housing and mantlet blocks, non-round faces reported only).
  const boxed = run('--ids=challenger2', '--gate', '--seed-collar-dy=0.004', `--json=${join(dir, 'boxed.json')}`);
  assert.equal(boxed.status, 1, `challenger2's boot rings lifted 4 mm must fail the gate (exit ${boxed.status})\n${boxed.stdout}`);
  const boxedRow = JSON.parse(readFileSync(join(dir, 'boxed.json'), 'utf8')).rows[0];
  assert.ok(!boxedRow.r1 && boxedRow.faces.some((f) => f.kind === 'collar' && !f.round), `R1 fails beside the non-round box faces`);
  // R2 judges what is drawn (Main 2026-12-01): a failing gunMountDark seat counts only when a census camera sees it
  // (gun-collar-visibility.mjs), and a seated, concentric face passes at any depth (a lip or an even step).
  const fixture = (name, ...extra) => {
    const out = run('--ids=object292', '--gate', ...extra, `--json=${join(dir, `${name}.json`)}`);
    const row = JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')).rows[0];
    return { out, row, at: (fwd) => row.faces.find((f) => f.slot === 'gunMountDark' && Math.abs(f.fwdOfTrunnionMm - fwd) < 1) };
  };
  // The planted lift above reads on faces the cameras see.
  const liftRow = fixture('lift', '--seed-collar-dy=0.004').row;
  assert.ok(liftRow.faces.filter((f) => f.seat?.counts).every((f) => f.seat.visibility?.visible) && !liftRow.r2,
    `the 4 mm lift fails R2 on visible faces`);
  // Box control, as rings on the bore: one hung in the air (r 300 mm, nothing within 2 cm under it) is seen and fails;
  // the same ring sunk inside the cradle by the trunnion is embedded in its solid, so it reads set all round (Main
  // 2026-12-02 seat classes); sunk there 3 mm off the bore on a round neighbour it fails its seat, unseen, and does not
  // count (R2 holds; R1 still reads the 3 mm).
  const air = fixture('air', '--seed-ring=2000,300,40');
  assert.ok(air.out.status === 1 && air.at(2000)?.seat.floats === 24 && air.at(2000).seat.visibility.visible && air.at(2000).seat.counts,
    `a floating ring in plain view fails R2 (${JSON.stringify(air.at(2000)?.seat)})`);
  // Shape decides which test applies (Main 2026-12-02): seating holds every face, evenness only a ring (8 or more
  // sides). The floating part drawn as a 4-sided block fails as a float like the octagon does; the block 3 mm off the
  // bore on a round neighbour is seated and, not being a ring, is not held to evenness (the same ring fails, above).
  const block = fixture('block', '--seed-ring=2000,300,40,0,4');
  assert.ok(block.out.status === 1 && block.at(2000)?.ring === false && block.at(2000).seat.mode === 'float' && block.at(2000).seat.counts,
    `a floating 4-sided block fails as a float (${JSON.stringify(block.at(2000))})`);
  const octagon = fixture('octagon', '--seed-ring=2000,300,40,0,8');
  assert.ok(octagon.out.status === 1 && octagon.at(2000)?.ring === true && octagon.at(2000).seat.mode === 'float' && octagon.at(2000).seat.counts,
    `the same part as an octagon is a ring and fails as a float (${JSON.stringify(octagon.at(2000))})`);
  const offBlock = fixture('offblock', '--seed-ring=2000,300,40,3,4', '--seed-back=round,1960,296,40');
  assert.ok(offBlock.out.status === 0 && offBlock.at(2000)?.ring === false && offBlock.at(2000).seat.pass && offBlock.at(2000).seat.revealSpreadMm >= 5,
    `a block 3 mm off the bore is seated and not held to evenness (${JSON.stringify(offBlock.at(2000))})`);
  const buried = fixture('buried', '--seed-ring=150,60,40');
  assert.ok(buried.out.status === 0 && buried.at(150)?.seat.mode === 'set' && !buried.at(150).seat.counts,
    `a ring sunk inside the cradle reads set (${JSON.stringify(buried.at(150)?.seat)})\n${buried.out.stdout}`);
  const sunk = fixture('sunk', '--seed-ring=150,60,40,3', '--seed-back=round,110,56,40');
  const sunkSeat = sunk.at(150)?.seat;
  assert.ok(sunkSeat && !sunkSeat.pass && sunkSeat.mode === 'eccentric' && sunkSeat.visibility?.visible === false && !sunkSeat.counts && sunk.row.r2,
    `an eccentric ring no camera sees fails its seat and does not count (${JSON.stringify(sunkSeat)})`);
  // Steps: a ring 5 mm under the band behind it (r 141.1 against 146.1) passes centred; 1.3 mm off the bore it spreads
  // ~3 mm and fails R2 while R1 (2 mm) still passes, so the spread alone catches it.
  const step = fixture('step', '--seed-ring=3784.2,141.1,30');
  assert.ok(step.out.status === 0 && step.at(3784.2)?.seat.pass && step.at(3784.2).seat.minRevealMm <= -4.5,
    `a centred even step 5 mm deep passes (${JSON.stringify(step.at(3784.2)?.seat)})`);
  const skew = fixture('skew', '--seed-ring=3784.2,141.1,30,1.3');
  const skewSeat = skew.at(3784.2)?.seat;
  assert.ok(skew.out.status === 1 && skew.row.r1 && skewSeat && !skewSeat.pass && skewSeat.floats === 0
    && skewSeat.revealSpreadMm >= 2.5 && skewSeat.revealSpreadMm <= 4 && skewSeat.counts,
    `an even step 1.3 mm off the bore (~3 mm spread) fails R2 (${JSON.stringify(skewSeat)})`);
  // Seat classes (Main 2026-12-02: a round collar set on a square face is how guns are built; dressing is never a
  // neighbour). A ring r 300 mm in plain view (2000 mm ahead of the trunnion) on a planted neighbour behind it:
  const planted2000 = (name, ring, back) => {
    const out = run('--ids=object292', '--gate', `--seed-ring=${ring}`, `--seed-back=${back}`, `--json=${join(dir, `${name}.json`)}`);
    const face = JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')).rows[0].faces
      .find((f) => f.slot === 'gunMountDark' && Math.abs(f.fwdOfTrunnionMm - 2000) < 1);
    return { status: out.status, seat: face?.seat, stdout: out.stdout };
  };
  // must fail: 3 mm off the bore on a round neighbour (a 6 mm fitted spread), and set into a square face on part of
  // its circle with a 15 mm gap on the rest (the longwei 715 case)
  const ecc = planted2000('ecc', '2000,300,40,3', 'round,1960,296,40');
  assert.ok(ecc.status === 1 && ecc.seat?.mode === 'eccentric' && ecc.seat.counts && ecc.seat.revealSpreadMm >= 5.5,
    `a ring 3 mm off the bore on a round neighbour fails (${JSON.stringify(ecc.seat)})`);
  const partial = planted2000('partial', '2000,300,40', 'square,1960,285,40');
  assert.ok(partial.status === 1 && partial.seat?.mode === 'partly set' && partial.seat.counts && partial.seat.crossing > 0,
    `a ring set into a square face on part of its circle, proud of it on the rest, fails (${JSON.stringify(partial.seat)})`);
  // must pass: set into a square face wider than it all round; a 12-gon on a 20-gon (facets read 0 between the fitted
  // circles); the same ring with a ghillie net (userData.fieldSuit) draped off-centre over its rim
  const square = planted2000('square', '2000,300,40', 'square,1960,310,40');
  assert.ok(square.status === 0 && square.seat?.pass && square.seat.mode === 'set', `a ring set into a square face passes (${JSON.stringify(square.seat)})`);
  const facets = planted2000('facets', '2000,300,40,0,12', 'round,1960,296,40,0,20');
  assert.ok(facets.status === 0 && facets.seat?.pass && facets.seat.mode === 'round' && facets.seat.revealSpreadMm <= 0.5,
    `a 12-gon lip on a 20-gon passes (${JSON.stringify(facets.seat)})`);
  const net = planted2000('net', '2000,300,40', 'round,1960,296,40;net,2010,310,20,20');
  assert.ok(net.status === 0 && net.seat?.pass, `a ghillie net over the rim is not a neighbour (${JSON.stringify(net.seat)})`);
  // ...and the same net untagged is one: it sits 20 mm off the bore, so it must fail
  const bare = planted2000('bare', '2000,300,40', 'round,1960,296,40;bare-net,2010,310,20,20');
  assert.ok(bare.status === 1 && !bare.seat?.pass, `the same cylinder untagged reads as an eccentric neighbour (${JSON.stringify(bare.seat)})`);
  // The reverted fixture: the M551's deleted 4th relief ring (sheridan.ts, r .183 x 16 mm, front 473.4 mm ahead of the
  // trunnion) restored on the bore reads embedded in the mantlet's solid (set), and the gate holds.
  const restored = run('--ids=m551_sheridan', '--gate', '--seed-ring=473.4,183,16', `--json=${join(dir, 'restored.json')}`);
  const ring = JSON.parse(readFileSync(join(dir, 'restored.json'), 'utf8')).rows[0].faces
    .find((f) => f.slot === 'gunMountDark' && Math.abs(f.fwdOfTrunnionMm - 473.4) < 1);
  assert.ok(restored.status === 0 && ring && ring.seat.mode === 'set' && !ring.seat.counts,
    `the M551's restored relief ring reads set inside the mantlet (${JSON.stringify(ring?.seat)})\n${restored.stdout}`);
} finally { rmSync(dir, { recursive: true, force: true }); }

// The evacuator class rule (Main 2026-12-01, option A): buildGun drops a thermal-sleeve band only when its own evacuator
// encloses the band over the band's whole span. Centurion's tube (len 4.74, r .074, evac .45, evacR 1.55) loses only the
// first sleeve's end band (r .0969 inside the evacuator's .1147); a planted band 1 mm wider than the evacuator survives,
// and the same band with the evacuator 1 mm wider than it drops.
await import('./tank-surface-collect.mjs');
const { thermalSleeveBands } = await import('../src/vehicles/tankFactoryCore.ts');
const cent = thermalSleeveBands(4.74, 0.074, 0.45, 1.55);
assert.deepEqual(cent.map((b) => b.kept), [true, false, true, true], `centurion drops only the first sleeve's end band (${JSON.stringify(cent)})`);
const endBandR = 0.074 * 1.31;
const wider = thermalSleeveBands(4.74, 0.074, 0.45, (endBandR - 0.001) / 0.074)[1];
assert.ok(wider.kept, `a band 1 mm wider than its evacuator survives (${JSON.stringify(wider)})`);
const narrower = thermalSleeveBands(4.74, 0.074, 0.45, (endBandR + 0.001) / 0.074)[1];
assert.ok(!narrower.kept, `a band its evacuator encloses by 1 mm drops (${JSON.stringify(narrower)})`);
assert.ok(thermalSleeveBands(4.74, 0.074, null, 1.55).every((b) => b.kept), 'a tube with no evacuator keeps every band');
console.log(`gun-collar-axis-census.selftest: object292 coaxial (${faces.length} collar faces, ${dark.length} seated dark), planted 4 mm lift caught (${lifted.length} faces); fleet R1 ${Object.keys(FLEET).length} ids; seat classes (eccentric, partly set fail; square, facets, net pass; untagged net fails; a floating block and octagon fail, an off-centre block is not held to evenness); evacuator rule drops only enclosed bands (planted 1 mm both ways)`);
