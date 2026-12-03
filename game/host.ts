type Seat = { id: string; online: boolean; out: boolean; bot?: unknown };

export function electHost(room: { host: string; players: Seat[] }) {
  const eligible = room.players.filter((p) => !p.bot && !p.out);
  const current = eligible.find((p) => p.id === room.host);
  room.host = (current?.online ? current : eligible.find((p) => p.online) ?? current ?? eligible[0])?.id ?? "";
}
