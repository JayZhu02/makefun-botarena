// Export real engine results for screenshot rendering (seed 42 states,
// matching ?shot=arena|replay|board|compare in game/index.html).
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const E = require("../game/engine.js");

const log = E.runDuel("marge", "taktik", 42);
const flat = [];
log.legs.forEach((leg) => leg.rounds.forEach((r) =>
  flat.push({ leg: leg.leg, seats: leg.seats, ...r })));
function stateAt(step) {
  const cur = flat[step - 1];
  const totals = { botA: 0, botB: 0 };
  flat.slice(0, step).forEach((fr) => {
    if (fr.winnerSeat !== null) {
      const side = (fr.leg === 0) === (fr.winnerSeat === 0) ? "botA" : "botB";
      totals[side] += fr.profit;
    }
  });
  const seatOf = (side) => cur.leg === 0 ? (side === "botA" ? 0 : 1) : (side === "botA" ? 1 : 0);
  const card = (side, botId) => {
    const seat = seatOf(side);
    return {
      bot: E.botLabel(E.getBot(botId)), seat,
      score: totals[side],
      bid: seat === 0 ? cur.bids.seat0 : cur.bids.seat1,
      valid: seat === 0 ? cur.valid.seat0 : cur.valid.seat1,
      capacity: seat === 0 ? cur.capacityAfter.seat0 : cur.capacityAfter.seat1,
      won: cur.winnerSeat === seat,
    };
  };
  return {
    step, leg: cur.leg, index: cur.index, size: cur.size, cap: cur.cap, cost: cur.cost,
    reason: cur.reason, profit: cur.profit,
    winner: cur.winnerBot ? E.botLabel(E.getBot(cur.winnerBot)) : null,
    a: card("botA", log.botA), b: card("botB", log.botB),
    recent: flat.slice(Math.max(0, step - 5), step).map((fr) => ({
      leg: fr.leg + 1, n: fr.index + 1, size: fr.size, cap: fr.cap, cost: fr.cost,
      bidA: (fr.leg === 0 ? fr.bids.seat0 : fr.bids.seat1),
      bidB: (fr.leg === 0 ? fr.bids.seat1 : fr.bids.seat0),
      winner: fr.winnerBot ? E.botLabel(E.getBot(fr.winnerBot)) : "—",
      profit: fr.profit, reason: fr.reason,
    })),
  };
}

const rr = E.roundRobin(42);
const cmp = E.compareVersions("taktik", "taktik-v2", ["sprint", "marge", "zufall-fix"], 42);
const data = {
  seed: 42, hash: log.hash, botA: E.botLabel(E.getBot(log.botA)),
  botB: E.botLabel(E.getBot(log.botB)), totals: log.totals, winner: log.winner,
  arena: stateAt(9),
  replay: stateAt(41),
  board: rr.rows.map((r) => ({ ...r, bot: E.botLabel(E.getBot(r.bot)) })),
  compare: {
    x: E.botLabel(E.getBot(cmp.botX)), y: E.botLabel(E.getBot(cmp.botY)),
    totals: cmp.totals,
    perOpponent: cmp.perOpponent.map((o) => ({
      opponent: E.botLabel(E.getBot(o.opponent)), x: o.x, y: o.y,
      delta: o.delta, changed: o.changedOrders.length,
    })),
    changedSample: cmp.perOpponent.flatMap((o) => o.changedOrders).slice(0, 9).map((c) => ({
      opponent: E.botLabel(E.getBot(c.opponent)), leg: c.leg + 1, n: c.index + 1,
      size: c.size, cap: c.cap,
      x: c.x.outcome === "none" ? "unfilled" : c.x.outcome === "version" ? `version +${c.x.profit}` : "opponent",
      y: c.y.outcome === "none" ? "unfilled" : c.y.outcome === "version" ? `version +${c.y.profit}` : "opponent",
    })),
  },
};
writeFileSync(new URL("./shots-data.json", import.meta.url), JSON.stringify(data, null, 2));
console.log(JSON.stringify(data, null, 2));
