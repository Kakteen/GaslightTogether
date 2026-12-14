import { isValidCosmeticLoadout } from '../game/cosmetics';
import { isMapId, isSabotageKind } from '../game/map';
import type {
  ChatChannel,
  CosmeticLoadout,
  GameSettings,
  GameState,
  KillEvent,
  MapId,
  MeetingOutcome,
  Role,
  SabotageKind,
  Vec2,
} from '../game/types';

export type ClientMessage =
  | { type: 'hello'; version: string; name: string; color: string; cosmetics?: CosmeticLoadout }
  | { type: 'color'; color: string }
  | { type: 'cosmetic'; cosmetics: CosmeticLoadout }
  | { type: 'leave' }
  | { type: 'ping'; sentAt: number }
  | { type: 'pong'; sentAt: number }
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
        | 'enter-vent'
        | 'vent'
        | 'exit-vent'
        | 'sabotage'
        | 'restore'
        | 'task'
        | 'vote'
        | 'watch-monitor';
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
  | {
      type: 'chat';
      id: string;
      name: string;
      color: string;
      text: string;
      at: number;
      channel: ChatChannel;
    }
  | { type: 'role'; role: Role; allies: string[]; tasks: string[] }
  | {
      type: 'snapshot';
      version: number;
      matchId?: string;
      mapId?: MapId;
      phase: string;
      selfId: string;
      players: VisiblePlayer[];
      bodies: VisibleBody[];
      vision: number;
      visionScale: number;
      speed: number;
      input: Vec2;
      ackSeq?: number;
      roomName: string;
      tasksDone: number;
      tasksTotal: number;
      ownCompletedTasks: string[];
      emergencyUsesLeft: number;
      killCooldownMs: number;
      sabotageCooldownMs: number;
      sabotageActive: boolean;
      sabotageKind?: SabotageKind | null;
      sabotageEndsAt?: number;
      ventId: string | null;
      ventTimeLeftMs: number;
      meeting: MeetingView | null;
      winner: string | null;
      message: string;
      camsActive?: boolean;
      camFeeds?: CamFeedView[];
      adminCounts?: Record<string, number>;
      killEvent?: KillEvent | null;
      revealedRoles?: Array<{ id: string; role: Role }>;
    }
  | {
      type: 'host-transfer';
      oldHostId: string;
      newHostId: string;
      players: LobbyPlayer[];
      settings: GameSettings;
      privateRoom: boolean;
      gameState?: GameState | null;
    }
  | {
      type: 'host-migrated';
      oldHostId: string;
      newHostId: string;
      newHostName: string;
    }
  | { type: 'host-left'; detail: string }
  | { type: 'ping'; sentAt: number }
  | { type: 'pong'; sentAt: number };

export interface VisiblePlayer extends Vec2 {
  id: string;
  name: string;
  color: string;
  cosmetics?: CosmeticLoadout;
  alive: boolean;
  facing: number;
}
export interface VisibleBody extends Vec2 {
  id: string;
  color: string;
  cosmetics?: CosmeticLoadout;
}
export interface CamFeedView {
  id: string;
  label: string;
  x: number;
  y: number;
  players: VisiblePlayer[];
  bodies: VisibleBody[];
}
export interface MeetingView {
  kind: 'body' | 'emergency';
  reporterName: string;
  phase: 'discussion' | 'voting' | 'reveal';
  endsAt: number;
  votedIds: string[];
  votes: Record<string, string | null> | null;
  ejectedId: string | null;
  ejectedRole: Role | null;
  outcome: MeetingOutcome | null;
  players: Array<{
    id: string;
    name: string;
    color: string;
    cosmetics?: CosmeticLoadout;
    alive: boolean;
  }>;
}

export interface LobbyPlayer {
  id: string;
  name: string;
  color: string;
  cosmetics?: CosmeticLoadout;
  ready: boolean;
  host: boolean;
}

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

