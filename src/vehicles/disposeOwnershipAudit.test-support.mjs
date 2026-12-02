// The vehicle's dispose ends every geometry its build drew (battle-growth-281). A geometry three has drawn keeps its
// binding state (bindingStates[geometry.id]: a VAO and its attribute buffers) until geometry.dispose(); one dropped without
// it stays for the page's life, and so does three's geometry count. Battles build and drop vehicles, so a profile part
// that never reaches the vehicle's disposables (P.disposables, the fitting ownership registry or a flagged merge) is GPU
// memory every battle forever: the Challenger 2's pintle MG, the Challenger 3 TD RWS's remote M2, the shtora lenses, the
// Strv 103's tow rope, the Barak whips, the spare-track racks and the ghillie trim were (157 geometries on 30 tanks).
//
// A fleet audit (fleetPass.test-support.mjs), declared LAST in its pass: it disposes the build it checks (the pass's own
// dispose after it is latched). Each BufferGeometry gets a serial at its first setAttribute/setIndex; a tank's build made
// what is newer than the serial its previous tank's check ended at. Per tank:
// - every geometry in the built tree that the build made is disposed by tank.dispose();
// - no tree holds a geometry made before its build (shared stock the vehicle must not end; none today, so a new cache
//   that puts one in a tree is a decision for its owner, named here, not a silent double owner).
import * as THREE from 'three';

let installed = null;
/** The ledger: a serial per geometry (first attribute or index set) and the disposed set. Installed once per process. */
function ledger() {
  if (installed) return installed;
  const proto = THREE.BufferGeometry.prototype;
  const serial = new WeakMap();
  const disposed = new WeakSet();
  let next = 1;
  for (const method of ['setAttribute', 'setIndex']) {
    const original = proto[method];
    proto[method] = function (...args) {
      if (!serial.has(this)) serial.set(this, next++);
      return original.apply(this, args);
    };
  }
  const dispose = proto.dispose;
  proto.dispose = function (...args) { disposed.add(this); return dispose.apply(this, args); };
  installed = { serial, disposed, now: () => next };
  return installed;
}

export function createDisposeOwnershipAudit() {
  const { serial, disposed, now } = ledger();
  let since = now();
  let tanks = 0, geometries = 0;
  return {
    check(id, tank) {
      const made = new Map(), shared = new Map();
      tank.root.traverse((object) => {
        const geometry = object.geometry;
        if (!geometry?.isBufferGeometry) return;
        const at = serial.get(geometry);
        (at !== undefined && at >= since ? made : shared).set(geometry, object.name || object.type);
      });
      try {
        tank.dispose();
        const left = [...made].filter(([geometry]) => !disposed.has(geometry));
        if (left.length) {
          throw new Error(`${id}: ${left.length} of ${made.size} built geometries outlive the vehicle's dispose `
            + `(${[...new Set(left.map(([, name]) => name))].slice(0, 6).join(', ')}): list them with the vehicle `
            + '(P.disposables, ownFittingGeometry) or give the part that swaps them to the vehicle as their owner');
        }
        if (shared.size) {
          throw new Error(`${id}: ${shared.size} geometries in its tree were made before its build `
            + `(${[...new Set(shared.values())].slice(0, 6).join(', ')}): shared stock in a vehicle tree has no rule here yet`);
        }
        tanks++; geometries += made.size;
      } finally { since = now(); }
    },
    finish() {
      if (!tanks) throw new Error('disposeOwnership: no tank checked');
      console.log(`[dispose-ownership] ${tanks} tanks: all ${geometries} geometries their builds drew end with the vehicle`);
    },
  };
}
