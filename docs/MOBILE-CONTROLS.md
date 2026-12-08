# Mobile controls

How the battle's touch controls look, aim and take a thumb. Owner: `src/ui/touchControls.ts` (the touch kit),
`src/ui/touchHitAreas.ts` (hit areas), `src/ui/touchThumbZones.ts` (the phone's thumb zones), `src/ui/battleHudLayout.ts`
and `battleHudLayout.css` (where the HUD's tiles stand).
Release 283, lane mobile-controls-283.

Kevin, 2026-12-08: "for the mobile controllers, make it so that looking around actually follows the direction your finger
swipes instead of reverse, and make they layout a lot cleaner and do the thing where hitboxes are larger than the actual
buttons so theyre easier to hit, and move the buttons for stuff into better places"

## Looking: the battlefield follows the finger

Before 283 a touch look drag used the mouse's convention: drag right and the camera turned right, so the battlefield
slid left, against the finger. A 140 px rightward drag moved a fixed world point 99 px left on screen (measured on
17521871a4 by `tools/touch-look-direction.browser.mjs`).

The two conventions:

- **Camera follows the finger.** A mouse, a right stick, World of Tanks Blitz, PUBG Mobile and Call of Duty Mobile all
  work this way. The finger steers a camera you can't touch.
- **The battlefield follows the finger.** Maps, photo spheres and Street View work this way: the finger is on the
  picture and drags it.

On the battle's touch layout the finger is on the battlefield itself, so 283 makes the battlefield follow it. Drag right
and the scene slides right under the finger (the view turns left). Drag up and it slides up (the view tilts down). The
turret follows the view as before.

- One sign in one place: `touchLookDelta` in `src/ui/touchControls.ts`. The aim pad and the FIRE thumb's drag both
  call it. Everything after it (smoothing, sensitivity, invert-Y, the world-yaw sign in input.ts) is unchanged.
- Settings › Gameplay › Touch aim › **Swipe turns the camera** switches back to the mouse convention for players who
  want it (input setting `touchDragCamera`, off by default). Invert vertical aim still applies on top of either.
- The phone controller (`/pad`) keeps the mouse convention. It's a trackpad for another screen, and the finger isn't on
  the picture there.

## Hit areas larger than the drawing

One mechanism for every control, never a size per button (`src/ui/touchHitAreas.ts`):

- A control's hit box is its drawn box grown by 8 px on every side and to at least 56 CSS px each way, about its own
  centre.
- A touch on a control's face is that control's.
- A touch outside every face but inside one or more hit boxes goes to the control with the nearest centre. Where two
  pads overlap, each takes the half nearer its own button, and no pad can take another control's centre.
- A touch in no hit box is the battlefield's: the look pad, the canvas.

The router is one capture-phase `pointerdown` listener on the document, live only on the battle's touch layout. It hands
the touch to its control as that control's own press, at the real point, and moves the pointer's capture to the control.
After that the control's own drag, lift and cancel handlers run as if the touch had landed on its face. The controls are
the touch kit's (stick, round buttons, toolbar, climb rail) and the HUD's tiles (ammunition, consumables, the systems
row, the special action): `TOUCH_CONTROL_SELECTOR`.

## Layout: thumb zones

A phone (`[data-cot-width='phone']` or a short landscape) seats its controls round the two places the thumbs rest: the
stick bottom-left and FIRE bottom-right. `src/ui/touchThumbZones.ts` plans the seats; `battleHudLayout.ts` measures the
screen and hands the plan to the CSS as custom properties (`--hud-ammo-x/-y`, `--hud-scope-x/-y`, `--hud-jump-x/-y`, a
consumable's `--hud-seat-x/-y`, ...). Tablets keep their layout.

- **The right thumb's arc.** From FIRE's top round, sweeping left, ring after ring, in the order the thumb wants them
  nearest: the mode's moves (rocket jump, Turbo, air spin), one seat kept for a mode's heavy move (Sword Tanks), then the
  ammunition, AUTO AIM and SCOPE. A part a mode hides leaves no hole; the ones after it close up.
- **The left thumb's arc.** From the stick's top round toward its right: the consumables, then the smoke.
- **The systems** (ATGM, reload, roof gun, drone) stand in the right edge's column on top of the right thumb's cluster.
- **Rare switches fold away.** The lights are a button in the phone's toolbar menu, next to sound, graphics and settings,
  shown when the tank has lights. Tablets and desktops keep the lights tile.
- Every seat keeps a 10 px gap from every other seat, from both thumbs' rests and from the instruments (map, hull plate,
  speedometer, toolbar, score), and stays inside the safe area.
- Each thumb owns its half of the screen: no right-thumb seat crosses the midline and no left-thumb seat does. In a
  portrait phone the arcs climb instead of meeting in the middle.
- The right thumb's actions stay within 170 px of FIRE's centre.

`src/ui/touchThumbZones.selftest.mjs` checks these rules on four phone screens and four kits (standard, Turbo Ball, Sword
Tanks, drone).
