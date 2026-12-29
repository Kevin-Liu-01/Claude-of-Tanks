# Mobile controls

How the battle's touch controls and the phone controller (`/pad`) look, aim and take a thumb. Owner:
`src/ui/touchControls.ts` (the touch kit), `src/ui/touchHitAreas.ts` (hit areas, both surfaces),
`src/ui/touchThumbZones.ts` (the thumb zones' planner), `src/ui/battleHudLayout.ts` and `battleHudLayout.css` (where the
HUD's tiles stand), `src/pad/padLayout.ts` and `padPage.ts` (the phone controller's panel, docs/PHONE-CONTROLLER.md).
Release 283, lane mobile-controls-283.

Kevin, 2026-12-08: "for the mobile controllers, make it so that looking around actually follows the direction your finger
swipes instead of reverse, and make they layout a lot cleaner and do the thing where hitboxes are larger than the actual
buttons so theyre easier to hit, and move the buttons for stuff into better places"

## Looking: a swipe turns the view its way

Kevin, 2026-12-08, asked which way he meant: swiping right turns the view right, on both surfaces, the battle's touch
layout and the phone controller (`/pad`). That's a trackpad's and a mouse's convention: drag right and the view turns
right, so the battlefield slides left under the finger. Drag up and the view looks up.

- The battle's touch layout already worked this way, and 283 keeps it. The aim pad and the FIRE thumb's drag hand the
  finger's own delta to `input.addVirtualAim`, the mouse's entry. There's no setting for the other way.
- `/pad` sends the finger's delta in the controller's frame (`src/pad/padPage.ts` aimMove, through `frameDelta` for a
  phone held sideways), and `src/pad/padDesk.ts` hands it to the same `input.addVirtualAim`.
- Invert vertical aim applies on top, as it does for a mouse.

### The view waits for the turret

