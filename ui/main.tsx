import ReactDOM from "react-dom/client";
import { lazy, Suspense } from "react";
import { ArrowUpRight, ChartCandlestick, Dices } from "lucide-react";
import "@fontsource-variable/manrope";
import "@fontsource/barlow-condensed/700.css";
import "./style.css";
import "./spieldeck.css";

const Board = lazy(() => import("./App").then((m) => ({ default: m.App })));
const Stock = lazy(() => import("./Stock"));
function Selection() {
  return <main className="deck-shell deck-home">
    <header className="deck-mast"><span className="deck-wordmark">SPIELDECK</span><span>Privater Spielclub</span></header>
    <div className="deck-intro"><small>SPIELAUSWAHL</small><h1>Was spielen wir?</h1><p>Allein einsteigen oder Freunde an deinen Tisch einladen. Ohne Anmeldung, mit Spielgeld.</p></div>
    <nav className="game-cards" aria-label="Spiel wählen">
      <a href="?spiel=monopoly" aria-labelledby="board-title"><Dices size={38} /><small>01 · BRETTSPIEL</small><h2 id="board-title">Monopoly</h2><p>Firmen kaufen, Mieten kassieren und am Schweizer Spieltisch verhandeln.</p><b>{localStorage.getItem("sm-mode") ? "Spieltisch fortsetzen" : "Zum Spieltisch"} <ArrowUpRight /></b></a>
      <a href="?spiel=boerse" aria-labelledby="stock-title"><ChartCandlestick size={38} /><small>02 · SIMULATION</small><h2 id="stock-title">Stock Market Simulator</h2><p>Acht internationale Firmen, ein Live-Graph und deine Entscheidung: Steigt oder fällt der Kurs?</p><b>{localStorage.getItem("stock-mode") ? "Börsentag fortsetzen" : "Zur Börse"} <ArrowUpRight /></b></a>
    </nav>
  </main>;
}
const params = new URLSearchParams(location.search);
const legacy = !location.search && localStorage.getItem("sm-mode") && !localStorage.getItem("sm-kind");
if (legacy) history.replaceState(null, "", "?spiel=monopoly");
const game = params.get("spiel") ?? (params.has("raum") || legacy ? "monopoly" : null);
ReactDOM.createRoot(document.getElementById("root")!).render(<Suspense fallback={<p role="status">Spiel wird geladen …</p>}>
  {game === "boerse" ? <Stock /> : game === "monopoly" ? <Board /> : <Selection />}
</Suspense>);
