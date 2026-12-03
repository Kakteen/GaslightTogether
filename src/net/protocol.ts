export type ClientMessage =
  | { type: 'hello'; version: string; name: string; color: string }
  | { type: 'ready'; ready: boolean }
  | { type: 'input'; x: number; y: number; seq: number }
  | { type: 'chat'; text: string }
  | { type: 'action'; action: 'start' | 'kick'; target?: string };

export type ServerMessage =
  | { type: 'welcome'; id: string; hostId: string; code: string }
  | { type: 'error'; reason: 'version' | 'full' | 'started' | 'invalid'; detail: string }
  | { type: 'lobby'; players: LobbyPlayer[]; hostId: string; code: string }
  | { type: 'chat'; id: string; name: string; text: string; at: number };

export interface LobbyPlayer {
  id: string;
  name: string;
  color: string;
  ready: boolean;
  host: boolean;
}

export function isClientMessage(value: unknown): value is ClientMessage {
  if (!value || typeof value !== 'object' || !('type' in value)) return false;
  const m = value as Record<string, unknown>;
  if (m.type === 'hello') return typeof m.version === 'string' && typeof m.name === 'string' && typeof m.color === 'string';
  if (m.type === 'ready') return typeof m.ready === 'boolean';
  if (m.type === 'input') return Number.isFinite(m.x) && Number.isFinite(m.y) && Number.isInteger(m.seq);
  if (m.type === 'chat') return typeof m.text === 'string' && m.text.length <= 240;
  if (m.type === 'action') return m.action === 'start' || m.action === 'kick';
  return false;
}

export function isServerMessage(value: unknown): value is ServerMessage {
  if (!value || typeof value !== 'object' || !('type' in value)) return false;
  const m = value as Record<string, unknown>;
  return ['welcome', 'error', 'lobby', 'chat'].includes(String(m.type));
}
