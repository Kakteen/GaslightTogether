import type { LobbyPlayer } from './protocol';

export function pickRandomNextHost(
  players: LobbyPlayer[],
  departingHostId: string,
  connectedPeerIds?: ReadonlySet<string>,
  random = Math.random,
): LobbyPlayer | null {
  const others = players.filter((player) => player.id !== departingHostId);
  if (others.length === 0) return null;
  const connected = connectedPeerIds
    ? others.filter((player) => connectedPeerIds.has(player.id))
    : others;
  const pool = connected.length > 0 ? connected : others;
  return pool[Math.floor(random() * pool.length)] ?? null;
}

export function electFallbackHost(
  players: LobbyPlayer[],
  departingHostId: string,
  roomCode: string,
): LobbyPlayer | null {
  const remaining = players
    .filter((player) => player.id !== departingHostId)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (remaining.length === 0) return null;
  const seed = `${roomCode.toUpperCase()}:${departingHostId}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return remaining[(hash >>> 0) % remaining.length] ?? null;
}

export function applyHostPromotion(
  players: LobbyPlayer[],
  departingHostId: string,
  newHostId: string,
): LobbyPlayer[] {
  return players
    .filter((player) => player.id !== departingHostId)
    .map((player) => ({
      ...player,
      host: player.id === newHostId,
      ready: player.id === newHostId ? true : player.ready,
    }));
}