export function isClientMessage(value: unknown): value is ClientMessage {
  if (!value || typeof value !== 'object' || !('type' in value)) return false;
  const m = value as Record<string, unknown>;
  if (m.type === 'ping' || m.type === 'pong') return Number.isFinite(m.sentAt);
  if (m.type === 'hello')
    return (
      typeof m.version === 'string' &&
      m.version.length <= 24 &&
      typeof m.name === 'string' &&
      m.name.trim().length > 0 &&
      m.name.length <= 18 &&
      typeof m.color === 'string' &&
      HEX_COLOR_RE.test(m.color) &&
      (m.cosmetics === undefined || isValidCosmeticLoadout(m.cosmetics))
    );
  if (m.type === 'color') return typeof m.color === 'string' && HEX_COLOR_RE.test(m.color);
  if (m.type === 'cosmetic') return isValidCosmeticLoadout(m.cosmetics);
  if (m.type === 'leave') return true;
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
        'enter-vent',
        'vent',
        'exit-vent',
        'sabotage',
        'restore',
        'task',
        'vote',
        'watch-monitor',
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
  const optionalCosmetics = (entry: unknown): boolean =>
    entry === undefined || isValidCosmeticLoadout(entry);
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
      typeof entry.host === 'boolean' &&
      optionalCosmetics((entry as Record<string, unknown>).cosmetics),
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
    case 'host-transfer':
      return (
        isString(m.oldHostId) &&
        isString(m.newHostId) &&
        Array.isArray(m.players) &&
        m.players.every(validPlayer) &&
        Boolean(m.settings && typeof m.settings === 'object') &&
        typeof m.privateRoom === 'boolean' &&
        (m.gameState === undefined ||
          m.gameState === null ||
          Boolean(
            typeof m.gameState === 'object' &&
              'phase' in m.gameState &&
              'players' in m.gameState,
          ))
      );
    case 'host-migrated':
      return isString(m.oldHostId) && isString(m.newHostId) && isString(m.newHostName);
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
        isString(m.color) &&
        isString(m.text) &&
        m.text.length <= 240 &&
        isFinite(m.at) &&
        (m.channel === 'crew' || m.channel === 'ghost')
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
            isString((entry as Record<string, unknown>).color) &&
            optionalCosmetics((entry as Record<string, unknown>).cosmetics) &&
            (body ||
              (isString((entry as Record<string, unknown>).name) &&
                typeof (entry as Record<string, unknown>).alive === 'boolean' &&
                isFinite((entry as Record<string, unknown>).facing))),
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
          isStringArray((m.meeting as Record<string, unknown>).votedIds) &&
          Array.isArray((m.meeting as Record<string, unknown>).players),
        );
      const input = m.input;
      const validInput = Boolean(
        input &&
        typeof input === 'object' &&
        isFinite((input as Record<string, unknown>).x) &&
        isFinite((input as Record<string, unknown>).y),
      );
      const validKillEvent =
        m.killEvent === undefined ||
        m.killEvent === null ||
        Boolean(
          m.killEvent &&
          typeof m.killEvent === 'object' &&
          isString((m.killEvent as Record<string, unknown>).id) &&
          isString((m.killEvent as Record<string, unknown>).killerId) &&
          isString((m.killEvent as Record<string, unknown>).killerName) &&
          isString((m.killEvent as Record<string, unknown>).killerColor) &&
          isString((m.killEvent as Record<string, unknown>).victimId) &&
          isString((m.killEvent as Record<string, unknown>).victimName) &&
          isString((m.killEvent as Record<string, unknown>).victimColor) &&
          isFinite((m.killEvent as Record<string, unknown>).at),
        );
      return (
        isFinite(m.version) &&
        (m.matchId === undefined || isString(m.matchId)) &&
        (m.mapId === undefined || isMapId(m.mapId)) &&
        isString(m.phase) &&
        isString(m.selfId) &&
        validEntities(m.players) &&
        validEntities(m.bodies, true) &&
        isFinite(m.vision) &&
        isFinite(m.visionScale) &&
        isFinite(m.speed) &&
        validInput &&
        isString(m.roomName) &&
        isFinite(m.tasksDone) &&
        isFinite(m.tasksTotal) &&
        isStringArray(m.ownCompletedTasks) &&
        isFinite(m.emergencyUsesLeft) &&
        isFinite(m.killCooldownMs) &&
        isFinite(m.sabotageCooldownMs) &&
        typeof m.sabotageActive === 'boolean' &&
        (m.sabotageKind === undefined || m.sabotageKind === null || isSabotageKind(m.sabotageKind)) &&
        (m.sabotageEndsAt === undefined || isFinite(m.sabotageEndsAt)) &&
        (m.ventId === null || isString(m.ventId)) &&
        isFinite(m.ventTimeLeftMs) &&
        validMeeting &&
        validKillEvent &&
        (m.winner === null || isString(m.winner)) &&
        isString(m.message)
      );
    }
    default:
      return false;
  }
}
