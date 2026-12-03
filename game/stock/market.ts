export const firms = [
  { name: "Limmat Robotics", country: "Schweiz" }, { name: "Nordlicht Wind", country: "Dänemark" },
  { name: "Kumo Logic", country: "Japan" }, { name: "Meridian Freight", country: "Kanada" },
  { name: "Serra Foods", country: "Brasilien" }, { name: "Cape Gridware", country: "Südafrika" },
  { name: "Coral Storage", country: "Australien" }, { name: "Baltic Alloy", country: "Finnland" },
] as const;
export const startCash = 1_000_000n;
export const tickSeconds = 2;
export const investSeconds = 25;
export const previewSteps = 3;
export const roundSteps = 5;
const minRounds = 5, maxRounds = 50;
export const roundOptions = Array.from({ length: maxRounds - minRounds + 1 }, (_, i) => minRounds + i);
const openingIndex = 100_000;
export const stakePattern = /^[1-9]\d{0,127}$/;
export type RoundCount = typeof roundOptions[number];
export type Direction = "up" | "down";
export type StockCommand =
  | { type: "ROUNDS"; count: RoundCount }
  | { type: "START" | "PAUSE" | "REPLAY" | "NEXT" }
  | { type: "INVEST"; stock: number; direction: Direction; stake: string }
  | { type: "CASHOUT"; id: number };
