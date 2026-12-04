import { electHost } from "../host.ts";

export const firms = [
  { name: "Limmat Robotics", country: "Schweiz" }, { name: "Nordlicht Wind", country: "Dänemark" },
  { name: "Kumo Logic", country: "Japan" }, { name: "Meridian Freight", country: "Kanada" },
  { name: "Serra Foods", country: "Brasilien" }, { name: "Cape Gridware", country: "Südafrika" },
  { name: "Coral Storage", country: "Australien" }, { name: "Baltic Alloy", country: "Finnland" },
] as const;
export const startCash = 1_000_000n;
const tickSeconds = 1;
export const investSeconds = 25;
export const previewSeconds = 6;
export const movementSeconds = 10;
export const reconnectSeconds = 20;
const minRounds = 5, maxRounds = 50;
export const roundOptions = Array.from({ length: maxRounds - minRounds + 1 }, (_, i) => minRounds + i);
const openingIndex = 100_000;
export const stakePattern = /^[1-9]\d{0,127}$/;
export type RoundCount = typeof roundOptions[number];
export type Direction = "up" | "down";
export type StockCommand =
  | { type: "ROUNDS"; count: RoundCount }
  | { type: "START" | "PAUSE" | "REPLAY" | "NEXT" | "RESIGN" }
  | { type: "INVEST"; stock: number; direction: Direction; stake: string; stopLoss?: string; takeProfit?: string }
  | { type: "CASHOUT"; id: number };
type Position = { id: number; stock: number; direction: Direction; stake: bigint; entry: number; stopLoss?: bigint; takeProfit?: bigint };
type Account = { cash: bigint; positions: Position[]; feedback: string; roundOpening?: bigint; limitPayout?: bigint; settlement?: { round: number; profit: bigint; payout: bigint } };
export const exitLabels = { left: "Spiel verlassen", disconnected: "20 s offline", resigned: "Aufgegeben", liquidated: "Liquidiert" } as const;
export const closeLabels = { manual: "Auscashen", round: "Rundenende", finish: "Spielende", stopLoss: "Stop-Loss", takeProfit: "Gewinnziel",
  ...exitLabels } as const;
