import assert from "node:assert/strict";
import test from "node:test";
import { advanceStock, firms, leaveStockRound, nextStockWake, positionValue, restoreStockRoom, roundOptions, seat, startCash, stockAction, stockRoom, stockView,
  type Direction, type RoundCount, type SavedStockRoom, type StockRoom } from "../game/stock/market.ts";
import { stockEnvelope } from "../server/protocol.ts";

function session(seed = 19, guests = 1, rounds: RoundCount = 5) {
  const s = stockRoom(seat("host", "Anna"));
  for (let i = 0; i < guests; i++) s.players.push(seat(`g${i}`, `Gast ${i}`));
  stockAction(s, "host", { type: "ROUNDS", count: rounds }, 0);
  stockAction(s, "host", { type: "START" }, 0, seed);
  return s;
}
const invest = (s: StockRoom, id: string, direction: Direction, stake: bigint, stock = 0, time = 6000) =>
  stockAction(s, id, { type: "INVEST", stock, direction, stake: String(stake) }, time);
const ready = (s: StockRoom, id: string, time: number) => stockAction(s, id, { type: "NEXT" }, time);

test("Sechs Sekunden Vorlauf, volle 25 Sekunden Entscheidungszeit, dann zehn kleinere Sekundenkurse", () => {
  const s = session(), m = s.market!;
  assert.ok(m.series.every((line) => line.length === 1)); assert.equal(s.round, 0);
  assert.throws(() => invest(s, "host", "up", 100n, 0, 0), /geschlossen/);
  for (let step = 1; step <= 6; step++) {
    assert.equal(advanceStock(s, step * 1000 - 1), false); assert.ok(advanceStock(s, step * 1000));
    assert.ok(m.series.every((line) => line.length === step + 1));
  }
  assert.equal(s.phase, "investing"); assert.equal(s.round, 1); assert.equal(s.deadline, 31000);
  invest(s, "host", "up", 10000n, 0, 30999);
  assert.equal(advanceStock(s, 30999), false); assert.equal(m.step, 6);
  assert.throws(() => invest(s, "g0", "down", 50n, 0, 31000), /geschlossen/);
  assert.equal(s.phase, "moving"); assert.equal(nextStockWake(s), 32000);
  for (let step = 1; step <= 10; step++) {
    advanceStock(s, 31000 + step * 1000);
    assert.ok(m.series.every((line) => line.length === 7 + step));
    assert.equal(s.phase, step < 10 ? "moving" : "investing");
  }
  assert.equal(s.round, 2); assert.equal(s.deadline, 66000);
  assert.equal(m.accounts.host.positions.length, 0);
});
test("Investieren ist nicht Weiter. Alle müssen entscheiden; beim Austritt blockiert ein unbereiter Platz nicht", () => {
  const s = session(8, 2);
  invest(s, "host", "up", 200_000n); invest(s, "host", "down", 10_000n, 1);
  ready(s, "host", 6100); ready(s, "g0", 6200);
  assert.deepEqual(s.ready, ["host", "g0"]); assert.equal(s.phase, "investing");
  assert.throws(() => invest(s, "host", "up", 1n, 1, 6200), /geschlossen/);
  assert.throws(() => ready(s, "host", 6300));
  s.players[2].online = false;
  assert.equal(advanceStock(s, 8000), false);
  leaveStockRound(s, "g1", 8500);
  assert.equal(s.phase, "moving"); assert.equal(nextStockWake(s), 9500);
  assert.throws(() => invest(s, "g1", "down", 1n, 0, 8500), /Kein aktiver/);
  advanceStock(s, 18500);
  assert.equal(s.round, 2); assert.deepEqual(s.ready, []);
});
test("Pro Runde privater Einsatz, Einzel-Cashout und automatische Abrechnung zum letzten sichtbaren Kurs", () => {
  const s = session(), m = s.market!, a = m.accounts.host;
  invest(s, "host", "down", 10_000n); invest(s, "host", "up", 20_000n, 3);
  const [short, long] = a.positions;
  assert.equal(short.entry, m.series[0].at(-1)); assert.equal(a.cash, startCash - 30_000n);
  assert.throws(() => invest(s, "host", "up", startCash), /übersteigt/);
  assert.deepEqual(stockView(s, "g0").exchange!.positions, []);
  ready(s, "g0", 6600); ready(s, "host", 7000);
  assert.throws(() => stockAction(s, "host", { type: "CASHOUT", id: long.id }, 7100), /ersten Kursschritt/);
  advanceStock(s, 9000);
  assert.throws(() => stockAction(s, "g0", { type: "CASHOUT", id: long.id }, 9000), /gehört dir nicht/);
  const early = positionValue(long, m.series[3].at(-1)!);
  stockAction(s, "host", { type: "CASHOUT", id: long.id }, 9000);
  assert.throws(() => stockAction(s, "host", { type: "CASHOUT", id: long.id }, 9001));
  const before = a.cash; advanceStock(s, 17000);
  const view = stockView(s, "host").exchange!, payout = positionValue(short, view.series[0].at(-1)!);
  assert.equal(a.cash, before + payout); assert.deepEqual(view.positions, []);
  assert.deepEqual(view.settlement, { round: 1, profit: String(early + payout - 30_000n), payout: String(payout) });
  assert.equal(advanceStock(s, 17000), false);
  invest(s, "host", "up", a.cash, 0, 17001); assert.equal(a.cash, 0n);
  assert.equal(a.positions[0].entry, view.series[0].at(-1));
});
test("Einmaliger CHF-Nettoeinfluss: 2'000 gegen 500, Aufteilen, Aufheben und zufällige Folgeschritte", () => {
  const single = session(31), split = session(31, 10), net = session(31), balanced = session(31), none = session(31);
  invest(single, "host", "up", 200_000n); invest(single, "g0", "down", 50_000n);
  for (let i = 0; i < 10; i++) invest(split, `g${i}`, "up", 20_000n);
  invest(split, "host", "down", 50_000n); invest(net, "host", "up", 150_000n);
  invest(balanced, "host", "up", 50_000n); invest(balanced, "g0", "down", 50_000n);
  for (const s of [single, split, net, balanced, none]) advanceStock(s, 32000);
  const lines = (s: StockRoom) => s.market!.series;
  assert.deepEqual(lines(single), lines(split)); assert.deepEqual(lines(single), lines(net));
  assert.deepEqual(lines(balanced), lines(none)); assert.deepEqual(lines(single).slice(1), lines(none).slice(1));
  const a = lines(single)[0], b = lines(none)[0];
  assert.ok(Math.abs((a[7] - b[7]) / a[6] - .025) < .00002);
  advanceStock(single, 33000); advanceStock(none, 33000);
  assert.ok(Math.abs(a[8] / a[7] - b[8] / b[7]) < .00002);
});
test("Fünffacher Effekt ab Einstieg, kein negativer Positionswert und kein Wiederaufleben nach Totalverlust", () => {
  const p = { direction: "down" as const, stake: 10_000n, entry: 125_000 };
  assert.equal(positionValue(p, 120_000), 12_000n); assert.equal(positionValue(p, 130_000), 8_000n);
  assert.equal(positionValue(p, 155_000), 0n);
  const s = session(), a = s.market!.accounts.host;
  invest(s, "host", "down", 10_000n); invest(s, "host", "up", 10_000n);
  const [short, long] = a.positions;
  ready(s, "host", 6000); ready(s, "g0", 6000);
  advanceStock(s, 8000); s.market!.series[0][8] = Math.round(short.entry * 1.5);
  advanceStock(s, 9000); assert.deepEqual(a.positions.map((p) => p.id), [long.id]);
  assert.equal(a.cash, startCash - 20000n);
  s.market!.series[0][9] = short.entry; advanceStock(s, 12000);
  assert.deepEqual(a.positions.map((p) => p.id), [long.id]);
});
test("Jede wählbare Rundenzahl: frühes Weiter und Timeout enden mit exakt so vielen Abrechnungen", () => {
  for (const rounds of roundOptions) {
    const fast = session(71, 0, rounds), slow = session(71, 0, rounds);
    let time = 6000;
    for (let r = 1; r <= rounds; r++) {
      ready(fast, "host", time); time += 10000; advanceStock(fast, time);
      assert.equal(fast.market!.accounts.host.settlement?.round, r);
    }
    assert.equal(fast.phase, "over"); assert.equal(fast.round, rounds); assert.equal(nextStockWake(fast), null);
    advanceStock(slow, time); assert.notEqual(slow.phase, "over");
    advanceStock(slow, 6000 + rounds * 35000 - 1); assert.equal(slow.phase, "moving");
    advanceStock(slow, 6000 + rounds * 35000); assert.equal(slow.phase, "over");
    assert.deepEqual(slow.market!.series, fast.market!.series);
    assert.equal(fast.market!.series[0].length, 1 + 6 + rounds * 10);
    assert.equal(advanceStock(fast, time + 1_000_000), false);
    stockAction(fast, "host", { type: "REPLAY" }, time + 1); assert.equal(fast.phase, "lobby"); assert.equal(fast.rounds, rounds);
  }
});
test("Kleinere Sekundenkurse behalten flache Abschnitte und gelegentliche Ausschläge in beiden Richtungen", () => {
  const observed = firms.map(() => ({ flat: false, up: false, down: false }));
  let small = 0, total = 0;
  for (let seed = 0; seed < 18; seed++) {
    const s = session(seed, 0, 15); advanceStock(s, 1_000_000);
    s.market!.series.forEach((line, i) => line.slice(1).forEach((value, j) => {
      const move = value / line[j] - 1;
      if (move === 0) observed[i].flat = true;
      assert.ok(Math.abs(move) < .175);
      if (move > .12) observed[i].up = true;
      if (move < -.12) observed[i].down = true;
      if (Math.abs(move) <= .047) small++;
      total++;
    }));
  }
  assert.ok(small / total > .8 && small / total < .90); assert.ok(observed.every((o) => o.flat && o.up && o.down));
});
test("CHF 100 pro Position: spürbare Gewinne und Verluste pro Runde, nie mehr Verlust als der Einsatz", () => {
  const returns: bigint[] = [];
  for (let seed = 0; seed < 80; seed++) {
    const s = session(seed, 1, 8);
    for (let stock = 0, now = 6000; stock < 8; stock++, now += 10000) {
      invest(s, "host", "up", 10000n, stock, now);
      invest(s, "g0", "down", 10000n, stock, now);
      ready(s, "host", now); ready(s, "g0", now); advanceStock(s, now + 10000);
      for (const a of Object.values(s.market!.accounts)) returns.push(a.settlement!.profit);
    }
  }
  assert.ok(returns.filter((n) => n >= 2500n).length >= returns.length * .2);
  assert.ok(returns.filter((n) => n <= -2500n).length >= returns.length * .2);
  assert.ok(returns.includes(-10000n) && returns.every((n) => n >= -10000n));
});
test("Solo-Pause friert Entscheidungsfrist und ausstehende Bewegungsschritte ein", () => {
  const s = session(9, 0);
  stockAction(s, "host", { type: "PAUSE" }, 7000);
  assert.equal(nextStockWake(s), null); assert.equal(advanceStock(s, 90000), false);
  assert.throws(() => ready(s, "host", 90000), /pausiert/);
  stockAction(s, "host", { type: "PAUSE" }, 90000); assert.equal(s.deadline, 114000);
  ready(s, "host", 91000); stockAction(s, "host", { type: "PAUSE" }, 93500);
  assert.equal(s.ticks, 2); stockAction(s, "host", { type: "PAUSE" }, 110000);
  assert.equal(nextStockWake(s), 110500);
  assert.equal(advanceStock(s, 110499), false); advanceStock(s, 110500); assert.equal(s.ticks, 3);
});
test("Ältere Zeitpartien behalten Raum, Verlauf und ausbezahltes Spielgeld ohne doppelte Migration", () => {
  const prev = session(), saved: SavedStockRoom = {
    id: prev.id, code: "012345", host: "host", players: prev.players, duration: 5, started: 0, deadline: 300000, phase: "trading", epoch: 1, version: 3, pausedAt: null,
    market: { books: [], step: 4, rng: 77, accounts: Object.fromEntries(prev.players.map((p) => [p.id, { cash: 800_000, positions: firms.map((_, i) => ({ qty: i === 0 ? 20 : 0 })) }])) },
  };
  const books = firms.map(() => ({ opening: 10000, last: 11000, close: null, bars: [] }));
  const migrated = restoreStockRoom(saved, books, 10000);
  assert.equal(migrated.phase, "investing"); assert.equal(migrated.code, saved.code); assert.equal(migrated.deadline, 35000);
  assert.equal(migrated.round, 1); assert.equal(migrated.rounds, 5); assert.equal(migrated.market!.accounts.host.cash, 1_020_000n);
  assert.deepEqual(migrated.market!.series[0], [10000, 10000, 11000]); assert.equal(restoreStockRoom(migrated), migrated);
  invest(prev, "host", "down", 10000n);
  const timed = restoreStockRoom({ ...saved, pausedAt: 8500, market: prev.market }, undefined, 90000);
  assert.equal(timed.market!.accounts.host.cash, startCash); assert.deepEqual(timed.market!.accounts.host.positions, []);
  assert.equal(nextStockWake(timed), null);
  assert.equal(restoreStockRoom({ ...saved, phase: "auction" }, books, 10000).phase, "over");
});
test("Protokoll: nur Rundenzahl, Weiter und gültige Positionsabsichten; keine Gesamtdauer oder Client-Kurse", () => {
  const valid = { type: "INVEST", stock: 7, direction: "down", stake: "10000" };
  const accepts = (cmd: unknown) => stockEnvelope.safeParse({ actionId: crypto.randomUUID(), epoch: 1, version: 1, cmd }).success;
  for (const cmd of [valid, { ...valid, stopLoss: "1500", takeProfit: "2500" }, { type: "CASHOUT", id: 1 }, { type: "NEXT" }, { type: "RESIGN" }, { type: "ROUNDS", count: 37 }, { type: "ROUNDS", count: 50 }]) assert.ok(accepts(cmd));
  for (const cmd of [{ ...valid, stock: 8 }, { ...valid, direction: "sideways" }, { ...valid, stake: "-100" }, { ...valid, stake: "0" },
    { ...valid, stopLoss: "0" }, { ...valid, takeProfit: "-100" }, { ...valid, price: 250 }, { type: "CASHOUT" }, { type: "ROUNDS", count: 4 }, { type: "ROUNDS", count: 51 }, { type: "ROUNDS", count: 8.5 }, { type: "DURATION", minutes: 8 }]) assert.equal(accepts(cmd), false);
});