Kevin, 2026-12-08: "when i swipe right the tanks turret turns left". The view turned right, but a `/pad` flick (the
sight's speed curve, up to 5×) swung it about 160° in an eighth of a second. The turret slews at its own rate, so it drew
far behind the view and leaned left on screen while it caught up. A slow swipe never showed it.

On the phone surfaces the view now stays within 30° of the turret (`src/engine/phoneAimLead.ts` `PHONE_LEAD_CAP_RAD`).
`input.ts` keeps the phone's share of each look delta apart (`InputVector.vx`, from `addVirtualAim`), and
`cameraRig.ts` holds that share at the cap. A flick past it turns the view as far as the cap, and the turret
catches up behind it. A lead already past the cap (the hull turned under the gun) only closes. The mouse and a gamepad
are not capped. Free look lifts the cap: the view is meant to leave the gun then. On a casemate hull the gun's travel arc stops the turret, so a phone's
view reaches at most the arc's end plus 30°.

### Free look on touch

Kevin, 2026-12-08: "yes add a free look button for touch". The battle's touch kit has a FREE LOOK button. Holding it is
desktop free look: the `freeLook` action through `input.pressVirtual`, so the view leaves the gun, the gun holds
(`aimLocked`) and the lead cap is off. Accessibility's Hold / Toggle applies, as it does to the key. On release nothing
new happens: the view stays and the gun swings onto it, as on desktop. The left thumb holds it while the right one swipes
the sight, the way a left hand holds Alt, so it heads the stick's arc on a phone and stands beside the stick on a tablet.
It is seated as its whole hit box, so no other control's hit box meets it. An aerial view hides it.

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

The phone controller installs the same router over its own keys and FIRE (`src/pad/padLayout.ts`
`PAD_CONTROL_SELECTOR`), standing down over its options modal and couch mode's briefing. FIRE's collar becomes FIRE's,
and a touch in the 6 px gap between two column keys goes to the nearer.

## Layout: thumb zones

A phone (`[data-cot-width='phone']` or a short landscape) seats its controls round the two places the thumbs rest: the
stick bottom-left and FIRE bottom-right. `src/ui/touchThumbZones.ts` plans the seats; `battleHudLayout.ts` measures the
screen and hands the plan to the CSS as custom properties (`--hud-ammo-x/-y`, `--hud-scope-x/-y`, `--hud-jump-x/-y`, a
consumable's `--hud-seat-x/-y`, ...). Tablets keep their layout; held either way,
the speedometer stands over the stick, clear of FREE LOOK beside it.

- **The right thumb's arc.** From FIRE's top round, sweeping left, ring after ring, in the order the thumb wants them
  nearest: the mode's moves (rocket jump, Turbo, air spin), one seat kept for a mode's heavy move (Sword Tanks), then the
  ammunition, AUTO AIM and SCOPE. A part a mode hides leaves no hole; the ones after it close up.
- **The left thumb's arc.** From the stick's top round toward its right: FREE LOOK, then the consumables, then the smoke.
- **The systems** (ATGM, reload, roof gun, drone) stand in the right edge's column on top of the right thumb's cluster.
  Where the cluster leaves them no row under the toolbar (844x300 in a jump mode, 568x320, 568x256), they stand in one
  row beside the toolbar's menu button instead, and Support's dock beside them: the row ran under the menu button and
  the roof gun could not be pressed.
- **Rare switches fold away.** The lights are a button in the phone's toolbar menu, next to sound, graphics and settings,
  shown when the tank has lights. Tablets and desktops keep the lights tile.
- Every seat keeps a 10 px gap from every other seat, from both thumbs' rests and from the instruments (map, hull plate,
  speedometer, toolbar, score), and stays inside the safe area.
- Each thumb owns its half of the screen: no right-thumb seat crosses the midline and no left-thumb seat does. In a
  portrait phone the arcs climb instead of meeting in the middle.
- The right thumb's actions stay within 170 px of FIRE's centre.
- **The sight's strip stays clear.** No seat stands in the strip round the sight (`sightStrip`): from 100 px over the
  sight to 50 px under it, toward the stick as far as the sight's ring and one hull bar past it, toward FIRE as far as the
  target plate's column. No seat climbs higher on the screen either. The target plate and the hull bars over the tanks
  near the sight draw there, and a bar with no clear seat hides: at 375x667 the left arc took the near ally's bar seat.
  The strip's edges already hold a bar's gaps, so a seat may touch it.
- **What yields, in order**, where the left kit does not fit outside the strip, each only by the planner's own fit test:
  1. The speedometer leaves (375x667, 568x320).
  2. The map shrinks, only as far as the kit needs (568x320: 106 px to 47 px), and the objective under it rises with it.
  3. The consumables after the first fold into a tray: one tile with a plus that opens them in a row. It works like the
     toolbar's fold (it opens on a tap, closes on a second tap, after a pick or after 5 seconds). The tray's tile is the
     left arc's last seat, or the right arc's next seat where the left arc holds none. The open row stands beside the
     tile (toward the screen's middle, then up, down, outward), else the nearest row that fits; it never enters the
     strip.

  At 667x375 the speedometer leaves too, for the alert's band under the sight.

  FREE LOOK and the first consumable never fold. Where FREE LOOK's hit box fits nowhere, it keeps its seat alone (568x256).
  The left arc tries whole rings first, as before, and rings 4 px apart only where whole rings do not hold the kit, so a
  window with room keeps its seats (844x390 is unchanged).

- **Every button has a seat.** Where the arcs leave one out, or put one in the alert's band between the sight and the hull
  plate, the planner tries again, in this order, and takes the first try that holds the whole kit in the right thumb's
  170 px:
  1. The arcs, round the alert's band.
  2. The right thumb's kit packed anywhere in its reach. The open ammunition's row stays off the stick, the instruments
     and the moves, and the left kit goes round it.
  3. The same with 44 px buttons and the midline 16 px further left (320x568 always, 568x256 in a jump mode).

  Before 2026-12-29 a control with no seat stood in the screen's top-left corner: at 320x568, 360x640, 568x256 and
  568x320, a jump button, SCOPE, AUTO AIM or the ammunition.

`src/ui/touchThumbZones.selftest.mjs` checks these rules on four phone screens and four kits (standard, Turbo Ball, Sword
Tanks, drone). It checks the strip, the open tray and the yields at 375x667, 390x844, 568x320, 844x390, 568x290 and
568x256 (every control seated, none at the corner, none overlapping), that 844x390 keeps head's plan, and one height
each side of each yield's threshold. At 320x568, 360x640, 375x667, 568x256, 568x320, 667x375 and 844x300, with and
without the jump modes' three moves, it checks that every control is seated, clear of the instruments, the alert's band
and the open ammunition, and which of them take the 44 px kit or the row beside the menu button. The thresholds:

| Yield | Window family | Kept from |
| --- | --- | --- |
| The speedometer | 390 px wide portrait | 837 px tall |
| The tray | 390 px wide portrait | 758 px tall (no tray) |
| The map | 568 px wide landscape | 426 px tall |

Its controls:
- Without the strip, a tile takes the 375x667 bar seat.
- With the speedometer kept, 390x800 folds its tiles into a tray.
- Without the tray, the arc at 375x667 holds fewer than four tiles.
- A strip a bar past the ring toward FIRE too leaves 568x290 a control unseated.
- Without the strip, the open tray enters it at 375x667 and 568x256.

The phone controller (docs/PHONE-CONTROLLER.md "Controls") changed too:

- The sight's keys go on an arc round FIRE with the same planner (`padLayout.ts` `padGunSeats`): the first straight over
  FIRE, then toward the sight's middle and round under it, nearest first: the scope, the lock, the look, the zoom. The
  lock came from the top of the right column, the longest reach from FIRE. The reticle moves to the sight's free part.
- The top strip goes: Pause and Options stand in the drive pad's top corner, and the link shows a chip only when it is
  bad. The deck leaves the middle for a row over the sight that holds only the rounds, and the tank's Brake goes, so both
  pads grow (drive and sight). Column and deck keys draw a narrow plate inside a full-cell hit box, and wear the badge and shell
  hues.

`src/pad/padLayout.selftest.mjs` checks the arc on three sights, both hands and every mode, with an 88 px reticle on
each, and that no mode keeps a Brake; `src/ui/tokens/shellColours.selftest.mjs` checks the shell hues against the badge,
accent and danger hues in every colour-vision view.

## Receipts

Each takes `--port=<n>` (bind `$COT_CAPTURE_PREVIEW_PORT` under the render lock) and `--out=<dir>`. `--root=<checkout>`
serves another tree, such as a base checkout for the before frames and the controls.

- `tools/touch-look-direction.browser.mjs`: real touch drags on the aim pad and FIRE in a live battle. A right drag must
  leave a pinned world point to the left (the view turned right) and turn the turret right; an up drag must leave it
  lower. `--control` negates `input.addVirtualAim` in the page and must fail.
- `tools/pad-look-direction.browser.mjs`: the same reading for the phone controller. A desktop page and an emulated phone
  pair through the local pad service; drags run along the frame's own axes in landscape, portrait turned a quarter, and
  portrait with Flip; it also reads invert-Y's default. `--control` must fail every direction check.
- `tools/pad-hit-areas.browser.mjs`: the phone controller's keys and FIRE on a paired phone in a live battle, landscape
  and portrait: hit boxes of at least 56 px, centres their own, a real touch in each ring presses its key, FIRE's collar
  fires, a drag deep in the sight still aims. `--mode=sword_tanks` checks that mode's panel (a wider shell deck, a narrower
  sight). `--root=<checkout>` serves another tree; a base checkout fails the ring. No two hit boxes overlap.
  `--areas-from=<report>` fails a pad smaller than in an earlier run's report.
- `tools/pad-key-hues.browser.mjs`: `/pad` stills in landscape and portrait, read from drawn pixels: each key's glyph is
  drawn in its own hue, at 3:1 on its plate, and its word at 4.5:1; every cap word whole at 80% of its size or more, also
  in the locale with the longest cap word. `--control=ink` (no hue) and `--control=unlift` (crew and fire 3:1) must fail.
- `tools/pad-turret-follow.browser.mjs`: a right flick on `/pad` and on the battle's touch aim pad (a turreted hull and a
  casemate), read every drawn frame
  from the camera and the gun (`rig_gun` to `rig_muzzle`). The gun never trails the view by more than the cap, its world
  path goes right, and the view still turns right. Holding free look on `/pad` or the battle kit's button lifts the cap;
  on the kit the gun holds while it is held, and on release the view stays while the gun swings onto it. Two controls must fail:
  `--root=<base checkout>`, and `--control=uncapped` (the phone's share zeroed in the page).
- `tools/pad-pair.mjs`: the /pad receipts' paired phone in a solo battle (the pairing service, Connect Phone, Start).
- `tools/look-direction-pin.mjs`: the two direction receipts' shared reading (the pinned point, the control, the checks).
- `tools/touch-hit-areas.browser.mjs`: every visible touch control in a live battle has a hit box of at least 56 px, owns
  its centre, and hears a real touch in the ring between its drawing and its hit box. FREE LOOK's hit box meets no other
  control's. A base checkout fails it.
- `tools/touch-layout-stills.browser.mjs`: live-game stills per screen and mode, with every control's drawn box
  (`controls.json`). Also `--safe-area=t,r,b,l` for a notch, and `--url=<origin>` to warm a running play server.
- `tools/touch-layout-fixture.browser.mjs`: the same layout on the HUD fixture page (no WebGL), with drawn and hit boxes
  outlined: fast iteration on placement.
