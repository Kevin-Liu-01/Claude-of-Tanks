// national-realism-280 (owner 2026-11-30: "redesign the bars m, bulat m, bastion m, and zoria to look more realistic"):
// the lane's pass rule, read off the drawn geometry (the lane's gap table, Wikimedia Commons photographs):
//  1. width: the hull's drawn width (the field net left out) is the real vehicle's published width plus the named kit
//     that stands out past it, and, where the fleet base vehicle itself is drawn wider than the real one (Main's ruling
//     2026-11-30: a finding, not fixed here), that named excess;
//  2. the turret is the base vehicle's own (its donor row), its gun mount the base vehicle's own width (the cast concepts'
//     0.84 m external shield is gone);
//  3. each kit row of the gap table is the first thing a ray meets at its photo position;
//  4. the roof weapon stands on the commander's cupola (its seat within 0.15 m of the cupola's top).
// Run against the pre-lane build (integ/280 ea6f4bdba8) every id fails rows 1-3.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createTank } from './tankFactory.ts';
import { betweenBuilds } from '../../tools/build-loop-yield.mjs';

const T80U_RAISE = 1.55158 + .065, B3M = 1.52948397398, B3 = 1.457100315;
/** Published widths (lane notes: Wikipedia T-80 infobox, Foss 2005; Army Recognition T-72B3/B3M). */
const REAL = { t80u: 3.603, t72: 3.59 };
const ROWS = {
  t80u_bars_m: {
    donor: 't80u', width: REAL.t80u + 2 * .093, widthWhy: 'the Relikt skirt boxes with their lids (2 x 0.093 m past the apron\'s 1.80 m foot)',
    probes: [
      ['B1 Relikt box in a cheek seat, front top high (K-5 falls to 1.67)', [-1.284, 4, .995], [0, -1, 0], /^turretExternalArmor/, (p) => p.y > 1.80 && p.y < 1.94],
      ['B2 Relikt box on the turret flank', [-4, T80U_RAISE + .19, -.49], [1, 0, 0], /^turretExternalArmor/, (p) => p.x < -1.25],
      ['B2 bar cage across the bustle (on a bar)', [.649, T80U_RAISE + .30, -7], [0, 0, 1], /^turretDetail/, (p) => p.z > -2.10 && p.z < -1.90],
      ['B3 Sosna-U box over the 1G46 seat', [.733, T80U_RAISE + .80, 7], [0, 0, -1], /^turret(Detail|Dark|Glass)/, (p) => p.z > .40 && p.z < .56],
      ['B4 louvred sensor box on its rear mast', [.40, 5, -1.028], [0, -1, 0], /^turret(Detail|Dark)/, (p) => p.y > 2.45],
      ['B5 Relikt boxes on the armoured skirt', [6, 1.10, 1.5], [-1, 0, 0], /^hullExternalArmor/, (p) => p.x > 1.75],
      ['B5 slat bars over the skirt rear run', [6, 1.15, -2.45], [-1, 0, 0], /^hullDetail/, (p) => p.x > 1.82],
      ['B5 slat cage past the stern (on a bar)', [.81, 1.15, -8], [0, 0, 1], /^hullDetail/, (p) => p.z < -3.65],
    ],
  },
  t80u_zoria: {
    donor: 't80u', width: REAL.t80u + .01, widthWhy: 'nothing past the apron foot (the skirt bricks stand inside it)',
    probes: [
      ['Z1 Nizh box in a cheek seat, its top flat (front quarter)', [-1.284, 4, .995], [0, -1, 0], /^turretExternalArmor/, (p) => Math.abs(p.y - (1.905 + .065)) < .03],
      ['Z1 Nizh box in a cheek seat, its top flat (back quarter)', [-1.22, 4, .835], [0, -1, 0], /^turretExternalArmor/, (p) => Math.abs(p.y - (1.905 + .065)) < .03],
      ['Z1 Nizh box on the turret flank', [-4, T80U_RAISE + .19, -.43], [1, 0, 0], /^turretExternalArmor/, (p) => p.x < -1.25],
      ['Z2 Nizh chevron plate on the glacis', [.40, 5, 2.24], [0, -1, 0], /^hullExternalArmor/, (p) => p.y > 1.30],
      ['Z3 brick on the skirt top', [6, 1.38, .54], [-1, 0, 0], /^hullExternalArmor/, (p) => p.x > 1.70],
      ['Z4 the net over the overhead screen (its +x side, out of the cradle\'s sweep)', [1.0, 5, .322], [0, -1, 0], /_ghillie_turret_net/, (p) => p.y > T80U_RAISE + .78 && p.y < T80U_RAISE + 1.10],
      ['Z5 the searchlight by the gun, lensed', [.5355, 1.756 + .065, 7], [0, 0, -1], /^turretGlass/, () => true],
    ],
  },
  t72b3m_bulat_m: {
    donor: 't72b3m_2016', width: REAL.t72 + 2 * .062 + .32,
    widthWhy: 'the Relikt skirt boxes (2 x 0.062 m past the hull) and the fleet t72b3m_2016 hull itself, drawn 3.91 m (0.32 m over the real 3.59; a finding, not fixed here)',
    probes: [
      ['U3 cope cage: a grille bar of the sloped roof', [.61, 5, -.80 + .1143], [0, -1, 0], /^turret(OpenLattice|Detail)/, (p) => Math.abs(p.y - (B3M + .006 + 1.16 + 1.50 * .18 / 2.65)) < .04],
      ['U3 cope cage slopes: its front is lower than the bar above the bustle', [.61, 5, .62 + .1143], [0, -1, 0], /^turret(OpenLattice|Detail)/, (p) => p.y < B3M + .006 + 1.20],
      ['U4 the 30 mm station on the commander\'s cupola', [-.627, 5, -.358 + .1143], [0, -1, 0], /./, (_p, hit) => /Grom/.test(ancestry(hit.object))],
    ],
  },
  t72b3_bastion_m: {
    donor: 't72b3', width: REAL.t72 + 2 * .09, widthWhy: 'the fleet t72b3\'s front skirt containers (2 x 0.09 m past the rubber)',
    probes: [
      ['T3 tarpaulin roof on posts', [.70, 5, -.30 + .0656], [0, -1, 0], /^turretCloth/, (p) => p.y > B3 + 1.0],
      ['T4 the drum-fed station on the raised cupola ring', [-.614, 5, -.499 + .0656], [0, -1, 0], /./, (_p, hit) => /Rys/.test(ancestry(hit.object))],
    ],
  },
};

