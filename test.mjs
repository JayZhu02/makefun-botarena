// BotArena engine tests — run: node test.mjs
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const E = require("./game/engine.js");

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log("ok -", name);
}

// 1. Determinism: same seed + same bots => identical log, byte for byte.
check("same seed + bots produce identical duel log", () => {
  const a = E.runDuel("marge", "taktik", 42);
  const b = E.runDuel("marge", "taktik", 42);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(a.hash, b.hash);
  const c = E.runDuel("zufall-fix", "sprint", "arena-7");
  const d = E.runDuel("zufall-fix", "sprint", "arena-7");
  assert.equal(JSON.stringify(c), JSON.stringify(d));
  assert.notEqual(E.runDuel("marge", "taktik", 43).hash, a.hash);
});

// 2. Exactly 30 orders, sizes 1-5, caps 8-28, cost 3/unit.
check("30 orders with size 1-5, cap 8-28, cost = 3*size", () => {
  for (const seed of [1, 42, 999, "x"]) {
    const orders = E.generateOrders(seed);
    assert.equal(orders.length, 30);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5, `size ${o.size}`);
      assert.ok(o.cap >= 8 && o.cap <= 28, `cap ${o.cap}`);
      assert.equal(o.cost, 3 * o.size);
    }
  }
});

// 3. Seat swap: same order sequence twice, seats exchanged.
check("two legs, same orders, seats swapped", () => {
  const log = E.runDuel("sprint", "zufall-fix", 42);
  assert.equal(log.legs.length, 2);
  assert.deepEqual(log.legs[0].seats, ["sprint", "zufall-fix"]);
  assert.deepEqual(log.legs[1].seats, ["zufall-fix", "sprint"]);
  for (let leg = 0; leg < 2; leg++) {
    assert.equal(log.legs[leg].rounds.length, 30);
    log.legs[leg].rounds.forEach((r, i) => {
      assert.equal(r.size, log.orders[i].size);
      assert.equal(r.cap, log.orders[i].cap);
    });
  }
  // totals are the sum over both legs, by bot (not by seat)
  assert.equal(log.totals.botA,
    log.legs[0].scoresBySeat.seat0 + log.legs[1].scoresBySeat.seat1);
  assert.equal(log.totals.botB,
    log.legs[0].scoresBySeat.seat1 + log.legs[1].scoresBySeat.seat0);
  const expectWinner = log.totals.botA > log.totals.botB ? "sprint"
    : log.totals.botB > log.totals.botA ? "zufall-fix" : "draw";
  assert.equal(log.winner, expectWinner);
});

// 4. Bid validity rules.
check("bid validity: above cost, at/below cap, integer, capacity", () => {
  const order = { index: 0, size: 2, cap: 20, cost: 6 };
  assert.equal(E.validateBid(7, order, 24).valid, true);   // cost+1
  assert.equal(E.validateBid(20, order, 24).valid, true);  // at cap
  assert.equal(E.validateBid(6, order, 24).valid, false);  // == cost
  assert.equal(E.validateBid(5, order, 24).valid, false);  // below cost
  assert.equal(E.validateBid(21, order, 24).valid, false); // above cap
  assert.equal(E.validateBid(7.5, order, 24).valid, false);// non-integer
  assert.equal(E.validateBid(7, order, 1).valid, false);   // capacity 1 < size 2
  assert.equal(E.validateBid(null, order, 24).pass, true); // pass
});

// 5. Winner selection incl. tie -> seat 0, profit and capacity bookkeeping,
//    capacity never negative, across many seeds and pairings.
check("lowest valid bid wins, ties to seat 0, capacity >= 0", () => {
  let ties = 0;
  for (const a of E.BOTS) for (const b of E.BOTS) {
    for (const seed of [3, 42, 1234]) {
      const log = E.runDuel(a.id, b.id, seed);
      for (const leg of log.legs) {
        const spent = [0, 0];
        for (const r of leg.rounds) {
          assert.ok(r.capacityAfter.seat0 >= 0 && r.capacityAfter.seat1 >= 0);
          if (r.valid.seat0 && r.valid.seat1) {
            if (r.bids.seat0 === r.bids.seat1) {
              ties++;
              assert.equal(r.winnerSeat, 0, "tie must go to seat 0");
              assert.match(r.reason, /seat priority/);
            } else {
              assert.equal(r.winnerSeat, r.bids.seat0 < r.bids.seat1 ? 0 : 1);
            }
          } else if (r.valid.seat0 || r.valid.seat1) {
            assert.equal(r.winnerSeat, r.valid.seat0 ? 0 : 1);
          } else {
            assert.equal(r.winnerSeat, null);
            assert.equal(r.profit, 0);
          }
          if (r.winnerSeat !== null) {
            const bid = r.winnerSeat === 0 ? r.bids.seat0 : r.bids.seat1;
            assert.equal(r.profit, bid - r.cost);
            spent[r.winnerSeat] += r.size;
          }
          assert.equal(r.capacityAfter.seat0, 24 - spent[0]);
          assert.equal(r.capacityAfter.seat1, 24 - spent[1]);
        }
      }
    }
  }
  assert.ok(ties > 0, "expected at least one tie in the sweep");
});

