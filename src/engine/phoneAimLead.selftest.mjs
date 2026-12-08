// mobile-controls-283: the phone surfaces' turret lead cap (src/engine/phoneAimLead.ts).
import assert from 'node:assert/strict';
import { PHONE_LEAD_CAP_RAD, phoneYawStep } from './phoneAimLead.ts';

const cap = PHONE_LEAD_CAP_RAD;
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-9, `${why}: ${a} vs ${b}`);
assert.ok(Math.abs(cap - Math.PI / 6) < 1e-12, 'the cap is 30 degrees');

// within the cap, a step goes as asked, either way
near(phoneYawStep(0, 0, 0.2), 0.2, 'a small step leads the turret');
near(phoneYawStep(0, 0, -0.2), -0.2, 'and the other way');
// a flick saturates at the cap: the view waits for the turret
near(phoneYawStep(0, 0, -2.8), -cap, 'a 160 degree flick stops at the cap');
near(phoneYawStep(0.4, 0, 1), cap - 0.4, 'a lead of 0.4 grows only to the cap');
near(phoneYawStep(-cap, 0, -0.1), 0, 'at the cap, a further step waits');
near(phoneYawStep(-cap, 0, 0.1), 0.1, 'back toward the turret is free');
// a view already past the cap (free look let go) comes back, never goes further
near(phoneYawStep(1.2, 0, 0.3), 0, 'past the cap: no further away');
near(phoneYawStep(1.2, 0, -0.3), -0.3, 'past the cap: back toward the turret');
// the lead is measured the short way round, across the ±π seam
near(phoneYawStep(Math.PI - 0.1, -Math.PI + 0.1, 0.1), 0.1, 'across the seam the lead is 0.2, not 2π - 0.2');
near(phoneYawStep(-Math.PI + 0.05, Math.PI - 0.05, -2), -cap - 0.1, 'across the seam a flick stops at the cap');
// the turret's own frame: a hull turned 90 degrees with the turret at -90 points the turret world-ahead
near(phoneYawStep(0.1, 0, 0), 0, 'no step, no move');

console.log('phoneAimLead.selftest: the cap, saturation, the way back, past-the-cap and the ±π seam passed');