test("Stop-Loss und Gewinnziel buchen am tatsächlichen Tick, einschliesslich exakter Grenze und Überspringen", () => {
  const s = session(), m = s.market!;
  advanceStock(s, 6000);
  const order = { type: "INVEST", stock: 0, stake: "10000", direction: "up" } as const;
  assert.throws(() => stockAction(s, "host", { ...order, stopLoss: "10001" }, 6000), /übersteigen/);
  assert.equal(m.seq, 0); assert.equal(m.accounts.host.cash, startCash);
  // The chosen company has a flat random step; equal opposing stakes cancel their price impact.
  const flatTick = () => { m.rng = 10; };
  const entry = m.series[0].at(-1)!;
  const jump = Math.round(entry * 1.08), gain = positionValue({ stake: 10000n, direction: "up", entry }, jump) - 10000n;
  stockAction(s, "host", { ...order, takeProfit: String(gain) }, 6000);
  stockAction(s, "g0", { ...order, direction: "down", stopLoss: "1" }, 6000);
  ready(s, "host", 6000); ready(s, "g0", 6000);
  flatTick(); m.series[0][6] = jump; advanceStock(s, 7000);
  assert.equal(m.series[0].at(-1), jump);
  assert.deepEqual(m.accounts.host.positions, []); assert.deepEqual(m.accounts.g0.positions, []);
  assert.equal(m.accounts.host.cash, startCash + gain); assert.equal(m.accounts.g0.cash, startCash - gain);
  assert.equal(m.stats?.best?.reason, "takeProfit"); assert.equal(m.stats?.worst?.reason, "stopLoss");
  assert.throws(() => stockAction(s, "host", { type: "CASHOUT", id: 1 }, 8010));
  advanceStock(s, 16000);
  assert.equal(stockView(s, "host").exchange!.settlement?.payout, String(10000n + gain));
  stockAction(s, "g0", { type: "RESIGN" }, 16000);
  const view = stockView(s, "host"); assert.equal(view.stats?.count, 2);
  assert.equal(view.stats?.best?.player, "host"); assert.equal(view.stats?.worst?.player, "g0");
  assert.equal(view.stats?.stakes, "20000"); assert.deepEqual(view.results.map((r) => r.name), ["Anna"]);
  assert.doesNotThrow(() => JSON.stringify(view));
});
test("All-in ist nicht ausgeschieden: erst Vermögen null liquidiert, ausgeschiedene Plätze bleiben sichtbar", () => {
  const s = session(19, 2), m = s.market!;
  invest(s, "host", "up", startCash); invest(s, "g0", "down", 10000n);
  const view = stockView(s, "g1");
  assert.deepEqual(view.leaderboard.map((p) => p.rank), [1, 1, 1]);
  assert.equal(view.leaderboard[0].cash, "0"); assert.equal(view.leaderboard[0].total, String(startCash));
  for (const p of s.players) ready(s, p.id, 6000);
  m.series[0][6] = Math.floor(m.accounts.host.positions[0].entry / 2);
  advanceStock(s, 8000);
  assert.equal(s.players[0].exitReason, "liquidated"); assert.equal(s.host, "g0");
  const after = stockView(s, "host");
  assert.equal(after.leaderboard.at(-1)?.rank, null); assert.equal(after.leaderboard.at(-1)?.total, "0");
  assert.throws(() => ready(s, "host", 8000), /Kein aktiver/);
  leaveStockRound(s, "g0", 8000); assert.equal(s.phase, "over");
  const end = stockView(s, "g1"); assert.equal(end.results[0].id, "g1"); assert.equal(end.leaderboard.length, 3);
  assert.equal(end.stats?.count, 2); assert.equal(end.stats?.worst?.reason, "liquidated"); assert.equal(end.stats?.best?.reason, "left");
  assert.equal(end.leaderboard.find((r) => r.id === "g0")?.rank, null);
});
test("Gleichstand, Aufgabe ohne Trades und Neustart nach Solo-Ausscheiden", () => {
  const tied = session(); advanceStock(tied, 200000);
  assert.deepEqual(stockView(tied, "host").results.map((r) => r.rank), [1, 1]);
  const s = session(9, 0); stockAction(s, "host", { type: "PAUSE" }, 6000); stockAction(s, "host", { type: "RESIGN" }, 6100);
  const end = stockView(s, "host"); assert.deepEqual(end.results, []); assert.equal(end.stats?.best, null);
  assert.equal(end.canReplay, true); assert.equal(nextStockWake(s), null);
  stockAction(s, "host", { type: "REPLAY" }, 6101); assert.equal(s.players[0].out, false);
  stockAction(s, "host", { type: "START" }, 6200, 3); assert.equal(s.market!.stats?.count, 0);
});