type Position = { id: number; stock: number; direction: Direction; stake: bigint; entry: number };
type Account = { cash: bigint; positions: Position[]; feedback: string; roundOpening?: bigint; settlement?: { round: number; profit: bigint; payout: bigint } };
type Market = {
  rng: number; seq: number; step: number; series: number[][]; pressure: bigint[]; accounts: Record<string, Account>;
};
export const seat = (id: string, name: string) => ({ id, name, online: true, out: false, away: 0 });
export type StockRoom = {
  id: string; code: string; host: string; players: ReturnType<typeof seat>[];
  phase: "lobby" | "preview" | "investing" | "moving" | "over"; rounds: RoundCount; round: number; ticks: number; ready: string[];
  version: number; epoch: number; deadline: number; pausedAt: number | null; market: Market | null;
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
    rng, seq: 0, step: 0, series: firms.map(() => [openingIndex]), pressure: firms.map(() => 0n),
    accounts: Object.fromEntries(players.map((p) => [p.id, { cash: startCash, positions: [], feedback: "" }])),
  };
}
const latest = (m: Market, stock: number) => m.series[stock].at(-1)!;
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
function nextTick(m: Market) {
  m.step += tickSeconds;
  m.series.forEach((line, stock) => {
    const sample = random(m) * 2 - 1;
    const kind = random(m);
    const noise = kind < .08 ? Math.sign(sample) * (.10 + Math.abs(sample) * .09) : kind < .18 ? 0 : sample * .04;
    const net = Number(m.pressure[stock]);
    // Apply the signed sum once, not the impact of each bet. CHF 1'500 net adds 2.5 percentage points.
    const impact = .075 * net / (300_000 + Math.abs(net));
    line.push(Math.max(1, Math.round(line.at(-1)! * (1 + noise + impact))));
    m.pressure[stock] = 0n;
  });
  for (const a of Object.values(m.accounts)) {
    const count = a.positions.length;
    a.positions = a.positions.filter((p) => positionValue(p, latest(m, p.stock)) > 0n);
    const closed = count - a.positions.length;
    if (closed) a.feedback = `${closed} ${closed === 1 ? "Position" : "Positionen"} bei null geschlossen. Nur der jeweilige Einsatz ist verloren.`;
  }
}
function cashOutAll(m: Market, id: string) {
  const a = m.accounts[id];
  const before = a.cash;
  for (const p of a.positions) a.cash += positionValue(p, latest(m, p.stock));
  a.positions = [];
  return a.cash - before;
}
function openWindow(s: StockRoom, m: Market, at: number) {
  s.phase = "investing"; s.round++; s.ticks = 0; s.ready = [];
  s.deadline = at + investSeconds * 1000; s.epoch++;
  for (const a of Object.values(m.accounts)) { a.roundOpening = a.cash; a.feedback = ""; }
}
function startMovement(s: StockRoom, at: number) {
  s.phase = "moving"; s.ticks = 0; s.deadline = at + roundSteps * tickSeconds * 1000; s.epoch++;
  if (s.market) for (const a of Object.values(s.market.accounts)) a.feedback = "";
}
function startIfReady(s: StockRoom, now: number) {
  const active = s.players.filter((p) => !p.out);
  if (s.phase === "investing" && active.length && active.every((p) => s.ready.includes(p.id))) startMovement(s, now);
}
export function leaveStockRound(s: StockRoom, id: string, now: number) {
  const p = s.players.find((p) => p.id === id);
  check(p && s.market, "Kein aktiver Platz in diesem Raum.");
  p.out = true; cashOutAll(s.market, id); s.ready = s.ready.filter((seat) => seat !== id);
  startIfReady(s, now);
}
export function nextStockWake(s: StockRoom): number | null {
  if (s.pausedAt !== null || !s.market || s.phase === "over" || s.phase === "lobby") return null;
  if (s.phase === "investing") return s.deadline;
  const remaining = (s.phase === "preview" ? previewSteps : roundSteps) - s.ticks;
  return s.deadline - (remaining - 1) * tickSeconds * 1000;
}
export function advanceStock(s: StockRoom, now: number) {
  const m = s.market;
  let at = nextStockWake(s);
  if (!m || at === null || at > now) return false;
  // Use scheduled boundaries, not callback arrival time, even across a sleeping tab or Worker restart.
  while (at !== null && at <= now) {
    if (s.phase === "investing") startMovement(s, at);
    else {
      nextTick(m); s.ticks++;
      if (s.phase === "preview" && s.ticks === previewSteps) openWindow(s, m, at);
      else if (s.phase === "moving" && s.ticks === roundSteps) {
        for (const p of s.players.filter((p) => !p.out)) {
          const a = m.accounts[p.id], payout = cashOutAll(m, p.id);
          check(a.roundOpening !== undefined, "Rundenanfang für die Abrechnung fehlt.");
          a.settlement = { round: s.round, profit: a.cash - a.roundOpening, payout };
        }
        if (s.round === s.rounds) { s.phase = "over"; s.ready = []; s.deadline = 0; s.epoch++; }
        else openWindow(s, m, at);
      }
    }
    at = nextStockWake(s);
  }
  s.version++; return true;
}
export function stockAction(s: StockRoom, id: string, cmd: StockCommand, now: number, seed?: number) {
  check(s.players.some((p) => p.id === id && !p.out), "Kein aktiver Platz in diesem Raum.");
  advanceStock(s, now);
  if (cmd.type === "REPLAY") {
    check(s.phase === "over" && s.host === id, "Nur der Host kann eine neue Partie eröffnen.");
    s.phase = "lobby"; s.market = null; s.round = 0; s.ticks = 0; s.ready = []; s.players = s.players.filter((p) => !p.out && p.online); s.epoch++;
  } else if (cmd.type === "START" || cmd.type === "ROUNDS") {
    check(s.phase === "lobby" && s.host === id, "Nur der Host kann die Lobby einstellen und starten.");
    if (cmd.type === "ROUNDS") { check(roundOptions.includes(cmd.count), "Ungültige Rundenzahl."); s.rounds = cmd.count; }
    else {
      s.market = newMarket(s.players, seed ?? crypto.getRandomValues(new Uint32Array(1))[0]);
      s.deadline = now + previewSteps * tickSeconds * 1000; s.pausedAt = null; s.phase = "preview"; s.epoch++;
    }
  } else {
    const m = s.market;
    check(s.phase !== "over" && m, "Der Börsentag ist beendet.");
    if (cmd.type === "PAUSE") {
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
        const p = { id: ++m.seq, stock: cmd.stock, direction: cmd.direction, stake, entry: latest(m, cmd.stock) };
        a.cash -= stake; a.positions.push(p); m.pressure[p.stock] += p.direction === "up" ? stake : -stake;
        a.feedback = `${firms[p.stock].name}: ${chf(stake)} auf «${p.direction === "up" ? "Steigt" : "Fällt"}» gesetzt.`;
      } else if (cmd.type === "NEXT") {
        s.ready.push(id); startIfReady(s, now);
      } else if (cmd.type === "CASHOUT") {
        check(s.phase === "moving" && s.ticks > 0, "Auscashen ist nach dem ersten Kursschritt möglich.");
        const index = a.positions.findIndex((p) => p.id === cmd.id);
        check(index !== -1, "Diese Position ist nicht mehr offen oder gehört dir nicht.");
        const [p] = a.positions.splice(index, 1), value = positionValue(p, latest(m, p.stock));
        a.cash += value; a.feedback = `${firms[p.stock].name}: ${chf(value)} ausgecasht.`;
      }
    }
  }
  s.version++;
}
export function stockView(s: StockRoom, id: string) {
  const { market: m, ...room } = s;
  let previous = "", rank = 0;
  const results = !m || s.phase !== "over" ? [] : s.players.filter((p) => !p.out)
    .map((p) => ({ id: p.id, name: p.name, cash: m.accounts[p.id].cash }))
    .sort((a, b) => a.cash > b.cash ? -1 : a.cash < b.cash ? 1 : 0).map((r, i) => {
      const total = String(r.cash);
      if (total !== previous) rank = i + 1;
      previous = total; return { id: r.id, name: r.name, total, rank };
    });
  const a = m?.accounts[id];
  if (m) check(a, "Kein Konto für diesen Platz im Börsentag.");
  return { ...room, me: id, results, exchange: !m || !a ? null : {
    step: m.step, series: m.series, cash: String(a.cash), feedback: a.feedback,
    settlement: a.settlement ? { round: a.settlement.round, profit: String(a.settlement.profit), payout: String(a.settlement.payout) } : null,
    positions: a.positions.map((p) => ({ id: p.id, stock: p.stock, direction: p.direction, stake: String(p.stake), value: String(positionValue(p, latest(m, p.stock))) })),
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
  m.step = saved.phase === "over" || saved.phase === "auction" ? saved.duration * 60 : old.step;
  m.series = books.map((b) => {
    const line = [m.step === 0 ? b.close ?? b.last : b.opening];
    let bar = 0, price = b.opening;
    for (let t = tickSeconds; t <= m.step; t += tickSeconds) {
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
  for (const id of Object.keys(m.accounts)) cashOutAll(m, id);
  if (saved.phase === "over" || saved.phase === "auction" || (saved.pausedAt ?? now) >= saved.deadline) room.phase = "over";
  else { openWindow(room, m, now); if (saved.pausedAt !== null) room.pausedAt = now; }
  for (const a of Object.values(m.accounts)) a.feedback = "Zeitpartie übernommen: Bisherige Positionen wurden zum letzten Kurs ausgezahlt.";
  return room;
}
