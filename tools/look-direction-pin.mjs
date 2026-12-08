// mobile-controls-283: the look-direction receipts' shared reading, for the battle's touch layout
// (tools/touch-look-direction.browser.mjs) and the phone controller (tools/pad-look-direction.browser.mjs).
//
// Kevin 2026-12-08: a swipe right turns the view right, on both surfaces (docs/MOBILE-CONTROLS.md "Looking"). Both
// read the same thing from what is drawn. Before a drag, the world point 80 m down the camera's view is pinned. After
// it, the drawn camera projects that point to the screen. A view that turned right leaves the point to the LEFT of where
// it was, and a view that looked up leaves it LOWER. The control negates input.addVirtualAim in the page, the one seam
// both surfaces end in (the touch kit's aim pad and FIRE drag, and padDesk.ts's mapper), and must fail every check.

/** How far the pinned point must travel, in CSS px of the game screen, for a 140 px or 70 px drag to count. */
export const LOOK_TURN_MIN_PX = 20;
export const LOOK_PITCH_MIN_PX = 4;

/** Pin the world point 80 m down the drawn camera's view. */
export function pinLook(page) {
  return page.evaluate(() => {
    const cam = window.__DEBUG.camera;
    const dir = new cam.position.constructor();
    cam.getWorldDirection(dir);
    const p = cam.position.clone().addScaledVector(dir, 80);
    window.__LOOK_PIN = { x: p.x, y: p.y, z: p.z };
  });
}

/** Where the drawn camera puts the pinned point now (CSS px), and the player's turret yaw. */
export function readLook(page) {
  return page.evaluate(() => {
    const D = window.__DEBUG, cam = D.camera, w = window.__LOOK_PIN;
    cam.updateMatrixWorld();
    const v = new cam.position.constructor(w.x, w.y, w.z).project(cam);
    return { sx: (v.x + 1) / 2 * innerWidth, sy: (1 - v.y) / 2 * innerHeight, turretYaw: D.game.player.state.turretYaw };
  });
}

/** The control: every look delta enters input.addVirtualAim negated, a sign-flipped build at the shared seam. */
export function negateAimSeam(page) {
  return page.evaluate(() => {
    const input = window.__DEBUG.input;
    const add = input.addVirtualAim.bind(input);
    input.addVirtualAim = (dx, dy) => add(-dx, -dy);
  });
}

/** Raw aim with no smoothing tail, invert-Y off: the receipts read the convention itself. */
export function rawLookSettings(page) {
  return page.evaluate(() => Object.assign(window.__DEBUG.input.getSettings(), { aimSmoothing: 0, invertY: false }));
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The checks for a right drag (from `a0` to `a1`): the point moves left, the turret turns right (yaw decreases). */
export function rightTurnChecks(check, surface, a0, a1, dragPx) {
  const dsx = a1.sx - a0.sx, dyaw = wrap(a1.turretYaw - a0.turretYaw);
  check(`${surface}: a right drag turns the view right (the pinned point moves left)`, dsx < -LOOK_TURN_MIN_PX,
    `pinned point dx ${dsx.toFixed(1)} px for a ${dragPx} px drag`);
  check(`${surface}: the turret follows the view right (yaw decreases)`, dyaw < -0.01, `turret dYaw ${dyaw.toFixed(4)} rad`);
}

/** The check for an up drag: the view looks up, so the pinned point moves down the screen. */
export function upLookCheck(check, surface, b0, b1, dragPx) {
  const dsy = b1.sy - b0.sy;
  check(`${surface}: an up drag looks up (the pinned point moves down)`, dsy > LOOK_PITCH_MIN_PX,
    `pinned point dy ${dsy.toFixed(1)} px for a ${dragPx} px drag`);
}