test("Rundentendenz nutzt nur die letzten fünf bekannten Schritte und bleibt für alle dieselbe", () => {
  for (const [history, expected] of [[[9, 3, 5, 6, 5, 7], 1], [[1, 7, 5, 4, 5, 3], -1], [[1, 8, 7, 8, 7, 8], 0]] as const) {
    const s = session(), m = s.market!;
    advanceStock(s, 5000); m.series[0] = history.map((v) => 100000 + v);
    m.rng = 10; // The last preview step is flat, giving a +2, -2 or 0 vote margin.
    advanceStock(s, 6000);
    const host = stockView(s, "host").exchange!;
    assert.equal(host.signals[0], expected); assert.deepEqual(host.signals, stockView(s, "g0").exchange!.signals);
    ready(s, "host", 6000); ready(s, "g0", 6000); advanceStock(s, 15000);
    assert.deepEqual(stockView(s, "host").exchange!.signals, host.signals);
  }
});
test("Richtungen sind ohne Einsätze etwas besser als Zufall, nicht zuverlässig vorhersagbar", () => {
  const cohorts = [{ total: 0, hits: 0 }, { total: 0, hits: 0 }, { total: 0, hits: 0 }];
  for (let seed = 0; seed < 256; seed++) {
    const s = session(Math.imul(seed + 1, 0x9e3779b1) >>> 0, 0, 8);
    advanceStock(s, 6000);
    for (let round = 0, now = 6000; round < 8; round++, now += 10000) {
      const { series, signals } = stockView(s, "host").exchange!, before = series.map((line) => line.at(-1)!);
      ready(s, "host", now); advanceStock(s, now + 10000);
      signals.forEach((sign, i) => {
        const c = cohorts[sign + 1]; c.total++;
        if (Math.sign(series[i].at(-1)! - before[i]) === (sign || 1)) c.hits++;
      });
    }
  }
  cohorts.forEach((c, i) => {
    const rate = c.hits / c.total;
    assert.ok(c.total > 3000 && (i === 1 ? rate > .48 && rate < .52 : rate > .51 && rate < .56), `Gruppe ${i}: ${c.hits}/${c.total}`);
  });
});
test("Alte laufende Runden behalten Abstände, Limits und Restzeit beim Wiederherstellen", () => {
  const s = session(31, 0); delete s.market!.sampleSeconds;
  assert.equal(nextStockWake(s), 2000);
  advanceStock(s, 6000); ready(s, "host", 6100); advanceStock(s, 8100);
  const restored = restoreStockRoom(structuredClone(s));
  assert.equal(stockView(restored, "host").exchange!.sampleSeconds, 2);
  assert.equal(nextStockWake(restored), 10100); advanceStock(restored, 16100);
  assert.equal(restored.round, 2); assert.equal(restored.market!.series[0].length, 9);
});
test("Online-Lobby: vor 20 s bleibt der Platz, Reconnect löscht die Frist, genau bei 20 s wird er frei", () => {
  const s = stockRoom(seat("host", "Anna"), "012345"), guest = seat("g", "Ben"); s.players.push(guest);
  guest.online = false; guest.away = 100;
  assert.equal(nextStockWake(s), 20100); assert.equal(advanceStock(s, 20099), false);
  guest.online = true; guest.away = 0; assert.equal(nextStockWake(s), null); advanceStock(s, 40000);
  assert.equal(s.players.length, 2);
  guest.online = false; guest.away = 41000; advanceStock(s, 61000);
  assert.deepEqual(s.players.map((p) => p.id), ["host"]); assert.equal(nextStockWake(s), null);
});
test("20-s-Frist vor verspätetem Marktalarm: gleichzeitig getrennte Plätze scheiden gemeinsam aus", () => {
  const s = session(24, 2); s.code = "012345";
  invest(s, "host", "up", 10000n); invest(s, "g0", "down", 10000n);
  for (const p of s.players.slice(0, 2)) { p.online = false; p.away = 7000; }
  assert.equal(nextStockWake(s), 27000); assert.equal(advanceStock(s, 26999), false);
  advanceStock(s, 40000);
  const v = stockView(s, "g1");
  assert.equal(v.phase, "over"); assert.equal(v.exchange!.step, 6);
  assert.deepEqual(v.leaderboard.map((p) => [p.id, p.exitReason]), [["g1", undefined], ["host", "disconnected"], ["g0", "disconnected"]]);
  assert.equal(v.stats!.count, 2); assert.equal(v.host, "g1");
  const solo = session(31, 0); solo.players[0].online = false;
  advanceStock(solo, 30000); assert.equal(solo.players[0].out, false);
});
