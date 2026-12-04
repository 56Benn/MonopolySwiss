import { get, set } from "idb-keyval";
import { advanceStock, nextStockWake, restoreStockRoom, seat, stockAction, stockRoom, stockView, type SavedStockRoom, type StockRoom, type StockCommand, type StockView } from "../game/stock/market";
import { connectOnline, stockKey, type GameChannel, type Link, type Mode } from "./transport";

export async function connectStock(mode: Mode, name: string, code: string, restore: boolean, sink: (v: StockView) => void,
  notice: (message: string) => void, link: (value: Link) => void): Promise<GameChannel<StockCommand>> {
  if (mode !== "local") return connectOnline<StockView, StockCommand>(mode, "stock", { name, code }, sink, notice, () => {}, link,
    (v, offset) => ({ ...v, deadline: v.deadline ? v.deadline + offset : 0 }));
  const saved = restore ? await get<SavedStockRoom>(stockKey) : undefined;
  if (restore && !saved) throw Error("Der gespeicherte Börsentag wurde nicht gefunden.");
  let state = saved ? restoreStockRoom(saved) : stockRoom(seat(crypto.randomUUID(), name)), closed = false;
  const id = state.players[0].id;
  let timer: ReturnType<typeof setTimeout>, queue = Promise.resolve();
  const schedule = () => {
    clearTimeout(timer);
    const at = nextStockWake(state);
    if (!closed && at !== null) timer = setTimeout(() => enqueue(), Math.max(1, at - Date.now()));
  };
  const persist = async (s: StockRoom) => {
    await set(stockKey, s); state = s;
    if (!closed) { sink(stockView(s, id)); schedule(); }
  };
  const enqueue = (cmd?: StockCommand) => {
    const epoch = state.epoch;
    queue = queue.then(async () => {
      if (closed) return;
      const now = Date.now(), next = structuredClone(state);
      if (advanceStock(next, now)) await persist(next);
      else if (!cmd) schedule();
      if (cmd) {
        if (next.epoch !== epoch) throw Error("Die Handelsphase hat gewechselt.");
        stockAction(next, id, cmd, now); await persist(next);
      }
    }).catch((e: Error) => notice(e.message));
  };
  advanceStock(state, Date.now()); await persist(state);
  localStorage.setItem("stock-mode", "local");
  return { send: enqueue, close: () => { closed = true; clearTimeout(timer); }, leave: async () => { closed = true; clearTimeout(timer); await queue; } };
}