type ExitReason = keyof typeof exitLabels;
type CloseReason = keyof typeof closeLabels;
type Trade = { player: string; stock: number; direction: Direction; stake: bigint; profit: bigint; round: number; reason: CloseReason };
type TradeStats = { count: number; wins: number; losses: number; stakes: bigint; best: Trade | null; worst: Trade | null; partial: boolean };
const emptyStats = (partial: boolean): TradeStats => ({ count: 0, wins: 0, losses: 0, stakes: 0n, best: null, worst: null, partial });
type Market = {
  rng: number; seq: number; step: number; series: number[][]; pressure: bigint[]; accounts: Record<string, Account>; stats?: TradeStats;
  sampleSeconds?: number; signals?: (-1 | 0 | 1)[];
};
type StockSeat = { id: string; name: string; online: boolean; out: boolean; away: number; exitReason?: ExitReason };
export const seat = (id: string, name: string): StockSeat => ({ id, name, online: true, out: false, away: 0 });
export type StockRoom = {
  id: string; code: string; host: string; players: ReturnType<typeof seat>[];
  phase: "lobby" | "preview" | "investing" | "moving" | "over"; rounds: RoundCount; round: number; ticks: number; ready: string[];
  version: number; epoch: number; deadline: number; pausedAt: number | null; market: Market | null; endReason?: "rounds" | "elimination";
};
export const stockRoom = (host: ReturnType<typeof seat>, code = ""): StockRoom => ({
  id: crypto.randomUUID(), code, host: host.id, players: [host], phase: "lobby", rounds: 8, round: 0, ticks: 0, ready: [], version: 0, epoch: 0,
  deadline: 0, pausedAt: null, market: null,
});
const currency = new Intl.NumberFormat("de-CH", { style: "currency", currency: "CHF", maximumFractionDigits: 0, minimumFractionDigits: 0 });
export function chf(cents: bigint | string) {
  const n = BigInt(cents), abs = n < 0n ? -n : n;
  return `${n < 0n ? "−" : ""}${currency.format(abs / 100n)}.${String(abs % 100n).padStart(2, "0")}`;
}
function check(value: unknown, message: string): asserts value {
  if (!value) throw Error(message);
}
function newMarket(players: StockRoom["players"], rng: number): Market {
  return {
    rng, seq: 0, step: 0, sampleSeconds: tickSeconds, series: firms.map(() => [openingIndex]), pressure: firms.map(() => 0n), stats: emptyStats(false),
    accounts: Object.fromEntries(players.map((p) => [p.id, { cash: startCash, positions: [], feedback: "" }])),
  };
}
const latest = (m: Market, stock: number) => m.series[stock].at(-1)!;
// In-flight games from the previous release keep their original history spacing and deadlines.
const spacing = (m: Market) => m.sampleSeconds ?? 2;
export const changePercent = (price: number, entry: number) => (price - entry) / entry * 100;
export function positionValue(p: Pick<Position, "stake" | "entry" | "direction">, price: number) {
  const entry = BigInt(p.entry), delta = BigInt(price) - entry;
  const numerator = p.stake * (entry + (p.direction === "up" ? 5n : -5n) * delta);
  return numerator <= 0n ? 0n : (numerator + entry / 2n) / entry;
}
function random(m: Market) {
  m.rng = (Math.imul(1664525, m.rng) + 1013904223) >>> 0;
  return m.rng / 4294967296;
}
const equity = (m: Market, a: Account) => a.positions.reduce((sum, p) => sum + positionValue(p, latest(m, p.stock)), a.cash);

