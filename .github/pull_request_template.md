## What and why

<!-- What changes, and the problem it fixes. -->

## Checks

- [ ] `npm test`, `npm run typecheck`, `npm run lint -w web`, web build pass
- [ ] No secrets, service keys or `NEXT_PUBLIC_` / `EXPO_PUBLIC_` keys added; no video or personal data in fixtures

## Referee changes only (skip if this PR does not change how reps are counted)

Thresholds are PROPOSALS: see `docs/referee-merge-gate.md`.

- [ ] `REFEREE_VERSION` bumped
- [ ] Does this **loosen** a rule (accept more reps)? If yes: full negative set run again, 10 new negatives added for this rule, tried in practice mode first
- [ ] 60+ locked negative clips: **0 false accepts**
- [ ] Idle footage: **0 phantom reps**
- [ ] Legal positives: exact >= 90%, within ±1 >= 98%, **over-count = 0**
- [ ] Under-count <= 5%
- [ ] Synthetic stress (noise, dropout, fps 15-30, mirror, tempo ±20%) never raises the count
- [ ] Compared with the previous `main`: exact count not lower by more than 1 point; every changed clip listed below with the reason
- [ ] Determinism: same clip twice, identical result
- [ ] Real-phone smoke test: 10 normal, 10 slow, 5 knee (0 counted), 1 walk-out, 1 screen replay

`npm run referee:eval` output (before / after):

```
```

Changed clips and why:
