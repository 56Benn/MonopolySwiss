import { useEffect, useRef, useState } from "react";
import { Clock3, Copy } from "lucide-react";
import { changePercent, chf, closeLabels, exitLabels, firms, investSeconds, previewSteps, roundOptions, roundSteps, startCash, tickSeconds, type Direction, type StockCommand, type StockView } from "../game/stock/market";
import { Modal } from "./panels";
import { connectStock } from "./stockTransport";
import { forget, type GameChannel, type Link, type Mode } from "./transport";

type Data = NonNullable<StockView["exchange"]>;
type Send = (cmd: StockCommand) => void;
const signed = (n: bigint) => `${n > 0n ? "+" : ""}${chf(n)}`;
const decimal = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const axisDecimal = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1, signDisplay: "exceptZero" });
const percent = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${decimal.format(Math.abs(n))} %`;
const seconds = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
const palette = ["#7ed8ff", "#ffae6d", "#d0a6ff", "#83e3a8", "#ff90ac", "#efda76", "#6bd9ce", "#a9b5ff"];
const sinceStart = (line: number[]) => changePercent(line.at(-1)!, line[0]);
function percentTicks(lines: number[][]) {
  const low = Math.min(...lines.map((l) => Math.min(...l))), high = Math.max(...lines.map((l) => Math.max(...l)));
  const span = Math.max(2, high - low), target = span / 4, unit = 10 ** Math.floor(Math.log10(target));
  const step = [1, 2, 2.5, 5, 10].find((n) => n * unit >= target)! * unit;
  const center = (high + low) / 2, bottom = Math.floor((center - span / 2) / step), top = Math.ceil((center + span / 2) / step);
  return Array.from({ length: top - bottom + 1 }, (_, i) => (top - i) * step);
}
function Clock({ v }: { v: StockView }) {
  const [now, update] = useState(Date.now);
  useEffect(() => { const t = setInterval(() => update(Date.now()), 250); return () => clearInterval(t); }, []);
  const rest = Math.max(0, Math.ceil((v.deadline - (v.pausedAt ?? now)) / 1000));
  return <div className="exchange-clock"><Clock3 size={18} /><b role="timer">{seconds(rest)}</b><span>{v.pausedAt !== null ? "Pausiert" : v.phase === "investing" ? "Entscheidungszeit" : `${v.ticks} / ${v.phase === "preview" ? previewSteps : roundSteps} Kursschritte`}</span></div>;
}
function LiveGraph({ data, stock, choose, offerJump }: { data: Data; stock: number; choose: (i: number) => void; offerJump: boolean }) {
  const [recent, setRecent] = useState(true);
  const end = data.series[0].length - 1, start = recent ? Math.max(0, end - 30 / tickSeconds) : 0;
  const lines = data.series.map((line) => line.slice(start).map((price) => changePercent(price, line[0])));
  const ticks = percentTicks(lines), top = ticks[0], bottom = ticks.at(-1)!;
  const times = [...new Set([0, Math.round((end - start) / 2), end - start])];
  const x = (i: number) => 5 + 590 * i / Math.max(1, end - start);
  const y = (pct: number) => 5 + (top - pct) / (top - bottom) * 290;
  const order = [...firms.keys()].filter((i) => i !== stock).concat(stock);
  return <section className="stock-panel chart-panel" aria-label="Kurse aller acht Firmen">
    <div className="chart-kicker"><small>KURSVERÄNDERUNG SEIT SPIELSTART</small>{offerJump && <a className="stake-jump" href="#rundenmenue">Zum Einsatz ↓</a>}</div><h2>Alle Firmen im Vergleich</h2>
    <div className="chart-toolbar">
      <div className="chart-focus" style={{ borderColor: palette[stock] }}><span>{firms[stock].name}</span><b>{percent(lines[stock].at(-1)!)}</b></div>
      <div className="chart-range" role="group" aria-label="Zeitraum"><button aria-pressed={recent} onClick={() => setRecent(true)}>Letzte 30 s</button>
        <button aria-pressed={!recent} onClick={() => setRecent(false)}>Gesamter Verlauf</button></div>
    </div>
    <figure className="live-chart">
      <div className="live-axis" aria-hidden="true">{ticks.map((n) => <span key={n}>{axisDecimal.format(n)} %</span>)}</div>
      <svg viewBox="0 0 600 300" preserveAspectRatio="none" role="img" aria-label={`Kursveränderung seit Start in Prozent. Hervorgehoben: ${firms[stock].name}.`}>
        {times.map((k) => <line key={k} x1={x(k)} x2={x(k)} y1={5} y2={295} className="time-line" />)}
        {ticks.map((n) => <line key={n} x1={0} x2={600} y1={y(n)} y2={y(n)} className={n === 0 ? "zero-line" : "grid-line"} />)}
        {order.map((i) => <g key={i} data-stock={i} data-selected={i === stock} stroke={palette[i]} fill={palette[i]}>
          <title>{firms[i].name}: {percent(lines[i].at(-1)!)}</title>
          <polyline fill="none" strokeWidth={i === stock ? 3.5 : 1.6} vectorEffect="non-scaling-stroke" strokeLinejoin="round"
            points={lines[i].map((n, k) => `${x(k).toFixed(2)},${y(n).toFixed(2)}`).join(" ")} />
          {i === stock && <circle cx={x(end - start)} cy={y(lines[i].at(-1)!)} r="3.5" stroke="var(--ivory)" vectorEffect="non-scaling-stroke" />}
        </g>)}
      </svg>
      <div className="chart-times">{times.map((k) => <span key={k} style={{ left: `${x(k) / 6}%` }}>{seconds((start + k) * tickSeconds)}</span>)}</div>
      <figcaption>Kurszeit (min:s) · Einsatzpausen zählen nicht mit.</figcaption>
    </figure>
    <div className="stock-legend" role="group" aria-label="Linie hervorheben">
      {firms.map((f, i) => <button key={f.name} aria-pressed={i === stock} onClick={() => choose(i)}>
        <i style={{ backgroundColor: palette[i] }} aria-hidden="true" /><span>{f.name}<small>{percent(sinceStart(data.series[i]))}</small></span></button>)}
    </div>
  </section>;
}
function RoundReceipt({ data }: { data: Data }) {
  const r = data.settlement;
  return r && <section className="round-receipt" aria-label="Rundenabrechnung"><div><span>Runde {r.round} abgerechnet</span>
    <b className={BigInt(r.profit) < 0n ? "negative" : "positive"}>{signed(BigInt(r.profit))}</b></div><small>Automatisch ausgezahlt: {chf(r.payout)}</small></section>;
}
const directionText = (direction: Direction) => direction === "up" ? "↑ Steigt" : "↓ Fällt";
function cents(input: string) {
  const match = /^(\d{1,126})(?:[.,](\d{1,2}))?$/.exec(input.trim());
  return match ? BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0")) : 0n;
}
function InvestmentTicket({ stock, cash, send, disabled }: { stock: number; cash: bigint; send: Send; disabled: boolean }) {
  const [amount, setAmount] = useState(""), [direction, select] = useState<Direction | null>(null);
  const [stop, setStop] = useState(""), [target, setTarget] = useState("");
  const stake = cents(amount), stopLoss = stop.trim() ? cents(stop) : undefined, takeProfit = target.trim() ? cents(target) : undefined;
  const valid = stake > 0n && stake <= cash, validStop = stopLoss === undefined || (stopLoss > 0n && stopLoss <= stake), validTarget = takeProfit === undefined || takeProfit > 0n;
  const canConfirm = valid && direction !== null && validStop && validTarget && !disabled;
  return <form className="round-ticket" onSubmit={(e) => {
    e.preventDefault();
    if (!canConfirm || !direction) return;
    send({ type: "INVEST", stock, direction, stake: String(stake), stopLoss: stopLoss?.toString(), takeProfit: takeProfit?.toString() });
    select(null);
  }}>
    <label>Einsatz in CHF<input type="text" inputMode="decimal" maxLength={129} value={amount} placeholder="z. B. 100" disabled={disabled}
      onChange={(e) => setAmount(e.target.value)} aria-invalid={amount !== "" && !valid} aria-describedby="stake-help" /></label>
    <small id="stake-help">{amount && !valid ? (stake > cash ? "Nicht genügend Spielgeld verfügbar." : "Bitte einen positiven Betrag mit höchstens zwei Nachkommastellen eingeben.") :
      "Faktor 5 · Du riskierst höchstens deinen Einsatz."}</small>
    <div className="direction-buttons" role="group" aria-label="Richtung wählen">{(["up", "down"] as const).map((d) =>
      <button type="button" key={d} data-direction={d} disabled={disabled} aria-pressed={direction === d} onClick={() => select(d)}>{directionText(d)}</button>)}</div>
    <details className="stock-limits"><summary>Stop-Loss und Gewinnziel (optional)</summary>
      <p>Trage den Verlust oder Gewinn in CHF ein, bei dem automatisch ausgecasht wird. Es gilt der erste Kurs, der die Grenze erreicht oder überschreitet.</p>
      <label>Stop-Loss: Verlust in CHF<input inputMode="decimal" maxLength={129} value={stop} placeholder="Ohne Limit" disabled={disabled}
        onChange={(e) => setStop(e.target.value)} aria-invalid={!validStop} aria-describedby={!validStop ? "stop-error" : undefined} /></label>
      {!validStop && <small id="stop-error">Positiver Betrag, höchstens so viel wie dein Einsatz.</small>}
      <label>Gewinnziel: Gewinn in CHF<input inputMode="decimal" maxLength={129} value={target} placeholder="Ohne Limit" disabled={disabled}
        onChange={(e) => setTarget(e.target.value)} aria-invalid={!validTarget} aria-describedby={!validTarget ? "target-error" : undefined} /></label>
      {!validTarget && <small id="target-error">Bitte einen positiven CHF-Betrag eingeben.</small>}
    </details>
    {direction && valid && <p className="ticket-preview">{firms[stock].name} · {directionText(direction)} · {chf(stake)}
      {stopLoss !== undefined && validStop && <> · Stop-Loss −{chf(stopLoss)}</>}{takeProfit !== undefined && validTarget && <> · Gewinnziel +{chf(takeProfit)}</>}</p>}
    <button className="primary wide" disabled={!canConfirm}>Einsatz bestätigen</button>
  </form>;
}
function StakeMenu({ v, stock, choose, send, disabled }: { v: StockView; stock: number; choose: (i: number) => void; send: Send; disabled: boolean }) {
  const data = v.exchange!, deciding = v.phase === "investing", ready = v.ready.includes(v.me);
  const self = v.players.find((p) => p.id === v.me)!, cash = BigInt(data.cash);
  const line = data.series[stock], last = line.at(-1)!, since = sinceStart(line), delta = changePercent(last, line.at(-2) ?? last);
  return <aside id="rundenmenue" tabIndex={-1} className="stock-panel stake-menu" aria-label="Einsatz und Positionen">
    <header className="round-heading"><div><small>{v.round ? `RUNDE ${v.round} VON ${v.rounds}` : "VORLAUF"}</small>
      <h2>{self.out ? "Ausgeschieden" : deciding ? ready ? "Bereit" : "Dein Entscheid" : "Kurse beobachten"}</h2></div>
      <div><small>Freies Spielgeld</small><strong className="stock-cash">{chf(cash)}</strong></div></header>
    <label>Firma<select value={stock} onChange={(e) => choose(Number(e.target.value))}>{firms.map((f, i) => <option key={f.name} value={i}>{f.name} · {f.country}</option>)}</select></label>
    <dl className="stock-changes"><div><dt>Seit Start</dt><dd className={since < 0 ? "negative" : "positive"}>{percent(since)}</dd></div>
      <div><dt>Letztes Update</dt><dd className={delta < 0 ? "negative" : "positive"}>{percent(delta)}</dd></div></dl>
    {self.out ? <p className="round-hint">{self.exitReason ? exitLabels[self.exitReason] : "Ausgeschieden"}. Du kannst zuschauen oder das Spiel verlassen.</p> :
      deciding && !ready ? <div><InvestmentTicket key={stock} stock={stock} cash={cash} send={send} disabled={disabled} />
      <button className="round-next" disabled={disabled} onClick={() => send({ type: "NEXT" })}>{data.positions.length ? "Weiter" : "Passen"}</button>
    </div> : <p className="round-hint">{ready && deciding ? "Dein Entscheid steht. Sobald alle bereit sind, läuft der Kurs weiter." :
      v.phase === "preview" ? "Schau dir den Vorlauf an. Danach kannst du für die erste Runde setzen." : "Die Kurse bewegen sich. Offene Positionen werden am Rundenende automatisch ausgezahlt."}</p>}
    {deciding && v.code && <small className="round-readiness">{v.ready.length} von {v.players.filter((p) => !p.out).length} bereit</small>}
    {data.feedback && !(deciding && ready) && <p className="trade-feedback" role="status">{data.feedback}</p>}
    <section className="round-positions" aria-label="Offene Positionen"><h3>Positionen dieser Runde <span>{data.positions.length}</span></h3>
      {!data.positions.length && <small>Keine offenen Positionen.</small>}
      <ul className="stock-positions">{data.positions.map((p) => {
        const pnl = BigInt(p.value) - BigInt(p.stake);
        return <li key={p.id}><strong>{firms[p.stock].name} · {p.direction === "up" ? "↑ Steigt" : "↓ Fällt"}</strong>
          <div><span>Einsatz {chf(p.stake)}</span><b aria-label={`Gewinn oder Verlust: ${signed(pnl)}`} className={pnl < 0n ? "negative" : "positive"}>{signed(pnl)}</b></div>
          {(p.stopLoss || p.takeProfit) && <small>{[p.stopLoss && `Stop-Loss −${chf(p.stopLoss)}`, p.takeProfit && `Gewinnziel +${chf(p.takeProfit)}`].filter(Boolean).join(" · ")}</small>}
          {v.phase === "moving" && <div><small>Wert {chf(p.value)}</small><button disabled={disabled || v.ticks === 0} onClick={() => send({ type: "CASHOUT", id: p.id })}>Auscashen</button></div>}</li>;
      })}</ul>
    </section><RoundReceipt data={data} />
  </aside>;
}
function Leaderboard({ v }: { v: StockView }) {
  const ended = v.phase === "over";
  return <section className="stock-panel stock-leaders" aria-label={ended ? "Schlussrangliste" : "Live-Rangliste"}>
    <h2>{ended ? "Schlussrangliste" : "Live-Rangliste"}</h2>
    <p>Vermögen = freies Spielgeld + aktueller Positionswert.</p>
    <ol>{v.leaderboard.map((row) => <li key={row.id} data-out={row.rank === null}>
      <strong>{row.rank === null ? "–" : `${row.rank}.`} {row.name}{row.id === v.me ? " · Du" : ""}</strong>
      <b>{chf(row.total)}</b><small>Frei: {chf(row.cash)}</small>
      {row.rank === null && <small>Ausgeschieden{row.exitReason && ` · ${exitLabels[row.exitReason]}`}</small>}
    </li>)}</ol>
  </section>;
}
function FinalStats({ v }: { v: StockView }) {
  const stats = v.stats!;
  const winners = v.results.filter((r) => r.rank === 1).map((r) => r.name);
  const trade = (t: typeof stats.best, label: string) => <article className="trade-highlight"><small>{label}</small>
    {t ? <><strong>{v.players.find((p) => p.id === t.player)!.name} · {signed(BigInt(t.profit))}</strong>
      <span>{firms[t.stock].name} · {directionText(t.direction)} · Runde {t.round}</span><small>Einsatz {chf(t.stake)} · {closeLabels[t.reason]}</small></> : <span>Kein erfasster Trade.</span>}
  </article>;
  return <section className="stock-panel stock-summary" aria-label="Partieauswertung"><small>BÖRSENSCHLUSS</small>
    <h2>{winners.length > 1 ? `Geteilter Sieg: ${winners.join(" & ")}` : winners.length ? `Gewinner: ${winners[0]}` : "Kein Gewinner"}</h2>
    <p>{v.endReason === "elimination" ? (winners.length ? "Letzter aktiver Platz. Verbliebene Positionen wurden ausgezahlt." : "Alle Plätze sind ausgeschieden.") : `Alle ${v.rounds} Runden sind abgerechnet.`}</p>
    <div className="trade-highlights">{trade(stats.best, "Bester Trade")}{trade(stats.worst, "Schlechtester Trade")}</div>
    <p>{stats.count} abgeschlossene Trades · {stats.wins} mit Gewinn · {stats.losses} mit Verlust · {stats.count - stats.wins - stats.losses} ohne Veränderung. Insgesamt eingesetzt: {chf(stats.stakes)}.</p>
    {stats.partial && <small>Bei dieser übernommenen Partie sind nur Abschlüsse seit der Aktualisierung erfasst.</small>}
  </section>;
}
function Trading({ v, send, offline, leave }: { v: StockView; send: Send; offline: boolean; leave: () => void }) {
  const [stock, choose] = useState(0), data = v.exchange!;
  const active = v.players.some((p) => p.id === v.me && !p.out);
  return <>{v.phase === "over" && <FinalStats v={v} />}<Leaderboard v={v} />
    <div className="stock-terminal"><LiveGraph data={data} stock={stock} choose={choose} offerJump={active && v.phase === "investing" && !v.ready.includes(v.me)} />
    {v.phase !== "over" ? <StakeMenu v={v} stock={stock} choose={choose} send={send} disabled={offline || v.pausedAt !== null} /> :
      <section className="stock-panel"><h2>Dein Ergebnis</h2><p>Endvermögen <b>{chf(data.cash)}</b> · {signed(BigInt(data.cash) - startCash)}</p><RoundReceipt data={data} />
        <div className="stock-actions"><button disabled={offline || !v.canReplay} onClick={() => send({ type: "REPLAY" })}>Nochmals spielen</button><button onClick={leave}>Zur Spielauswahl</button></div>
      </section>}
  </div></>;
}
export default function Stock() {
  const initialCode = new URLSearchParams(location.search).get("raum") ?? "";
  const [v, update] = useState<StockView | null>(null), [mode, setMode] = useState<Mode | null>(initialCode ? "join" : null);
  const [name, setName] = useState(localStorage.getItem("sm-name") ?? ""), [code, setCode] = useState(initialCode);
  const [error, notice] = useState(""), [busy, setBusy] = useState(false), [exit, confirmExit] = useState<"leave" | "resign" | null>(null);
  const [link, setLink] = useState<Link>({ state: "online", attempt: 0, retryAt: 0 }), channel = useRef<GameChannel<StockCommand> | null>(null);
  const connect = async (choice: Mode, restore = false) => {
    setBusy(true); notice("");
    try {
      const conn = await connectStock(choice, name.trim(), code, restore, update, notice, setLink);
      channel.current?.close(); channel.current = conn; setMode(null);
      if (name.trim()) localStorage.setItem("sm-name", name.trim());
    } catch (e) { notice(e instanceof Error ? e.message : "Verbindung fehlgeschlagen."); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    const saved = localStorage.getItem("stock-mode"), previous = JSON.parse(localStorage.getItem("stock-online") ?? "{}");
    if (saved && (!initialCode || (saved === "online" && initialCode === previous.code)))
      void connect(saved === "online" ? "resume" : "local", true);
    return () => channel.current?.close();
  }, []);
  const leave = async () => {
    try {
      await channel.current?.leave?.(); channel.current?.close(); await forget("stock"); location.assign(location.pathname);
    } catch (e) { confirmExit(null); notice(e instanceof Error ? e.message : "Verlassen fehlgeschlagen."); }
  };
  const send: Send = (cmd) => { notice(""); channel.current?.send(cmd); };
  const host = v?.players.find((p) => p.id === v.host), offline = !!v?.code && link.state !== "online";
  const invite = v && `${location.origin}${location.pathname}?spiel=boerse&raum=${v.code}`;
  return <main className={`deck-shell${v?.exchange ? " stock-session" : ""}`}>
    <header className="deck-mast"><span className="deck-wordmark">SPIELDECK</span><span>02 / BÖRSE</span>
      {!v ? <a href="./">Zur Spielauswahl</a> : <div className="stock-exit-actions">
        {v.exchange && v.phase !== "over" && v.players.some((p) => p.id === v.me && !p.out) && <button disabled={offline} onClick={() => confirmExit("resign")}>Aufgeben</button>}
        <button onClick={() => confirmExit("leave")}>Spiel verlassen</button></div>}</header>
    {error && <p className="stock-error" role="alert">{error}</p>}
    {link.state !== "online" && <p role="status" className="stock-feedback">{link.state === "closed" ? "Platz nicht mehr verfügbar." : "Verbindung zur Börse wird hergestellt …"} {link.state === "lost" && <button onClick={() => channel.current?.reconnect?.()}>Neu verbinden</button>}</p>}
    {!v ? <section className="deck-intro"><small>SIMULATION · FIKTIVES SPIELGELD</small><h1>Stock Market Simulator</h1>
      <p>Starte mit CHF 10’000. Beobachte acht internationale Firmen und entscheide jede Runde neu: Steigt, fällt oder lieber passen?</p>
      <div className="stock-actions">{([["local", "Solo spielen"], ["create", "Lobby erstellen"], ["join", "Lobby beitreten"]] as const).map(([m, label]) => <button className={m === "local" ? "primary" : ""} key={m} disabled={busy} onClick={() => { notice(""); setMode(m); }}>{label}</button>)}</div>
      {mode && <Modal title={mode === "local" ? "Solo spielen" : mode === "create" ? "Lobby erstellen" : "Lobby beitreten"} close={() => setMode(null)}>
        <form onSubmit={(e) => { e.preventDefault(); void connect(mode); }}><label>Gastname<input autoFocus required maxLength={22} pattern=".*\S.*" value={name} onChange={(e) => setName(e.target.value)} /></label>
          {mode === "join" && <label>Raumnummer<input inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(e) => setCode(e.target.value)} /></label>}
          {error && <p role="alert">{error}</p>}<button disabled={busy} className="primary">{mode === "join" ? "Beitreten" : "Lobby öffnen"}</button></form></Modal>}
    </section> : v.phase === "lobby" ? <section className="stock-panel stock-lobby"><small>{v.code ? "PRIVATER RAUM" : "SOLO"}</small><h1>Börsenlobby</h1>
      {v.code && <p>Raum <b>{v.code}</b> <button title="Einladungslink kopieren" onClick={() => navigator.clipboard.writeText(invite!).then(() => notice("Einladungslink kopiert."), () => notice(`Einladungslink: ${invite}`))}><Copy size={15} />Einladen</button></p>}
      <ul>{v.players.map((p) => <li key={p.id}>{p.name}{p.id === v.host ? " · Host" : ""}{p.id === v.me ? " · Du" : ""}{!p.online ? " · offline" : ""}</li>)}</ul>
      <label>Anzahl Runden<select disabled={offline || v.me !== v.host} value={v.rounds} onChange={(e) => send({ type: "ROUNDS", count: Number(e.target.value) })}>{roundOptions.map((n) => <option value={n} key={n}>{n} Runden</option>)}</select></label>
      <p>Nach einem kurzen Vorlauf hast du pro Runde {investSeconds} Sekunden zum Investieren oder Passen. Sind alle bereit, starten die {roundSteps} Kursschritte sofort. Am Rundenende wird ausgecasht.</p>
      {v.me === v.host ? <button className="primary" disabled={offline} onClick={() => send({ type: "START" })}>Handel starten</button> : <p>Der Host startet den Börsentag.</p>}
    </section> : <><div className="stock-bar"><b>{v.phase === "over" ? "Partie beendet" : v.phase === "preview" ? "Kursvorschau" : `Runde ${v.round} von ${v.rounds}`}</b>
      {v.phase !== "over" && <Clock v={v} />}<span>Host: {host?.name ?? "–"}</span>
      {!v.code && v.phase !== "over" && <button onClick={() => send({ type: "PAUSE" })}>{v.pausedAt === null ? "Pausieren" : "Fortsetzen"}</button>}{v.pausedAt !== null && <a href="./">Zur Spielauswahl</a>}</div>
      <h1 className="stock-heading">Stock Market Simulator</h1><Trading v={v} send={send} offline={offline} leave={() => void leave()} /></>}
    {exit === "resign" && <Modal title="Partie aufgeben?" close={() => confirmExit(null)}><p>Du scheidest aus und kannst nicht mehr gewinnen. Deine offenen Positionen werden zum aktuellen Kurs ausgecasht. Du kannst bis zum Schluss zuschauen.</p>
      <button onClick={() => confirmExit(null)}>Abbrechen</button><button className="danger" onClick={() => { confirmExit(null); send({ type: "RESIGN" }); }}>Aufgabe bestätigen</button></Modal>}
    {exit === "leave" && <Modal title="Spiel verlassen?" close={() => confirmExit(null)}><p>{v?.code ? (v.phase === "lobby" || v.phase === "over" ? "Du verlässt diesen Raum." : "Beim Verlassen scheidest du aus. Deine offenen Positionen werden zum aktuellen Kurs ausgecasht.") : "Der lokale Börsentag wird gelöscht. Mit Pausieren kannst du ihn stattdessen behalten."}</p>
      <button className="primary" onClick={() => void leave()}>Spiel verlassen</button></Modal>}
  </main>;
}