/** The widest gun-mount mesh across x (the mantlet or shield that pitches with the gun). */
function mountWidth(tank) {
  let w = 0;
  tank.root.getObjectByName('rig_gun')?.traverse((o) => {
    if (o.isMesh && /^gunMount/.test(o.name)) { const b = new THREE.Box3().setFromObject(o); w = Math.max(w, b.max.x - b.min.x); }
  });
  return w;
}
const BASE_MOUNTS = new Map();
function baseMount(id) {
  if (!BASE_MOUNTS.has(id)) {
    const t = createTank(id, null, { proceduralOnly: true, quality: 'high', geometryReceipt: true, camoSeed: 4242 });
    t.root.updateMatrixWorld(true); BASE_MOUNTS.set(id, mountWidth(t)); t.dispose();
  }
  return BASE_MOUNTS.get(id);
}
function ancestry(o) { const names = []; for (let p = o; p; p = p.parent) if (p.name) names.push(p.name); return names.join('/'); }

const failures = [];
for (const [id, row] of Object.entries(ROWS)) {
  await betweenBuilds();
  const tank = createTank(id, null, { proceduralOnly: true, quality: 'high', geometryReceipt: true, camoSeed: 4242 });
  try {
    tank.root.updateMatrixWorld(true);
    const meshes = [], hull = new THREE.Box3(), turret = tank.root.getObjectByName('rig_turret');
    const under = (o, g) => { for (let p = o; p; p = p.parent) if (p === g) return true; return false; };
    tank.root.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      meshes.push(o);
      if (!/_ghillie_/.test(o.name) && !under(o, turret)) hull.union(new THREE.Box3().setFromObject(o));
    });
    // 1. width
    const width = hull.max.x - hull.min.x;
    if (!(width <= row.width + 1e-6)) failures.push(`${id} width ${width.toFixed(3)} m > ${row.width.toFixed(3)} (real + ${row.widthWhy})`);
    // 2. the base vehicle's turret, no external mantlet shield
    const donor = turret?.userData.nationalDonorTurret?.donor;
    if (donor !== row.donor) failures.push(`${id} turret donor ${donor} (want ${row.donor})`);
    const mount = mountWidth(tank), own = baseMount(row.donor);
    if (!(Math.abs(mount - own) <= .01)) failures.push(`${id} gun mount ${mount.toFixed(3)} m wide, the ${row.donor}'s own ${own.toFixed(3)} (an external shield?)`);
    // 3. the kit rows, first hit
    const ray = new THREE.Raycaster();
    for (const [what, origin, dir, bucket, where] of row.probes) {
      ray.set(new THREE.Vector3(...origin), new THREE.Vector3(...dir));
      const dressing = bucket.source.includes('ghillie');
      const hit = ray.intersectObjects(meshes.filter((m) => dressing || !/_ghillie_/.test(m.name)), false)[0];
      const p = hit?.point;
      if (!hit || !bucket.test(hit.object.name) || !where(p, hit)) {
        failures.push(`${id} ${what}: first hit ${hit ? `${ancestry(hit.object)} at ${p.toArray().map((v) => v.toFixed(3)).join(', ')}` : 'nothing'}`);
      }
    }
    // 3b. the Zoria's net lies on its screen (the ghillie receipt's roof-cage rule, for this screen): no edge of the net
    // passes into the screen's frame, rails or bars (32 did before the net rested on them, zoriaDonorKit.ts restOnProbeM)
    if (id === 't80u_zoria') {
      let net = null; const lattice = [];
      tank.root.traverse((o) => { if (!o.isMesh) return; if (/_ghillie_turret_net$/.test(o.name)) net = o; if (/^turretOpenLattice/.test(o.name)) lattice.push(o); });
      if (!net || !lattice.length) failures.push(`${id} no turret net or screen lattice`);
      else {
        const pos = net.geometry.getAttribute('position'), index = net.geometry.index, n = index ? index.count : pos.count;
        const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), edgeRay = new THREE.Raycaster(), seen = new Set();
        let crossings = 0, first = null;
        for (let k = 0; k + 2 < n; k += 3) {
          const tri = [0, 1, 2].map((i) => (index ? index.getX(k + i) : k + i));
          for (const [i, j] of [[0, 1], [1, 2], [2, 0]]) {
            const key = `${Math.min(tri[i], tri[j])}_${Math.max(tri[i], tri[j])}`;
            if (seen.has(key)) continue; seen.add(key);
            a.fromBufferAttribute(pos, tri[i]).applyMatrix4(net.matrixWorld); b.fromBufferAttribute(pos, tri[j]).applyMatrix4(net.matrixWorld);
            const len = d.subVectors(b, a).length(); if (len < 1e-6) continue;
            edgeRay.set(a, d.normalize()); edgeRay.far = len;
            const h = edgeRay.intersectObjects(lattice, false)[0];
            if (h) { crossings++; first ??= h.point.toArray().map((v) => v.toFixed(3)).join(', '); }
          }
        }
        if (crossings) failures.push(`${id} ${crossings} net edges pass into the screen's frame (first at ${first})`);
      }
    }
    // 4. the roof weapon on the commander's cupola
    const station = turret?.userData.nationalDonorStation;
    if (!station) failures.push(`${id} no remote station on the donor turret`);
    else {
      const [sx, sy, sz] = station.seat, top = new THREE.Raycaster(new THREE.Vector3(sx, 6, sz).applyMatrix4(turret.matrixWorld), new THREE.Vector3(0, -1, 0));
      const cupolaMeshes = []; turret.traverse((o) => { if (o.isMesh && /^turret(Cupola|Hatch|Detail)?$/.test(o.name)) cupolaMeshes.push(o); });
      const h = top.intersectObjects(cupolaMeshes, false)[0];
      const local = h ? turret.worldToLocal(h.point.clone()).y : -Infinity;
      if (!(Math.abs(sy - local) <= .15)) failures.push(`${id} roof weapon seat ${sy.toFixed(3)} vs the cupola's top ${local.toFixed(3)} (> 0.15 m)`);
    }
  } finally { tank.dispose(); }
}
assert.deepEqual(failures, [], `national realism receipt:\n  ${failures.join('\n  ')}`);
console.log('nationalRealism: the Bars-M, Zoria, Bulat-M and Bastion-M stand on their base vehicles\' turrets and hulls at the real width plus named kit, every gap-table kit row is the first hit at its photo position, and each roof weapon sits on its commander\'s cupola');
