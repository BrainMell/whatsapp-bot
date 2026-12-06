# Christmas event: rate rework PROPOSAL (nothing implemented yet)
Window: Dec 6 11:00 -> Dec 31 24:00 = 613 h (25.5 days). Targets: exactly 6 Tier 5 + 1 Tier 6. Tier 6 never before Dec 25 00:00.

## 1. What the current config actually does (`spinEvent.js` DEFAULTS)
- Every spin is 60% nothing, **then 40% straight into a T5 while any T5 remains** -> the six T5 cards are gone in about 15 spins, not 25 days.
- `forceT5At: 80` / `forceT6At: 200` (global spin numbers) award a T5 / the **T6 at spin 200 regardless of date** -> breaks the Dec 25 rule.
- Legendary tokens (Dec 15-18, Dec 27-30) are tracked in `legWon`, outside `capT5`, so T5 cards can total 6 + 2 = 8.
- Tokens: 1 in 40 per claim, max 8 per GC per day. With ~72 spawns/GC/day (10-30 min, avg 20) and ~80% claimed that is only **1.4 tokens per GC per day** (about 6 per day across 4 GCs).

## 2. Token economy (more spins)
tokens per GC per day = min(cap, spawns/day x claim rate x drop chance); spawns/day = 1440 / 20 min = 72.
| | drop chance / claim | cap per GC/day | tokens per GC/day | 4 GCs/day | spins until Dec 31 (25.5 d) |
|---|---|---|---|---|---|
| current | 1/40 | 8 | 1.4 | 5.8 | about 150 |
| **proposed** | **1/6** | **12** | **9.6** | **38** | **about 980** (3 GCs: about 740) |
Spawn interval stays 10-30 min (it is not the bottleneck). Per-player daily spin cap stays 3 (a spinner would need 13 players spinning 3x a day to use 38 tokens, so the cap does not bind).

## 3. Win rates from a global prize counter (no per-player limits)
Prizes are a **global queue**, not rolled per spin, so the totals are exact:
- **T5: 6 prizes.** The window Dec 6 12:00 -> Dec 31 12:00 is cut into 6 equal slices (4.2 days each). Each slice gets one hidden arm time chosen at random inside it.
- **T6: 1 prize.** One arm time chosen at random between Dec 25 00:00 and Dec 29 23:00, so it cannot exist before Christmas.
- Once a prize is armed, each spin by a not-yet-winner wins it with `p = 1 / max(3, expected eligible spins in the next 8 h)` (about 5-15%). Unarmed = 0%. A player who has won anything has 0% from then on (can keep spinning).
- Deadline: an armed prize unclaimed by its slice end (+12 h grace, T6 by Dec 31 16:00) goes to the next eligible spin, so the event always finishes with 6 + 1.
- Average over the event: **7 wins in about 980 spins = 0.7% of spins** (T5 about 0.6%, T6 about 0.1%). Spins that fall outside an armed window are plain losses.

## 4. Monte Carlo (400 runs each, evening-heavy day curve, 20 min spawns, 80% claimed)
| scenario | spins | all 7 delivered | any prize deadline-forced | T6 before Dec 25 | T5 wins p10 / p50 / p90 | median gap between T5s |
|---|---|---|---|---|---|---|
| 4 GCs, 40 players, expected | 990 | 100% | 14% | 0 | Dec 10 / Dec 20 / Dec 30 | 4.2 d |
| half activity | 495 | 100% | 13% | 0 | Dec 10 / Dec 20 / Dec 30 | 4.2 d |
| +60% activity | 1580 | 100% | 14.5% | 0 | Dec 10 / Dec 20 / Dec 30 | 4.2 d |
| 3 GCs, 25 players | 519 | 100% | 14% | 0 | Dec 10 / Dec 20 / Dec 30 | 4.2 d |
| 4 GCs, 120 players | 989 | 100% | 12.5% | 0 | Dec 10 / Dec 20 / Dec 30 | 4.2 d |
T6 lands Dec 25 18:00 (p10), Dec 28 09:00 (median), Dec 30 16:00 (p90). A plain constant-odds model needs ~25% of runs to be rescued by a forced last-18 h window and drags the last T5 to Dec 30; the slot scheme spreads wins evenly regardless of activity.

## 5. Decisions needed before implementing
1. **Legendary tokens**: count them inside the six T5 (then the wheel has 4 T5 slices + 2 legendary), or extra? (Recommended: inside the six, so the total is exactly 6.)
2. Is it fine that spins outside an armed window are 0% (hidden jackpot timing) instead of a flat visible percentage?
3. How many card-active GCs and active spinners do you really have (you said 3 or 4)? Rates adapt to the measured spin rate, but the token cap and drop chance assume 3-4 GCs.
4. Prizes already given out so far this event (read from the DB at deploy; the queue only fills the remainder).
5. End time: Dec 31 23:59 UTC (Ghana)?