function bookExit(m: Market, player: string, p: Position, round: number, reason: CloseReason, value: bigint) {
  const profit = value - p.stake, trade: Trade = { player, stock: p.stock, direction: p.direction, stake: p.stake, profit, round, reason };
  const stats = m.stats ??= emptyStats(true);
  m.accounts[player].cash += value;
  stats.count++; stats.stakes += p.stake;
  if (profit > 0n) stats.wins++;
  if (profit < 0n) stats.losses++;
  if (!stats.best || profit > stats.best.profit) stats.best = trade;
  if (!stats.worst || profit < stats.worst.profit) stats.worst = trade;
}
function nextTick(m: Market, round: number) {
  m.step += spacing(m);
  m.series.forEach((line, stock) => {
    // At most a two-percentage-point tilt in the sign of a non-flat random move.
    const u = random(m), split = .5 - .02 * (m.signals?.[stock] ?? 0);
    const sample = (u - split) / (u < split ? split : 1 - split);
    const kind = random(m);
    const noise = kind < .12 ? Math.sign(sample) * (.075 + Math.abs(sample) * .085) : kind < .20 ? 0 : sample * .045;
    const net = Number(m.pressure[stock]);
    // Apply the signed sum once, not the impact of each bet. CHF 1'500 net adds 2.5 percentage points.
    const impact = .075 * net / (300_000 + Math.abs(net));
    line.push(Math.max(1, Math.round(line.at(-1)! * (Math.exp(noise) + impact))));
    m.pressure[stock] = 0n;
  });
  for (const [id, a] of Object.entries(m.accounts)) {
    const feedback: string[] = [];
    a.positions = a.positions.filter((p) => {
      const value = positionValue(p, latest(m, p.stock)), profit = value - p.stake;
      const reason = value === 0n ? "liquidated" : p.stopLoss !== undefined && profit <= -p.stopLoss ? "stopLoss" :
        p.takeProfit !== undefined && profit >= p.takeProfit ? "takeProfit" : null;
      if (!reason) return true;
      bookExit(m, id, p, round, reason, value);
      a.limitPayout = (a.limitPayout ?? 0n) + value;
      feedback.push(`${firms[p.stock].name}: ${closeLabels[reason]}, ${chf(value)} ausgezahlt.`);
      return false;
    });
    if (feedback.length) a.feedback = `Runde ${round}: ${feedback.join(" ")}`;
  }
}
function settleAccount(m: Market, id: string, round: number, reason: CloseReason) {
  const a = m.accounts[id];
  const before = a.cash;
  for (const p of a.positions) bookExit(m, id, p, round, reason, positionValue(p, latest(m, p.stock)));
  a.positions = [];
  if (round > 0) {
    check(a.roundOpening !== undefined, "Rundenanfang für die Abrechnung fehlt.");
    a.settlement = { round, profit: a.cash - a.roundOpening, payout: a.cash - before + (a.limitPayout ?? 0n) };
  }
}
function openWindow(s: StockRoom, m: Market, at: number) {
  s.phase = "investing"; s.round++; s.ticks = 0; s.ready = [];
  s.deadline = at + investSeconds * 1000; s.epoch++;
  m.signals = m.series.map((line) => {
    let votes = 0;
    for (let i = Math.max(1, line.length - 5); i < line.length; i++) votes += Math.sign(line[i] - line[i - 1]);
    return votes >= 2 ? 1 : votes <= -2 ? -1 : 0;
  });
  for (const a of Object.values(m.accounts)) { a.roundOpening = a.cash; a.limitPayout = 0n; }
}
function startMovement(s: StockRoom, at: number) {
  s.phase = "moving"; s.ticks = 0; s.deadline = at + movementSeconds * 1000; s.epoch++;
  if (s.market) for (const a of Object.values(s.market.accounts)) a.feedback = "";
}
function startIfReady(s: StockRoom, now: number) {
  const active = s.players.filter((p) => !p.out);
  if (s.phase === "investing" && active.length && active.every((p) => s.ready.includes(p.id))) startMovement(s, now);
}
function eliminate(s: StockRoom, m: Market, p: StockSeat, reason: ExitReason) {
  settleAccount(m, p.id, s.round, reason);
  p.out = true; p.exitReason = reason; s.ready = s.ready.filter((id) => id !== p.id);
}
function finish(s: StockRoom, reason: "rounds" | "elimination") {
  s.phase = "over"; s.endReason = reason; s.ready = []; s.deadline = 0; s.pausedAt = null; s.epoch++;
}
function afterElimination(s: StockRoom, m: Market, now: number) {
  electHost(s);
  const active = s.players.filter((p) => !p.out);
  if (!active.length || (s.players.length > 1 && active.length === 1)) {
    for (const p of active) settleAccount(m, p.id, s.round, "finish");
    finish(s, "elimination"); return;
  }
  startIfReady(s, now);
}
export function leaveStockRound(s: StockRoom, id: string, now: number, reason: "left" | "resigned" = "left") {
  const p = s.players.find((p) => p.id === id);
  check(p && s.market, "Kein Platz in diesem Raum.");
  if (s.phase === "over" || p.out) return;
  eliminate(s, s.market, p, reason); afterElimination(s, s.market, now);
}
function replayHost(s: StockRoom) {
  const online = s.players.filter((p) => p.online && p.exitReason !== "left");
  return online.find((p) => p.id === s.host)?.id ?? online.find((p) => !p.out)?.id ?? online[0]?.id;
}
function nextQuoteWake(s: StockRoom): number | null {
  if (s.pausedAt !== null || !s.market || s.phase === "over" || s.phase === "lobby") return null;
  if (s.phase === "investing") return s.deadline;
  const duration = s.phase === "preview" ? previewSeconds : movementSeconds;
  return s.deadline - (duration - (s.ticks + 1) * spacing(s.market)) * 1000;
}
export function nextStockWake(s: StockRoom): number | null {
  const quote = nextQuoteWake(s);
  if (!s.code || s.phase === "over") return quote;
  const due = Math.min(quote ?? Infinity, ...s.players.filter((p) => !p.online && !p.out).map((p) => p.away + reconnectSeconds * 1000));
  return Number.isFinite(due) ? due : null;
}
export function advanceStock(s: StockRoom, now: number) {
  const m = s.market;
  let at = nextStockWake(s);
  if (at === null || at > now) return false;
  // Use scheduled boundaries, not callback arrival time, even across a sleeping tab or Worker restart.
  while (at !== null && at <= now) {
    const time = at;
    const expired = s.code ? s.players.filter((p) => !p.online && !p.out && p.away + reconnectSeconds * 1000 <= time) : [];
    if (expired.length) {
      if (s.phase === "lobby") {
        s.players = s.players.filter((p) => !expired.includes(p)); electHost(s);
      } else {
        check(m, "Aktiver Börsenraum ohne Kursdaten.");
        // Expire the whole cohort before declaring a survivor, including after a delayed alarm.
        for (const p of expired) eliminate(s, m, p, "disconnected");
        afterElimination(s, m, at);
      }
    } else if (s.phase === "investing") startMovement(s, at);
    else {
      check(m, "Aktiver Börsenraum ohne Kursdaten.");
      nextTick(m, s.round); s.ticks++;
      const bankrupt = s.players.filter((p) => !p.out && equity(m, m.accounts[p.id]) <= 0n);
      for (const p of bankrupt) eliminate(s, m, p, "liquidated");
      if (bankrupt.length) afterElimination(s, m, at);
      if (s.phase === "preview" && s.ticks * spacing(m) === previewSeconds) openWindow(s, m, at);
      else if (s.phase === "moving" && s.ticks * spacing(m) === movementSeconds) {
        for (const p of s.players.filter((p) => !p.out)) settleAccount(m, p.id, s.round, "round");
        if (s.round === s.rounds) finish(s, "rounds");
        else openWindow(s, m, at);
      }
    }
    at = nextStockWake(s);
  }
  s.version++; return true;
}
export function stockAction(s: StockRoom, id: string, cmd: StockCommand, now: number, seed?: number) {
  advanceStock(s, now);
  check(s.players.some((p) => p.id === id && (!p.out || cmd.type === "REPLAY")), "Kein aktiver Platz in diesem Raum.");
  if (cmd.type === "REPLAY") {
    check(s.phase === "over" && replayHost(s) === id, "Nur die Spielleitung kann eine neue Partie eröffnen.");
    s.phase = "lobby"; delete s.endReason; s.market = null; s.round = 0; s.ticks = 0; s.ready = []; s.host = id;
    s.players = s.players.filter((p) => p.online && p.exitReason !== "left").map((p) => seat(p.id, p.name)); s.epoch++;
  } else if (cmd.type === "START" || cmd.type === "ROUNDS") {
    check(s.phase === "lobby" && s.host === id, "Nur der Host kann die Lobby einstellen und starten.");
    if (cmd.type === "ROUNDS") { check(roundOptions.includes(cmd.count), "Ungültige Rundenzahl."); s.rounds = cmd.count; }
    else {
      s.market = newMarket(s.players, seed ?? crypto.getRandomValues(new Uint32Array(1))[0]);
      s.deadline = now + previewSeconds * 1000; s.pausedAt = null; s.phase = "preview"; s.epoch++;
    }
  } else {
    const m = s.market;
    check(s.phase !== "over" && m, "Der Börsentag ist beendet.");
    if (cmd.type === "RESIGN") leaveStockRound(s, id, now, "resigned");
    else if (cmd.type === "PAUSE") {
      check(!s.code, "Online läuft die Börsenuhr für alle weiter.");
      if (s.pausedAt === null) s.pausedAt = now;
      else { s.deadline += now - s.pausedAt; s.pausedAt = null; }
    } else {
      check(s.pausedAt === null, "Der Börsentag ist pausiert.");
      const a = m.accounts[id];
      if (cmd.type === "INVEST" || cmd.type === "NEXT")
        check(s.phase === "investing" && !s.ready.includes(id), "Dein Entscheidungsfenster ist geschlossen.");
      if (cmd.type === "INVEST") {
        check(Number.isInteger(cmd.stock) && !!firms[cmd.stock] && (cmd.direction === "up" || cmd.direction === "down"), "Ungültige Firma oder Richtung.");
        check(typeof cmd.stake === "string" && stakePattern.test(cmd.stake), "Der Einsatz muss mindestens einen Rappen betragen.");
        const stake = BigInt(cmd.stake);
        check(stake <= a.cash, "Der Einsatz übersteigt dein verfügbares Spielgeld.");
        for (const limit of [cmd.stopLoss, cmd.takeProfit])
          check(limit === undefined || (typeof limit === "string" && stakePattern.test(limit)), "Jedes Limit muss ein positiver CHF-Betrag sein.");
        const stopLoss = cmd.stopLoss === undefined ? undefined : BigInt(cmd.stopLoss), takeProfit = cmd.takeProfit === undefined ? undefined : BigInt(cmd.takeProfit);
        check(stopLoss === undefined || stopLoss <= stake, "Der Stop-Loss darf den Einsatz nicht übersteigen.");
        const p = { id: ++m.seq, stock: cmd.stock, direction: cmd.direction, stake, entry: latest(m, cmd.stock), stopLoss, takeProfit };
        a.cash -= stake; a.positions.push(p); m.pressure[p.stock] += p.direction === "up" ? stake : -stake;
        a.feedback = `${firms[p.stock].name}: ${chf(stake)} auf «${p.direction === "up" ? "Steigt" : "Fällt"}» gesetzt.`;
      } else if (cmd.type === "NEXT") {
        s.ready.push(id); startIfReady(s, now);
      } else if (cmd.type === "CASHOUT") {
        check(s.phase === "moving" && s.ticks > 0, "Auscashen ist nach dem ersten Kursschritt möglich.");
        const index = a.positions.findIndex((p) => p.id === cmd.id);
        check(index !== -1, "Diese Position ist nicht mehr offen oder gehört dir nicht.");
        const [p] = a.positions.splice(index, 1), value = positionValue(p, latest(m, p.stock));
        bookExit(m, id, p, s.round, "manual", value); a.feedback = `${firms[p.stock].name}: ${chf(value)} ausgecasht.`;
      }
    }
  }
  s.version++;
}
export function stockView(s: StockRoom, id: string) {
  const { market: m, ...room } = s;
  let previous = "", rank = 0;
  const leaderboard = !m ? [] : s.players.map((p) => ({ p, a: m.accounts[p.id], worth: equity(m, m.accounts[p.id]) }))
    .sort((a, b) => Number(a.p.out) - Number(b.p.out) || (a.worth > b.worth ? -1 : a.worth < b.worth ? 1 : 0)).map(({ p, a, worth }, i) => {
      const total = String(worth);
      if (!p.out && total !== previous) rank = i + 1;
      previous = total; return { id: p.id, name: p.name, total, cash: String(a.cash), rank: p.out ? null : rank, exitReason: p.exitReason };
    });
  const results = s.phase === "over" ? leaderboard.filter((p) => p.rank !== null) : [];
  const stats = s.phase === "over" && m ? m.stats ?? emptyStats(true) : null;
  const summary = (t: Trade | null) => t && ({ ...t, stake: String(t.stake), profit: String(t.profit) });
  const a = m?.accounts[id];
  if (m) check(a, "Kein Konto für diesen Platz im Börsentag.");
  return { ...room, me: id, leaderboard, results, canReplay: s.phase === "over" && replayHost(s) === id,
    stats: stats && { ...stats, stakes: String(stats.stakes), best: summary(stats.best), worst: summary(stats.worst) }, exchange: !m || !a ? null : {
    step: m.step, sampleSeconds: spacing(m), signals: m.signals ?? firms.map(() => 0 as const), series: m.series, cash: String(a.cash), feedback: a.feedback,
    settlement: a.settlement ? { round: a.settlement.round, profit: String(a.settlement.profit), payout: String(a.settlement.payout) } : null,
    positions: a.positions.map((p) => ({ id: p.id, stock: p.stock, direction: p.direction, stake: String(p.stake), value: String(positionValue(p, latest(m, p.stock))),
      stopLoss: p.stopLoss?.toString(), takeProfit: p.takeProfit?.toString() })),
  } };
}
export type StockView = ReturnType<typeof stockView>;

