// Keep the original origin (including WebSocket upgrades) and use the existing room namespace.
export default {
  fetch(request, env) { return env.GAMES.fetch(request); },
} satisfies ExportedHandler<{ GAMES: Fetcher }>;
