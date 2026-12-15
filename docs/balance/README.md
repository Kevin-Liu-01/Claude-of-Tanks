# Deterministic balance range

`npm run balance:simulate` runs curated peer and progression matchups through
the same fixed-step authoritative combat path as a live battle. Each seed is
run from both ends of a flat, obstacle-free range so team order and terrain do
not decide the result. Gun laying, dispersion, shell flight, armor, modules,
fire, ammunition, reloads, and destruction remain active. Each gun lays on the
target's centre of mass (`rangeAimHeight`) through the movement step's own laying,
as a player's or a bot's input lays it, and it lays for the round's drop as the
bots do (`rangeLayPoint`), so a slow round such as the Centurion AVRE's 165 mm HE
strikes the aim point and not a metre below it. Until 285 the range held every
gun at its rest pitch, so rounds struck near the shooter's trunnion height
(`src/vehicles/balanceRangeLay.selftest.mjs` holds the lay, the drop lay and
their controls: `holdGun` and `layForDrop: false`).

- `npm run balance:simulate` prints the current receipt.
- `npm run balance:update` deliberately records an approved tuning pass.
- `npm run balance:check` fails when canonical stats and the recorded receipt
  disagree.
- Changing a tank's stats or a scenario means running `npm run balance:update`
  and committing `docs/balance/deterministic-matchups.json` with the change:
  `tools/balance-matchups.selftest.mjs` runs `--check` in the default tier
  (`npm test`), so a stale or hand-edited receipt fails there. A scenario whose
  band is not the reviewed 0.2-0.8 carries a `ruling` saying why and since when.

Run any two saved vehicles against each other with the same authoritative
range model:

```sh
node tools/balance-matchups.mjs --a=challenger1_mk2 --b=t90a_2004 --seeds=101,211
node tools/balance-matchups.mjs --a=spz_wotan --b=bmpt_t90 \
  --a-shell=2 --b-shell=2 --advance-to=60
```

Shell slots are one-based. `--distance`, `--duration`, and `--advance-to` tune
the range setup; every seed is still run from both ends. The JSON output can be
redirected to a file for an ad hoc receipt. Use `--help` for the complete CLI.

The suite is a regression instrument, not a promise that every tank should win
exactly half its fights. Its reviewed score bands catch gross peer mismatch;
the receipt preserves the more useful win, duration, surviving-HP, and damage
signals for human balance review.