export type LegacyQuote = { opening: number; last: number; close: number | null; bars: { time: number; price: number }[] };
type LegacyMarket = {
  step: number; rng: number; books: LegacyQuote[];
  accounts: Record<string, { cash: number; positions: { qty: number }[] }>;
};
type TimedRoom = Omit<StockRoom, "phase" | "market" | "rounds" | "round" | "ticks" | "ready"> & {
  duration: 5 | 8 | 15; started: number; phase: "lobby" | "trading" | "auction" | "over"; market: Market | LegacyMarket | null;
};
export type SavedStockRoom = StockRoom | TimedRoom;
function convertLegacyMarket(saved: TimedRoom, old: LegacyMarket, books: LegacyQuote[]) {
  check(books.length === firms.length, "Gespeicherte Kurse sind unvollständig.");
  const m = newMarket(saved.players, old.rng);
  m.sampleSeconds = 2;
  m.step = saved.phase === "over" || saved.phase === "auction" ? saved.duration * 60 : old.step;
  m.series = books.map((b) => {
    const line = [m.step === 0 ? b.close ?? b.last : b.opening];
    let bar = 0, price = b.opening;
    for (let t = spacing(m); t <= m.step; t += spacing(m)) {
      while (b.bars[bar] && b.bars[bar].time + 10 <= t) {
        if (b.bars[bar].time >= 0) price = b.bars[bar].price;
        bar++;
      }
      line.push(t === m.step ? b.close ?? b.last : price);
    }
    return line;
  });
  for (const p of saved.players) {
    const a = old.accounts[p.id];
    m.accounts[p.id].cash = BigInt(a.cash) + a.positions.reduce((sum, pos, i) => sum + BigInt(pos.qty) * BigInt(books[i].close ?? books[i].last), 0n);
  }
  return m;
}
export function restoreStockRoom(saved: SavedStockRoom, storedBooks?: LegacyQuote[], now = Date.now()): StockRoom {
  if ("rounds" in saved) return saved;
  const room: StockRoom = { id: saved.id, code: saved.code, host: saved.host, players: saved.players, phase: "lobby", rounds: saved.duration,
    round: 0, ticks: 0, ready: [], deadline: 0, version: saved.version + 1, epoch: saved.epoch + 1, pausedAt: null, market: null };
  const old = saved.market;
  if (!old) { check(saved.phase === "lobby", "Gespeicherter Börsentag ohne Kursdaten."); return room; }
  const m = "books" in old ? convertLegacyMarket(saved, old, storedBooks ?? old.books) : structuredClone(old);
  room.market = m; m.pressure.fill(0n);
  for (const a of Object.values(m.accounts)) { a.cash = equity(m, a); a.positions = []; }
  m.stats = emptyStats(true);
  if (saved.phase === "over" || saved.phase === "auction" || (saved.pausedAt ?? now) >= saved.deadline) room.phase = "over";
  else { openWindow(room, m, now); if (saved.pausedAt !== null) room.pausedAt = now; }
  for (const a of Object.values(m.accounts)) a.feedback = "Zeitpartie übernommen: Bisherige Positionen wurden zum letzten Kurs ausgezahlt.";
  return room;
}