// 6. At least 4 built-in deterministic bots.
check("at least 4 built-in bots, all deterministic", () => {
  assert.ok(E.BOTS.length >= 4);
  const ids = new Set(E.BOTS.map((b) => b.id));
  assert.equal(ids.size, E.BOTS.length);
  for (const bot of E.BOTS) {
    const state = { orderIndex: 0, ordersTotal: 30, ordersRemaining: 30,
      size: 3, cap: 25, cost: 9, capacityLeft: 24, startCapacity: 24,
      seat: 0, leg: 0, random: 0.5 };
    assert.equal(bot.bid({ ...state }), bot.bid({ ...state }), bot.id);
  }
});

// 7. Leaderboard: round-robin, both seat orders, points 3/1, averages.
check("leaderboard match count and league points", () => {
  const rr = E.roundRobin(42);
  const n = E.BOTS.length;
  assert.equal(rr.matches.length, n * (n - 1)); // each pair twice (both seat orders)
  assert.equal(rr.rows.length, n);
  for (const row of rr.rows) {
    assert.equal(row.played, 2 * (n - 1));
    assert.equal(row.won + row.drawn + row.lost, row.played);
    assert.equal(row.leaguePoints, row.won * 3 + row.drawn);
    assert.ok(Math.abs(row.avgScore - row.totalScore / row.played) < 0.01);
  }
  // sorted by league points desc
  for (let i = 1; i < rr.rows.length; i++) {
    assert.ok(rr.rows[i - 1].leaguePoints >= rr.rows[i].leaguePoints);
  }
  // deterministic
  assert.equal(JSON.stringify(E.roundRobin(42)), JSON.stringify(rr));
});

// 8. Version comparison runs: same 3 opponents, same seeds, changed orders listed.
check("version comparison vs same three opponents and seeds", () => {
  const cmp = E.compareVersions("taktik", "taktik-v2",
    ["sprint", "marge", "zufall-fix"], 42);
  assert.equal(cmp.perOpponent.length, 3);
  for (const o of cmp.perOpponent) {
    // same seed for X and Y against this opponent
    const lx = E.runDuel("taktik", o.opponent, o.seed);
    const ly = E.runDuel("taktik-v2", o.opponent, o.seed);
    assert.equal(o.x.total, lx.totals.botA);
    assert.equal(o.y.total, ly.totals.botA);
    assert.equal(o.delta, o.y.total - o.x.total);
    assert.ok(Array.isArray(o.changedOrders));
    for (const c of o.changedOrders) {
      assert.ok(c.leg === 0 || c.leg === 1);
      assert.ok(c.index >= 0 && c.index < 30);
    }
  }
  assert.equal(cmp.totals.delta, cmp.totals.y - cmp.totals.x);
  assert.equal(JSON.stringify(
    E.compareVersions("taktik", "taktik-v2", ["sprint", "marge", "zufall-fix"], 42)),
    JSON.stringify(cmp));
});

// 9. Log hash verification (export/import round-trip, tamper detection).
check("exported log verifies; tampered log is rejected", () => {
  const log = E.runDuel("marge", "taktik", 42);
  const roundTripped = JSON.parse(JSON.stringify(log));
  assert.equal(E.verifyLog(roundTripped).ok, true);
  roundTripped.totals.botA += 1;
  assert.equal(E.verifyLog(roundTripped).ok, false);
});

console.log(`\nAll ${passed} checks passed.`);
