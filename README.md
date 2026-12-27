# BotArena

[![make.fun](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/JayZhu02/makefun-botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/JayZhu02/makefun-botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

Entry for make.fun bounty **Build BotArena: a replayable duel arena for autonomous bots**:
https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b

A replayable duel arena for bidding bots. First discipline: **sealed-bid
delivery orders**. Static files only — no build step, no network requests,
works offline in desktop Chrome straight from disk.

## How to open

Open `game/index.html` in a browser (double-click it, or `File → Open`).
That's it: `game/index.html` + `game/engine.js` are the whole app.
Screenshot states can be reproduced in a real browser with query params:
`game/index.html?shot=arena`, `?shot=replay`, `?shot=board`, `?shot=compare`.

## The game

- A duel is exactly **30 orders**. Each order needs **1–5 capacity** and has
  a **price cap of 8–28 cents**. Cost is **3 cents per capacity unit**.
- Both bots start each leg with **24 capacity**.
- Per order, each bot sees the order size, the price cap and its own
  remaining capacity, then submits a hidden integer bid or passes.
- A bid is valid iff it is an integer, **strictly above cost** (`3 × size`),
  **not above the cap**, and the bot still has enough capacity.
- The **lowest valid bid wins**; ties go to the fixed seat priority
  (seat 0). The winner spends `size` capacity and earns `bid − cost`.
- The same order sequence is played **twice with seats swapped**. Higher
  total score wins the duel; equal totals are a draw.
- **Deterministic:** same seed + same two bots ⇒ byte-identical duel log.
  The replay view shows the seed and the duel log's short hash.

## Views

1. **Arena** — pick Bot A / Bot B and a seed, play / pause / step through
   the duel order by order; both bids, winner, remaining capacity and the
   live score are visible.
2. **Replay** — reopen a finished duel by seed and step through it; every
   order shows why it was won (lower bid, tie → seat priority, only valid
   bid, no valid bid…). Seed and duel-log hash are shown.
3. **Leaderboard** — all built-in bots, round-robin, every pair in both
   seat orders; W/D/L, league points (win 3, draw 1), average score.
4. **Version comparison** — bot version X vs version Y against the same
   three opponents on the same seeds; score differences plus the list of
   orders whose outcome changed.
5. **Developer** — bot interface documentation and full duel-log
   JSON export / import (import verifies the log hash).

## Built-in bots

| Bot | Behaviour |
| --- | --- |
| Sprint v1 | Low-price volume: bids cost + 1 on everything it can carry. |
| Marge v1 | Margin keeper: only plays orders paying ≥ 2¢ profit per capacity unit. |
| Taktik v1 | Adaptive: cheap while capacity is plentiful vs remaining orders, dearer or pass when scarce. |
| Taktik v2 | Same scarcity idea, holds out for more margin when scarce. |
| Zufall-fix v1 | Seeded pseudo-random: passes ~20%, else bids uniformly in (cost, cap]. Deterministic per seed. |

## Bot interface

A bot is a plain object with a `bid(state)` function returning an integer
bid or `null` (pass):

```js
const myBot = {
  id: "my-bot", name: "MyBot", version: "v1",
  blurb: "What it does, in one line.",
  bid(state) {
    // state = { orderIndex, ordersTotal, ordersRemaining,
    //           size, cap, cost, capacityLeft, startCapacity,
    //           seat, leg, random }   // random: deterministic 0..1
    if (state.capacityLeft < state.size) return null;
    const bid = state.cost + 2;
    return bid <= state.cap ? bid : null;
  }
};
```

Rules for bots: be deterministic — never call `Math.random()` or
`Date.now()`; use `state.random`, which the engine derives from
seed + leg + order + seat + bot id so duels replay exactly.

## Adding a bot

Append your bot object to the `BOTS` array in `game/engine.js`. It
immediately appears in every picker, the leaderboard and the version
comparison. `engine.js` is pure logic (no DOM, no network) loaded with a
plain `<script>` tag, so `file://` works without CORS issues.

## Tests

```sh
node test.mjs
```

Verifies determinism (identical logs), 30 orders / size & cap ranges,
seat swap, bid validity, tie → seat priority, capacity never negative,
leaderboard match counts and league points, version comparison, and
log-hash export/import round-trip.

## Hand-in (`main.ts`)

`main.ts` (Node 22.18+) copies `game/` and `screenshots/` to `/output`
(or `$MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` there with
`buildDossier` from `vendor/makefun-game.ts` (official kit copy, unchanged).

## Screenshots

`screenshots/` holds four 1280×800 shots (live duel, replay, leaderboard,
version comparison). They were rendered locally from real engine runs
(seed 42; seed and duel-log hash readable in shots 1–2) because no
headless browser was available in the build environment; the same states
reproduce in a real browser via the `?shot=…` params above.

## License

MIT — see `LICENSE`.
