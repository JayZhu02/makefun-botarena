/*
 * BotArena engine — sealed-bid delivery orders.
 * Pure deterministic logic, no DOM, no network.
 * Loaded with a plain <script> tag in the browser (works from file://)
 * and with require() / vm in Node for tests.
 *
 * Rules (first discipline):
 *   - A duel is exactly 30 orders. Each order needs 1-5 capacity and has
 *     a price cap of 8-28 cents. Cost is 3 cents per capacity unit.
 *   - Both bots start each leg with 24 capacity.
 *   - Per order, each bot sees the order size, the price cap and its own
 *     remaining capacity, then submits a hidden integer bid or passes.
 *   - A bid is valid iff: integer, strictly above cost (3 * size),
 *     not above the price cap, and the bot has enough capacity left.
 *   - The lowest valid bid wins the order; on a tie the fixed seat
 *     priority decides (seat 0 wins ties). The winner spends `size`
 *     capacity and earns bid - cost.
 *   - The same order sequence is played twice with seats swapped.
 *     Higher total score wins the duel; equal totals are a draw.
 *   - Same seed + same two bots => byte-identical duel log.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.BotArena = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var COST_PER_UNIT = 3;
  var ORDERS_PER_DUEL = 30;
  var START_CAPACITY = 24;
  var MIN_SIZE = 1, MAX_SIZE = 5;
  var MIN_CAP = 8, MAX_CAP = 28;

  /* ---------- deterministic hashing / RNG ---------- */

  function hashString(str) {
    // FNV-1a 32-bit over UTF-16 code units; stable across engines.
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i) & 0xff;
      h = Math.imul(h, 0x01000193);
      h ^= (str.charCodeAt(i) >> 8) & 0xff;
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  function seedToUint(seed) {
    if (typeof seed === "number" && isFinite(seed)) return Math.floor(Math.abs(seed)) >>> 0;
    return hashString(String(seed));
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Canonical JSON: object keys sorted recursively, so the log hash does
  // not depend on property insertion order.
  function canonical(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
    var keys = Object.keys(value).sort();
    return "{" + keys.map(function (k) {
      return JSON.stringify(k) + ":" + canonical(value[k]);
    }).join(",") + "}";
  }

  function shortHash(log) {
    var copy = {};
    Object.keys(log).forEach(function (k) { if (k !== "hash") copy[k] = log[k]; });
    var s = canonical(copy);
    var h1 = hashString(s);
    var h2 = hashString(s + "#botarena");
    function hex(h) { return ("0000000" + h.toString(16)).slice(-8); }
    return hex(h1) + hex(h2);
  }

  /* ---------- orders ---------- */

  function generateOrders(seed) {
    var rng = mulberry32(seedToUint(seed) ^ 0x9e3779b9);
    var orders = [];
    for (var i = 0; i < ORDERS_PER_DUEL; i++) {
      var size = MIN_SIZE + Math.floor(rng() * (MAX_SIZE - MIN_SIZE + 1));
      var cap = MIN_CAP + Math.floor(rng() * (MAX_CAP - MIN_CAP + 1));
      orders.push({ index: i, size: size, cap: cap, cost: COST_PER_UNIT * size });
    }
    return orders;
  }

  /* ---------- bid validation ---------- */

  function validateBid(bid, order, capacityLeft) {
    if (bid === null || bid === undefined || bid === "pass") {
      return { valid: false, pass: true, reason: "pass" };
    }
    if (typeof bid !== "number" || !isFinite(bid) || Math.floor(bid) !== bid) {
      return { valid: false, pass: false, reason: "bid is not an integer" };
    }
    if (capacityLeft < order.size) {
      return { valid: false, pass: false, reason: "not enough capacity left" };
    }
    if (bid <= order.cost) {
      return { valid: false, pass: false, reason: "bid not above cost (" + order.cost + ")" };
    }
    if (bid > order.cap) {
      return { valid: false, pass: false, reason: "bid above price cap (" + order.cap + ")" };
    }
    return { valid: true, pass: false, reason: "valid" };
  }

  /* ---------- built-in bots ----------
   * Bot interface: bid(state) -> integer bid | null (pass)
   * state = {
   *   orderIndex, ordersTotal, ordersRemaining (including this one),
   *   size, cap, cost, capacityLeft, startCapacity,
   *   seat (0|1), leg (0|1), random (deterministic 0..1 for this call)
   * }
   * Bots must be deterministic: no Math.random, no Date, no I/O.
   * `random` is derived from seed+leg+order+seat+bot id by the engine,
   * so a bot that uses it stays replayable.
   */
  function clampBid(state, bid) {
    if (state.capacityLeft < state.size) return null;
    if (bid <= state.cost) bid = state.cost + 1;
    if (bid > state.cap) return null; // cannot bid profitably under the cap
    return bid;
  }

  var BOTS = [
    {
      id: "sprint",
      name: "Sprint",
      version: "v1",
      blurb: "Low-price volume: bids cost + 1 on everything it can carry.",
      bid: function (s) { return clampBid(s, s.cost + 1); }
    },
    {
      id: "marge",
      name: "Marge",
      version: "v1",
      blurb: "Margin keeper: only plays orders that can pay at least 2 cents profit per capacity unit, bids exactly that.",
      bid: function (s) {
        var target = s.cost + 2 * s.size;
        if (target > s.cap) return null;
        return clampBid(s, target);
      }
    },
    {
      id: "taktik",
      name: "Taktik",
      version: "v1",
      blurb: "Adaptive: prices by scarcity — cheap while capacity is plentiful relative to remaining orders, dearer (or pass) when capacity runs scarce.",
      bid: function (s) { return taktikBid(s, 1.0); }
    },
    {
      id: "taktik-v2",
      name: "Taktik",
      version: "v2",
      blurb: "Adaptive v2: same scarcity idea, but holds out for more margin when scarce and skips thin orders earlier.",
      bid: function (s) { return taktikBid(s, 1.6); }
    },
    {
      id: "zufall-fix",
      name: "Zufall-fix",
      version: "v1",
      blurb: "Seeded pseudo-random: passes ~20% of orders, otherwise bids uniformly between cost + 1 and the cap. Deterministic per seed.",
      bid: function (s) {
        if (s.capacityLeft < s.size) return null;
        if (s.cap <= s.cost) return null;
        if (s.random < 0.2) return null;
        var span = s.cap - s.cost; // bids cost+1 .. cap
        var bid = s.cost + 1 + Math.floor(((s.random - 0.2) / 0.8) * span);
        if (bid > s.cap) bid = s.cap;
        return bid;
      }
    }
  ];

  function taktikBid(s, greed) {
    if (s.capacityLeft < s.size) return null;
    if (s.cap <= s.cost) return null;
    // Expected remaining demand if it kept winning ~half the orders.
    var demandLeft = s.ordersRemaining * 1.5; // avg size 3, win half
    var scarcity = demandLeft <= 0 ? 0 : 1 - Math.min(1, s.capacityLeft / demandLeft);
    // margin per unit it asks for: 1 when flush, up to ~1+2*greed when scarce
    var marginPerUnit = 1 + scarcity * 2 * greed;
    // Thin orders (little headroom over cost) are skipped when scarce.
    var headroomPerUnit = (s.cap - s.cost) / s.size;
    if (scarcity > 0.55 && headroomPerUnit < marginPerUnit) return null;
    var bid = s.cost + Math.max(1, Math.round(marginPerUnit * s.size));
    if (bid > s.cap) bid = s.cap;
    return clampBid(s, bid);
  }

  function getBot(id) {
    for (var i = 0; i < BOTS.length; i++) if (BOTS[i].id === id) return BOTS[i];
    return null;
  }

  function botLabel(bot) { return bot.name + " " + bot.version; }

  /* ---------- duel ---------- */

  function runLeg(orders, seatBots, seed, legIndex) {
    var capacity = [START_CAPACITY, START_CAPACITY];
    var scores = [0, 0]; // by seat
    var rounds = [];
    orders.forEach(function (order) {
      var bids = [null, null];
      var checks = [null, null];
      for (var seat = 0; seat < 2; seat++) {
        var bot = seatBots[seat];
        var rng = mulberry32(hashString(
          String(seed) + "|" + legIndex + "|" + order.index + "|" + seat + "|" + bot.id));
        var state = {
          orderIndex: order.index,
          ordersTotal: orders.length,
          ordersRemaining: orders.length - order.index,
          size: order.size,
          cap: order.cap,
          cost: order.cost,
          capacityLeft: capacity[seat],
          startCapacity: START_CAPACITY,
          seat: seat,
          leg: legIndex,
          random: rng()
        };
        var bid;
        try { bid = bot.bid(state); } catch (e) { bid = null; }
        if (bid === undefined || bid === "pass") bid = null;
        bids[seat] = bid;
        checks[seat] = validateBid(bid, order, capacity[seat]);
      }
      var winnerSeat = null, reason;
      var v0 = checks[0].valid, v1 = checks[1].valid;
      if (v0 && v1) {
        if (bids[0] < bids[1]) { winnerSeat = 0; reason = "lower valid bid"; }
        else if (bids[1] < bids[0]) { winnerSeat = 1; reason = "lower valid bid"; }
        else { winnerSeat = 0; reason = "tie — seat priority (seat 0)"; }
      } else if (v0 || v1) {
        winnerSeat = v0 ? 0 : 1;
        reason = "only valid bid";
      } else if (order.cap <= order.cost) {
        reason = "no valid bid possible — cap at or below cost";
      } else {
        reason = "no valid bid — both passed or bid invalid";
      }
      var profit = 0;
      if (winnerSeat !== null) {
        profit = bids[winnerSeat] - order.cost;
        capacity[winnerSeat] -= order.size;
        scores[winnerSeat] += profit;
      }
      rounds.push({
        index: order.index,
        size: order.size,
        cap: order.cap,
        cost: order.cost,
        bids: { seat0: bids[0], seat1: bids[1] },
        valid: { seat0: v0, seat1: v1 },
        bidNotes: { seat0: checks[0].reason, seat1: checks[1].reason },
        winnerSeat: winnerSeat,
        winnerBot: winnerSeat === null ? null : seatBots[winnerSeat].id,
        reason: reason,
        profit: profit,
        capacityAfter: { seat0: capacity[0], seat1: capacity[1] },
        scoreAfter: { seat0: scores[0], seat1: scores[1] }
      });
    });
    return {
      leg: legIndex,
      seats: [seatBots[0].id, seatBots[1].id],
      rounds: rounds,
      scoresBySeat: { seat0: scores[0], seat1: scores[1] },
      capacityLeftBySeat: { seat0: capacity[0], seat1: capacity[1] }
    };
  }

  function runDuel(botAId, botBId, seed) {
    var botA = getBot(botAId), botB = getBot(botBId);
    if (!botA) throw new Error("unknown bot: " + botAId);
    if (!botB) throw new Error("unknown bot: " + botBId);
    var orders = generateOrders(seed);
    // Leg 0: A in seat 0, B in seat 1. Leg 1: same orders, seats swapped.
    var legs = [
      runLeg(orders, [botA, botB], seed, 0),
      runLeg(orders, [botB, botA], seed, 1)
    ];
    var totalA = legs[0].scoresBySeat.seat0 + legs[1].scoresBySeat.seat1;
    var totalB = legs[0].scoresBySeat.seat1 + legs[1].scoresBySeat.seat0;
    var log = {
      version: 1,
      discipline: "sealed-bid-delivery",
      seed: seed,
      botA: botAId,
      botB: botBId,
      orders: orders,
      legs: legs,
      totals: { botA: totalA, botB: totalB },
      winner: totalA > totalB ? botAId : totalB > totalA ? botBId : "draw",
      winnerSide: totalA > totalB ? "botA" : totalB > totalA ? "botB" : "draw"
    };
    log.hash = shortHash(log);
    return log;
  }

  /* ---------- leaderboard: round-robin, both seat orders ---------- */

  function roundRobin(seed) {
    var table = {};
    BOTS.forEach(function (b) {
      table[b.id] = { bot: b.id, played: 0, won: 0, drawn: 0, lost: 0,
                      leaguePoints: 0, totalScore: 0, avgScore: 0 };
    });
    var matches = [];
    for (var i = 0; i < BOTS.length; i++) {
      for (var j = i + 1; j < BOTS.length; j++) {
        // Both seat orders; distinct derived seed per orientation so the
        // return match is a fresh order sequence, not a mirror image.
        [[BOTS[i], BOTS[j], 0], [BOTS[j], BOTS[i], 1]].forEach(function (pair) {
          var a = pair[0], b = pair[1];
          var matchSeed = String(seed) + ":" + a.id + "-vs-" + b.id;
          var log = runDuel(a.id, b.id, matchSeed);
          matches.push({
            botA: a.id, botB: b.id, seed: matchSeed,
            totalA: log.totals.botA, totalB: log.totals.botB,
            winner: log.winner, hash: log.hash
          });
          var ta = table[a.id], tb = table[b.id];
          ta.played++; tb.played++;
          ta.totalScore += log.totals.botA;
          tb.totalScore += log.totals.botB;
          if (log.winner === "draw") {
            ta.drawn++; tb.drawn++; ta.leaguePoints += 1; tb.leaguePoints += 1;
          } else if (log.winner === a.id) {
            ta.won++; tb.lost++; ta.leaguePoints += 3;
          } else {
            tb.won++; ta.lost++; tb.leaguePoints += 3;
          }
        });
      }
    }
    var rows = BOTS.map(function (b) {
      var r = table[b.id];
      r.avgScore = r.played ? Math.round((r.totalScore / r.played) * 100) / 100 : 0;
      return r;
    }).sort(function (x, y) {
      return y.leaguePoints - x.leaguePoints || y.avgScore - x.avgScore ||
             (x.bot < y.bot ? -1 : 1);
    });
    return { seed: seed, rows: rows, matches: matches };
  }

  /* ---------- version comparison ---------- */

  function sideOf(log, botId) { return log.botA === botId ? "botA" : "botB"; }

  function compareVersions(botXId, botYId, opponentIds, seed) {
    var perOpponent = opponentIds.map(function (oppId) {
      var matchSeed = String(seed) + ":cmp:" + oppId;
      var logX = runDuel(botXId, oppId, matchSeed);
      var logY = runDuel(botYId, oppId, matchSeed);
      var changed = [];
      for (var leg = 0; leg < 2; leg++) {
        for (var r = 0; r < ORDERS_PER_DUEL; r++) {
          var rx = logX.legs[leg].rounds[r];
          var ry = logY.legs[leg].rounds[r];
          // Outcome from the version bot's perspective.
          function outcome(round, versionId) {
            if (round.winnerBot === null) return "none";
            return round.winnerBot === versionId ? "version" : "opponent";
          }
          var ox = outcome(rx, botXId), oy = outcome(ry, botYId);
          var px = ox === "version" ? rx.profit : 0;
          var py = oy === "version" ? ry.profit : 0;
          if (ox !== oy || px !== py) {
            changed.push({
              opponent: oppId, leg: leg, index: r,
              size: rx.size, cap: rx.cap, cost: rx.cost,
              x: { outcome: ox, profit: px, winnerBot: rx.winnerBot },
              y: { outcome: oy, profit: py, winnerBot: ry.winnerBot }
            });
          }
        }
      }
      return {
        opponent: oppId,
        seed: matchSeed,
        x: { total: logX.totals.botA, opponentTotal: logX.totals.botB,
             result: logX.winner === "draw" ? "draw" : logX.winner === botXId ? "win" : "loss",
             hash: logX.hash },
        y: { total: logY.totals.botA, opponentTotal: logY.totals.botB,
             result: logY.winner === "draw" ? "draw" : logY.winner === botYId ? "win" : "loss",
             hash: logY.hash },
        delta: logY.totals.botA - logX.totals.botA,
        changedOrders: changed
      };
    });
    var sum = function (f) { return perOpponent.reduce(function (a, o) { return a + f(o); }, 0); };
    return {
      botX: botXId, botY: botYId, seed: seed,
      opponents: opponentIds.slice(),
      perOpponent: perOpponent,
      totals: {
        x: sum(function (o) { return o.x.total; }),
        y: sum(function (o) { return o.y.total; }),
        delta: sum(function (o) { return o.delta; }),
        changedOrders: sum(function (o) { return o.changedOrders.length; })
      }
    };
  }

  /* ---------- log import validation ---------- */

  function verifyLog(log) {
    if (!log || typeof log !== "object") return { ok: false, error: "not an object" };
    if (log.discipline !== "sealed-bid-delivery") return { ok: false, error: "unknown discipline" };
    if (!Array.isArray(log.orders) || log.orders.length !== ORDERS_PER_DUEL) {
      return { ok: false, error: "orders must be exactly " + ORDERS_PER_DUEL };
    }
    if (!Array.isArray(log.legs) || log.legs.length !== 2) {
      return { ok: false, error: "legs must be exactly 2 (seat swap)" };
    }
    var recomputed = shortHash(log);
    return { ok: recomputed === log.hash, hash: log.hash, recomputed: recomputed,
             error: recomputed === log.hash ? null : "hash mismatch" };
  }

  return {
    COST_PER_UNIT: COST_PER_UNIT,
    ORDERS_PER_DUEL: ORDERS_PER_DUEL,
    START_CAPACITY: START_CAPACITY,
    BOTS: BOTS,
    getBot: getBot,
    botLabel: botLabel,
    generateOrders: generateOrders,
    validateBid: validateBid,
    runDuel: runDuel,
    roundRobin: roundRobin,
    compareVersions: compareVersions,
    verifyLog: verifyLog,
    shortHash: shortHash,
    canonical: canonical
  };
});
