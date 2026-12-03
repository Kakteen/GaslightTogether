import type { GameSettings, Role, Vec2 } from '../game/types';

export type ClientMessage =
  | { type: 'hello'; version: string; name: string; color: string }
  | { type: 'ping'; sentAt: number }
  | { type: 'ready'; ready: boolean }
  | { type: 'input'; dx: number; dy: number; seq: number }
  | { type: 'chat'; text: string; name?: string }
  | {
      type: 'action';
      action:
        | 'start'
        | 'kick'
        | 'report'
        | 'emergency'
        | 'kill'
        | 'vent'
        | 'sabotage'
        | 'restore'
        | 'task'
        | 'vote';
      target?: string;
      taskId?: string;
      vote?: string | null;
    };

export type ServerMessage =
  | { type: 'welcome'; id: string; hostId: string; code: string }
  | {
      type: 'error';
      reason: 'version' | 'full' | 'started' | 'invalid' | 'relay' | 'host-left' | 'kicked';
      detail: string;
    }
  | { type: 'lobby'; players: LobbyPlayer[]; hostId: string; code: string; settings?: GameSettings }
  | { type: 'chat'; id: string; name: string; text: string; at: number }
  | { type: 'role'; role: Role; allies: string[]; tasks: string[] }
  | {
      type: 'snapshot';
      version: number;
      phase: string;
      selfId: string;
      players: VisiblePlayer[];
      bodies: VisibleBody[];
      vision: number;
      visionScale: number;
      speed: number;
      input: Vec2;
      tasksDone: number;
      tasksTotal: number;
      ownCompletedTasks: string[];
      meeting: MeetingView | null;
      winner: string | null;
      message: string;
      sabotageEndsAt: number | null;
      revealedRoles?: Array<{ id: string; role: Role }>;
    }
  | { type: 'host-left'; detail: string }
  | { type: 'ping'; sentAt: number }
  | { type: 'pong'; sentAt: number };

export interface VisiblePlayer extends Vec2 {
  id: string;
  name: string;
  color: string;
  alive: boolean;
}
export interface VisibleBody extends Vec2 {
  id: string;
}
export interface MeetingView {
  phase: 'discussion' | 'voting' | 'reveal';
  endsAt: number;
  votes: Record<string, string | null>;
  players: Array<{ id: string; name: string; color: string; alive: boolean }>;
}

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
  if (m.type === 'ping') return Number.isFinite(m.sentAt);
  if (m.type === 'hello')
    return (
      typeof m.version === 'string' &&
      m.version.length <= 24 &&
      typeof m.name === 'string' &&
      m.name.trim().length > 0 &&
      m.name.length <= 18 &&
      typeof m.color === 'string' &&
      /^#[0-9a-f]{6}$/i.test(m.color)
    );
  if (m.type === 'ready') return typeof m.ready === 'boolean';
  if (m.type === 'input')
    return (
      Number.isFinite(m.dx) &&
      Number.isFinite(m.dy) &&
      Math.abs(Number(m.dx)) <= 1 &&
      Math.abs(Number(m.dy)) <= 1 &&
      Number.isInteger(m.seq)
    );
  if (m.type === 'chat')
    return (
      typeof m.text === 'string' &&
      m.text.trim().length > 0 &&
      m.text.length <= 240 &&
      (m.name === undefined || (typeof m.name === 'string' && m.name.length <= 18))
    );
  if (m.type === 'action')
    return (
      [
        'start',
        'kick',
        'report',
        'emergency',
        'kill',
        'vent',
        'sabotage',
        'restore',
        'task',
        'vote',
      ].includes(String(m.action)) &&
      (m.target === undefined || typeof m.target === 'string') &&
      (m.taskId === undefined || typeof m.taskId === 'string') &&
      (m.vote === undefined || m.vote === null || typeof m.vote === 'string')
    );
  return false;
}

export function isServerMessage(value: unknown): value is ServerMessage {
  if (!value || typeof value !== 'object' || !('type' in value)) return false;
  const m = value as Record<string, unknown>;
  const isString = (entry: unknown): entry is string => typeof entry === 'string';
  const isFinite = (entry: unknown): entry is number =>
    typeof entry === 'number' && Number.isFinite(entry);
  const isStringArray = (entry: unknown): entry is string[] =>
    Array.isArray(entry) && entry.every(isString);
  const validPlayer = (entry: unknown): entry is LobbyPlayer =>
    Boolean(
      entry &&
      typeof entry === 'object' &&
      'id' in entry &&
      'name' in entry &&
      'color' in entry &&
      'ready' in entry &&
      'host' in entry &&
      isString(entry.id) &&
      isString(entry.name) &&
      isString(entry.color) &&
      typeof entry.ready === 'boolean' &&
      typeof entry.host === 'boolean',
    );
  switch (m.type) {
    case 'welcome':
      return isString(m.id) && isString(m.hostId) && isString(m.code);
    case 'error':
      return (
        ['version', 'full', 'started', 'invalid', 'relay', 'host-left', 'kicked'].includes(
          String(m.reason),
        ) && isString(m.detail)
      );
    case 'host-left':
      return isString(m.detail);
    case 'ping':
      return isFinite(m.sentAt);
    case 'pong':
      return isFinite(m.sentAt);
    case 'chat':
      return (
        isString(m.id) &&
        isString(m.name) &&
        isString(m.text) &&
        m.text.length <= 240 &&
        isFinite(m.at)
      );
    case 'lobby':
      return (
        Array.isArray(m.players) &&
        m.players.every(validPlayer) &&
        isString(m.hostId) &&
        isString(m.code)
      );
    case 'role':
      return (
        (m.role === 'crew' || m.role === 'impostor') &&
        isStringArray(m.allies) &&
        isStringArray(m.tasks)
      );
    case 'snapshot': {
      const validEntities = (items: unknown, body = false) =>
        Array.isArray(items) &&
        items.every((entry) =>
          Boolean(
            entry &&
            typeof entry === 'object' &&
            'id' in entry &&
            isString(entry.id) &&
            isFinite((entry as Record<string, unknown>).x) &&
            isFinite((entry as Record<string, unknown>).y) &&
            (body ||
              (isString((entry as Record<string, unknown>).name) &&
                isString((entry as Record<string, unknown>).color) &&
                typeof (entry as Record<string, unknown>).alive === 'boolean')),
          ),
        );
      const validMeeting =
        m.meeting === null ||
        Boolean(
          m.meeting &&
          typeof m.meeting === 'object' &&
          ['discussion', 'voting', 'reveal'].includes(
            String((m.meeting as Record<string, unknown>).phase),
          ) &&
          isFinite((m.meeting as Record<string, unknown>).endsAt) &&
          Array.isArray((m.meeting as Record<string, unknown>).players),
        );
      const input = m.input;
      const validInput = Boolean(
        input &&
        typeof input === 'object' &&
        isFinite((input as Record<string, unknown>).x) &&
        isFinite((input as Record<string, unknown>).y),
      );
      return (
        isFinite(m.version) &&
        isString(m.phase) &&
        isString(m.selfId) &&
        validEntities(m.players) &&
        validEntities(m.bodies, true) &&
        isFinite(m.vision) &&
        isFinite(m.visionScale) &&
        isFinite(m.speed) &&
        validInput &&
        isFinite(m.tasksDone) &&
        isFinite(m.tasksTotal) &&
        isStringArray(m.ownCompletedTasks) &&
        validMeeting &&
        (m.winner === null || isString(m.winner)) &&
        isString(m.message) &&
        (m.sabotageEndsAt === null || isFinite(m.sabotageEndsAt))
      );
    }
    default:
      return false;
  }
}
