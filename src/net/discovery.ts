import { joinRoom } from 'trystero';
import { CLIENT_VERSION, getEffectiveTrysteroConfig } from './config';

const DISCOVERY_ROOM = 'gaslighttogether-public-lobbies-v1';
const ENTRY_TTL_MS = 35_000;

export interface PublicListing {
  code: string;
  name: string;
  players: number;
  maxPlayers: number;
  inGame: boolean;
  version: string;
  seenAt: number;
}

export interface Announcement {
  code: string;
  name: string;
  players: number;
  maxPlayers: number;
  inGame: boolean;
}

export function attachDiscovery(onUpdate: (entries: PublicListing[]) => void) {
  const room = joinRoom(getEffectiveTrysteroConfig(), DISCOVERY_ROOM);
  const action = room.makeAction<Record<string, string | number | boolean>>('lobby-directory');
  const entries = new Map<string, PublicListing>();
  let announcement: Announcement | null = null;
  const emit = () => onUpdate([...entries.values()].sort((a, b) => b.seenAt - a.seenAt));
  action.onMessage((data) => {
    if (
      data.kind !== 'announce' ||
      typeof data.code !== 'string' ||
      !/^[A-Z0-9]{5}$/.test(data.code)
    )
      return;
    if (
      typeof data.version !== 'string' ||
      typeof data.players !== 'number' ||
      typeof data.maxPlayers !== 'number' ||
      typeof data.name !== 'string' ||
      typeof data.inGame !== 'boolean'
    )
      return;
    entries.set(data.code, {
      code: data.code,
      name: data.name.slice(0, 30),
      players: data.players,
      maxPlayers: data.maxPlayers,
      inGame: data.inGame,
      version: data.version,
      seenAt: Date.now(),
    });
    emit();
  });
  const send = () => {
    if (announcement)
      void action.send({ kind: 'announce', ...announcement, version: CLIENT_VERSION });
    const now = Date.now();
    for (const [code, entry] of entries)
      if (now - entry.seenAt > ENTRY_TTL_MS) entries.delete(code);
    emit();
  };
  const timer = window.setInterval(send, 10_000);
  send();
  return {
    announce: (next: Announcement | null) => {
      announcement = next;
      send();
    },
    close: async () => {
      window.clearInterval(timer);
      await room.leave();
      entries.clear();
    },
  };
}
