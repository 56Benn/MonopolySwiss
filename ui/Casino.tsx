import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { ArrowLeftRight, Clock3, DoorOpen, Eye, Hand, Plus, Spade } from "lucide-react";
import { cardValue, dealStep, dealerStep, decisionMs, holeReveal, minStake, normalLimit, score, settleStart, stakeLimit, verdictStep } from "../game/casino";
import { M, money, tokenColors } from "../game/board";
import type { View } from "../game/view";
import { Avatar, type Sender } from "./panels";
import { playSound } from "./tableSound";

const rankFiles = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const rankNames = ["Ass", "2", "3", "4", "5", "6", "7", "8", "9", "10", "Bube", "Dame", "König"];
const suitFiles = ["S", "H", "D", "C"];
const suitNames = ["Pik", "Herz", "Karo", "Kreuz"];
const cardImage = (value: number) => `/cards/${rankFiles[value % 13]}${suitFiles[Math.floor(value / 13)]}.webp`;
type Point = { x: number; y: number };
function useNow(interval = 100) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(timer);
  }, [interval]);
  return now;
}
function useSize() {
  const ref = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 800, h: 460 });
  useLayoutEffect(() => {
    const node = ref.current!;
    const measure = () => setSize({ w: node.clientWidth, h: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}
export function CasinoInvite({ v, send }: { v: View; send: Sender }) {
  const table = v.casino!, host = v.players.find((person) => person.id === table.host), mine = table.host === v.me;
  const now = useNow(250), left = Math.max(0, Math.ceil((v.deadline - now) / 1000));
  const focus = useRef<HTMLButtonElement>(null);
  useEffect(() => { focus.current?.focus(); }, []);
  return <div className="casino-invite" role="dialog" aria-modal="true" aria-label="Casino-Einladung">
    <motion.section initial={{ scale: 0.86, opacity: 0, y: 24 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={{ duration: 0.55, ease: "easeOut" }}>
      <span className="invite-seal"><Spade size={30} /></span>
      <small>{mine ? "CASINO-BONUS" : "EINLADUNG"}</small>
      {mine ? <>
        <h2>Du hast {money(table.bonus)} bekommen</h2>
        <p>Behalte das Geld oder spiele damit Blackjack. Im Casino setzt du {table.vip.includes(v.me) ? "dank VIP-Karte ohne Limit" : `bis zu ${money(table.bonus * 4)} CHF`}.</p>
        <div className="invite-actions">
          <button onClick={() => send({ type: "CASINO_SKIP" })}>Annehmen</button>
          <button ref={focus} className="primary" onClick={() => send({ type: "CASINO_ENTER" })}>Annehmen & ins Casino</button>
        </div>
      </> : <>
        <h2>Einladung ins Casino</h2>
        <p>{host?.name} lädt den Tisch zu einer Runde Blackjack ein. {table.vip.includes(v.me) ? "Mit deiner VIP-Karte setzt du ohne Limit." : `Einsatz bis ${money(table.bonus)} CHF.`}</p>
        <div className="invite-actions"><button ref={focus} className="primary" onClick={() => send({ type: "CASINO_ENTER" })}>Ins Casino gehen</button></div>
      </>}
      <small className="invite-clock" role="timer">Automatisch im Casino in {left} s</small>
    </motion.section>
  </div>;
}
function Card({ value, at, from, hidden, flip, appear, sound }: { value: number; at: Point; from: Point; hidden?: boolean; flip?: boolean; appear: number; sound: boolean }) {
  const fresh = Date.now() - appear < 900;
  useEffect(() => { if (fresh && sound) playSound(flip ? "flip" : "card"); }, [fresh, sound, flip]);
  const suit = Math.floor(value / 13), points = cardValue(value);
  return <motion.div
    className={`bj-card ${hidden ? "back" : ""}`}
    role="img"
    aria-label={hidden ? "Verdeckte Karte" : `${suitNames[suit]} ${rankNames[value % 13]}, Wert ${points === 11 ? "1 oder 11" : points}`}
    initial={!fresh ? false : flip ? { x: at.x, y: at.y, rotateY: 90 } : { x: from.x, y: from.y, rotate: -18, opacity: 0.3 }}
    animate={{ x: at.x, y: at.y, rotate: 0, opacity: 1, rotateY: 0 }}
    transition={{ duration: flip ? 0.6 : 0.9, ease: [0.2, 0.75, 0.3, 1] }}
  >
    {hidden ? <i className="bj-back" /> : <img src={cardImage(value)} alt="" draggable={false} />}
  </motion.div>;
}
function Stack({ amount, from, to, label }: { amount: number; from: Point; to: Point; label?: string }) {
  return <motion.div className="money-stack" initial={{ x: from.x, y: from.y, opacity: 0.4, scale: 0.85 }} animate={{ x: to.x, y: to.y, opacity: 1, scale: 1 }} transition={{ duration: 1.1, ease: "easeInOut" }}>
    <i /><i /><i /><b>{label ?? money(amount)}</b>
  </motion.div>;
}
function Felt() {
  return <svg className="bj-felt-print" viewBox="0 0 1000 620" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs>
      <path id="bj-arc-1" d="M 150 120 Q 500 330 850 120" />
      <path id="bj-arc-2" d="M 175 152 Q 500 360 825 152" />
      <path id="bj-arc-3" d="M 135 198 Q 500 432 865 198" />
    </defs>
    <text className="bj-print-big"><textPath href="#bj-arc-1" startOffset="50%" textAnchor="middle">BLACKJACK ZAHLT 3 : 2</textPath></text>
    <text className="bj-print-small"><textPath href="#bj-arc-2" startOffset="50%" textAnchor="middle">DEALER ZIEHT BIS 16 · STEHT AB 17</textPath></text>
    <path className="bj-ribbon" d="M 110 172 Q 500 404 890 172 L 905 214 Q 500 452 95 214 Z" />
    <text className="bj-print-ribbon"><textPath href="#bj-arc-3" startOffset="50%" textAnchor="middle">GLEICHSTAND BEI 21 GEWINNT DER SPIELER</textPath></text>
  </svg>;
}
export function CasinoFloor({ v, send, sound, leave }: { v: View; send: Sender; sound: boolean; leave: () => void }) {
  const table = v.casino!, now = useNow(100), [felt, { w, h }] = useSize();
  const [amount, setAmount] = useState(""), [confirmHit, setConfirmHit] = useState(false);
  const [flight, setFlight] = useState<{ amount: number; from: Point; at: number } | null>(null);
  const input = useRef<HTMLInputElement>(null), balance = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (let value = 0; value < 52; value++) new Image().src = cardImage(value);
  }, []);
  const seats = table.seats.length ? table.seats : [];
  const count = Math.max(1, seats.length);
  const cw = Math.max(44, Math.min(112, w * (count <= 2 ? 0.1 : count <= 4 ? 0.085 : 0.07))), ch = cw * 1.452, fan = cw * 0.42, spotR = cw * 0.4;
  const shoe = { x: w * 0.87 - cw / 2, y: h * 0.04 };
  const dealer = { x: w / 2, y: h * 0.05 };
  const seatPoint = (index: number) => {
    const angle = ((25 + (130 * (index + 0.5)) / count) * Math.PI) / 180;
    return { x: w / 2 + w * 0.37 * Math.cos(angle), y: h * 0.36 + h * 0.3 * Math.sin(angle) };
  };
  const settle = table.settledAt || 0, dealt = table.dealtAt || 0, hands = table.hands, result = v.result;
  const extra = Math.max(0, table.dealer.length - 2);
  const handTime = (index: number) => settle + settleStart + extra * dealerStep + index * verdictStep;
  const order = (card: number, hand: number) => dealt + (card * (hands.length + 1) + hand) * dealStep;
  const handIndexes = (id: string) => hands.map((hand, index) => ({ hand, index })).filter((item) => item.hand.id === id);
  // Karten f\u00e4chern leicht \u00fcberlappend \u00fcber dem Setzfeld; geteilte H\u00e4nde liegen nebeneinander.
  const handLeft = (anchor: Point, cards: number, part: number, parts: number) => anchor.x + (part - (parts - 1) / 2) * (cw + fan * 2) - (cw + fan * (cards - 1)) / 2;
  const cardAt = (anchor: Point, slot: number, cards: number, part: number, parts: number) => ({ x: handLeft(anchor, cards, part, parts) + slot * fan, y: anchor.y - ch / 2 - slot * 2 });
  const me = v.players.find((person) => person.id === v.me)!, myHands = handIndexes(v.me);
  const mySeat = seats.indexOf(v.me), actor = v.phase === "blackjack" ? hands[table.cursor] : undefined;
  const pending = result ? myHands.reduce((total, { index }) => total + (now < handTime(index) + 2400 ? result.hands[index]?.paid ?? 0 : 0), 0) : 0;
  const limit = stakeLimit(table, v.me), vip = limit > normalLimit(table, v.me);
  const center = (element: HTMLElement | null): Point => {
    const box = felt.current?.getBoundingClientRect(), rect = element?.getBoundingClientRect();
    return box && rect ? { x: rect.left - box.left + rect.width / 2 - 30, y: rect.top - box.top } : { x: w / 2, y: h };
  };
  const lastFlight = useRef(0);
  useEffect(() => {
    if (!flight) return;
    const timer = setTimeout(() => setFlight(null), 1300);
    return () => clearTimeout(timer);
  }, [flight]);
  const verdicts = useRef(new Set<string>());
  useEffect(() => {
    if (!sound || !result) return;
    result.hands.forEach((hand, index) => {
      const key = `${settle}:${index}`;
      if (now >= handTime(index) && !verdicts.current.has(key)) {
        verdicts.current.add(key);
        playSound(hand.id === v.me ? (hand.net > 0 ? "win" : hand.net < 0 ? "lose" : "chip") : "chip");
      }
    });
  });
  const left = v.deadline ? Math.max(0, v.deadline - now) : 0;
  const arrived = table.arrived.length, deciding = table.answers.length;
  const watcher = !seats.includes(v.me) || (["blackjack", "casinoSettle"].includes(v.phase) && !myHands.length);
  const dealerCards = settle ? table.dealer : table.dealer.length ? [table.dealer[0], -1] : [];
  const dealerAppear = (index: number) => (index < 2 ? order(index, hands.length) : settle + settleStart + (index - 2) * dealerStep);
  const dealerShown = dealerCards.filter((_, index) => dealt > 0 && now >= dealerAppear(index));
  const holeOpen = !!settle && now >= settle + holeReveal;
  // Punkte z\u00e4hlen nur sichtbare, aufgedeckte Karten und wachsen so Karte f\u00fcr Karte.
  const dealerPoints = dealerShown.filter((_, index) => index !== 1 || holeOpen);
  const dealerLeft = dealer.x - (cw + fan * (dealerShown.length - 1)) / 2;
  return <section className="casino-floor" aria-label="Blackjack-Tisch">
    <header className="casino-top">
      <span><Spade size={16} />BLACKJACK · {v.phase === "casinoInvite" ? "Ankunft" : v.phase === "casinoJoin" ? "Teilnahme" : v.phase === "casinoBet" ? "Eins\u00e4tze" : v.phase === "blackjack" ? "Spiel" : "Abrechnung"}</span>
      {watcher && <span className="spectators"><Eye size={15} />Zuschauermodus</span>}
      {watcher && <button onClick={leave}><DoorOpen size={15} />Zur\u00fcck zum Brett</button>}
    </header>
    <div className="bj-table" ref={felt} style={{ ["--card-w" as string]: `${cw}px` }}>
      <div className="bj-felt" aria-hidden="true"><Felt /></div>
      <div className="bj-shoe" style={{ left: shoe.x, top: shoe.y }} aria-label="Kartenschlitten" role="img"><i /><i /><i /></div>
      {dealerPoints.length > 0 && <span className="bj-score" style={{ left: dealerLeft - 8, top: dealer.y + ch * 0.35 }} aria-label={`Dealer ${score(dealerPoints)} Punkte`}>{score(dealerPoints)}</span>}
      {dealt > 0 && dealerCards.map((value, index) => {
        const appear = dealerAppear(index);
        if (now < appear) return null;
        const hole = index === 1 && !holeOpen;
        const at = { x: dealerLeft + index * fan, y: dealer.y - index * 2 };
        return <Card key={`d${index}${hole ? "h" : ""}`} value={hole ? 0 : value} hidden={hole} flip={index === 1 && !hole} appear={index === 1 && !hole ? settle + holeReveal : appear} sound={sound} from={shoe} at={at} />;
      })}
      {seats.map((id, seat) => {
        const person = v.players.find((other) => other.id === id)!, anchor = seatPoint(seat), mine = handIndexes(id);
        const active = actor?.id === id, spotY = anchor.y + ch / 2 + spotR + 8;
        const spot = { x: anchor.x - 30, y: spotY - 14 };
        return <div key={id} className="bj-seat-layer">
          <i className="bj-spot" data-active={active} style={{ left: anchor.x, top: spotY, width: spotR * 2, height: spotR * 2, borderColor: tokenColors[person.token] }} />
          {mine.map(({ hand, index }, part) => {
            const verdict = result && settle && now >= handTime(index) ? result.hands[index] : null;
            const visible = hand.cards.filter((_, slot) => slot >= 2 || hand.split || now >= order(slot, index));
            const leftX = handLeft(anchor, hand.cards.length, part, mine.length);
            return <div key={index}>
              {hand.cards.map((value, slot) => {
                const appear = slot < 2 && !hand.split ? order(slot, index) : 0;
                if (appear && now < appear) return null;
                return <Card key={slot} value={value} appear={appear || now} sound={sound} from={shoe} at={cardAt(anchor, slot, hand.cards.length, part, mine.length)} />;
              })}
              {visible.length > 0 && <span className="bj-score" data-bust={score(visible) > 21 || undefined} style={{ left: leftX - 8, top: anchor.y - ch * 0.15 }} aria-label={`${person.name} ${score(visible)} Punkte`}>{score(visible)}</span>}
              {verdict && <span className="bj-verdict" data-result={verdict.net > 0 ? "win" : verdict.net < 0 ? "lose" : "push"} style={{ left: leftX + (cw + fan * (hand.cards.length - 1)) / 2, top: anchor.y - ch / 2 - 30 }}>{verdict.net > 0 ? "Gewonnen" : verdict.net < 0 ? "Verloren" : "Unentschieden"}</span>}
              {(!verdict || now < handTime(index) + 1100) && hand.stake > 0 && !(verdict && verdict.net < 0 && now >= handTime(index)) && !(flight && id === v.me && now < flight.at + 1150) && <Stack amount={hand.stake} from={spot} to={spot} />}
              {verdict && verdict.net < 0 && now < handTime(index) + 1200 && <Stack amount={hand.stake} from={spot} to={{ x: dealer.x - 30, y: dealer.y + ch / 2 }} />}
              {verdict && verdict.net > 0 && now < handTime(index) + 1400 && <Stack amount={verdict.paid - verdict.stake!} label={`+${money(verdict.paid - verdict.stake!)}`} from={{ x: dealer.x - 30, y: dealer.y + ch / 2 }} to={spot} />}
              {verdict && verdict.paid > 0 && now >= handTime(index) + 1400 && now < handTime(index) + 2500 && <Stack amount={verdict.paid} from={spot} to={id === v.me ? center(balance.current) : { x: anchor.x - 30, y: spotY + spotR }} />}
            </div>;
          })}
          <div className="bj-seat" data-active={active} style={{ left: anchor.x, top: spotY + spotR + 6, borderColor: tokenColors[person.token] }}>
            <Avatar token={person.token} photo={person.photo} />
            <span><b>{person.id === v.me ? "Du" : person.name}</b><small>{mine.length ? `Einsatz ${mine.map(({ hand }) => money(hand.stake)).join(" / ")}` : v.phase === "casinoBet" ? "setzt \u2026" : "dabei"}</small></span>
            {active && <i className="seat-timer" style={{ width: `${Math.min(100, (left / decisionMs) * 100)}%` }} />}
          </div>
        </div>;
      })}
      {flight && mySeat >= 0 && <Stack key={flight.at} amount={flight.amount} from={flight.from} to={{ x: seatPoint(mySeat).x - 30, y: seatPoint(mySeat).y + ch / 2 + spotR - 6 }} />}
      {v.phase === "casinoInvite" && <div className="bj-center" role="status"><Clock3 size={18} />Alle kommen an \u00b7 {arrived}/{table.queue.length}</div>}
      {v.phase === "casinoJoin" && (table.answers.includes(v.me) ? <div className="bj-center" role="status">{seats.includes(v.me) ? "Du spielst mit." : "Du schaust zu."} Entscheidungen: {deciding}/{table.queue.length}</div>
        : <div className="bj-center bj-choice" role="dialog" aria-label="Teilnahme">
          <strong>Spielst du mit?</strong>
          <small role="timer">{Math.ceil(left / 1000)} s</small>
          <div><button onClick={() => send({ type: "CASINO_JOIN", yes: false })}>Nicht teilnehmen</button><button className="primary" disabled={me.cash! < minStake} onClick={() => send({ type: "CASINO_JOIN", yes: true })}>Teilnehmen</button></div>
        </div>)}
    </div>
    <footer className="bj-controls">
      <div className="bj-balance" ref={balance}><small>KONTOSTAND</small><b>{money(v.own.cash - pending)} CHF</b></div>
      {v.phase === "casinoBet" && seats.includes(v.me) && !myHands.length && <form className="bj-bet" onSubmit={(event) => {
        event.preventDefault();
        const value = Math.round(Number(amount) * 100) * minStake;
        if (Date.now() - lastFlight.current < 1500) return;
        lastFlight.current = Date.now();
        setFlight({ amount: value, from: center(input.current), at: Date.now() });
        if (sound) playSound("chip");
        send({ type: "PLACE_CASINO_BET", amount: value });
      }}>
        <label>Dein Einsatz (in M)<input ref={input} type="number" min="0.01" step="0.01" max={Math.min(limit, v.own.cash) / M} required value={amount} placeholder={`0.01 \u2013 ${money(Math.min(limit, v.own.cash))}`} onChange={(event) => setAmount(event.target.value)} /></label>
        <button className="primary" disabled={!amount || Number(amount) < 0.01 || Math.round(Number(amount) * 100) * minStake > Math.min(limit, v.own.cash)}>Setzen</button>
        <button type="button" onClick={() => send({ type: "PLACE_CASINO_BET", amount: null })}>Doch nicht spielen</button>
        <small role="timer">Noch {Math.ceil(left / 1000)} s \u00b7 {vip ? "VIP-Karte: ohne Limit" : `h\u00f6chstens ${money(limit)} CHF`} \u00b7 jeder Betrag ab 0.01M</small>
      </form>}
      {v.phase === "casinoBet" && (myHands.length > 0 || !seats.includes(v.me)) && <p role="status">{myHands.length ? `Dein Einsatz: ${money(myHands[0].hand.stake)} CHF.` : "Du schaust zu."} Die anderen setzen noch \u00b7 {Math.ceil(left / 1000)} s</p>}
      {v.phase === "blackjack" && actor && (actor.id === v.me ? <div className="bj-actions">
        <div className="bj-side">
          <button className="bj-round double" disabled={!(actor.cards.length === 2 && !actor.doubled && v.own.cash >= actor.stake)} onClick={() => send({ type: "BLACKJACK_DOUBLE" })}><b>2\u00d7</b><small>Verdoppeln</small></button>
          <button className="bj-round split" disabled={!(actor.cards.length === 2 && !actor.split && actor.cards[0] % 13 === actor.cards[1] % 13 && v.own.cash >= actor.stake)} onClick={() => send({ type: "BLACKJACK_SPLIT" })}><b><ArrowLeftRight size={22} /></b><small>Teilen</small></button>
        </div>
        <span className="decision-clock" role="timer"><i style={{ width: `${Math.min(100, (left / decisionMs) * 100)}%` }} />{Math.ceil(left / 1000)} s</span>
        <div className="bj-side">
          <button className="bj-round stand" onClick={() => send({ type: "BLACKJACK_STAND" })}><b><Hand size={24} /></b><small>Bleiben</small></button>
          <button className="bj-round hit" onClick={() => (score(actor.cards) >= 19 ? setConfirmHit(true) : send({ type: "BLACKJACK_HIT" }))}><b><Plus size={26} /></b><small>Karte ziehen</small></button>
        </div>
      </div> : <p role="status">{v.players.find((person) => person.id === actor.id)?.name} entscheidet \u00b7 {Math.ceil(left / 1000)} s</p>)}
      {v.phase === "casinoSettle" && <p role="status">Der Dealer deckt auf und rechnet von rechts nach links ab.</p>}
    </footer>
    {confirmHit && actor && <div className="bj-confirm" role="alertdialog" aria-label="Wirklich ziehen?">
      <p>Du hast {score(actor.cards)} Punkte. Willst du wirklich noch eine Karte ziehen?</p>
      <div><button onClick={() => setConfirmHit(false)}>Nein, bleiben lassen</button><button className="primary" onClick={() => { setConfirmHit(false); send({ type: "BLACKJACK_HIT" }); }}>Ja, Karte ziehen</button></div>
    </div>}
  </section>;
}
