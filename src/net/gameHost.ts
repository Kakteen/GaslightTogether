import { DEFAULT_SETTINGS } from '../game/defaults';
import { lineVisible, STATION_MAP } from '../game/map';
import {
  attemptKill,
  castVote,
  castVotes,
  checkWinner,
  completeTask,
  createGameState,
  ejectPlayer,
  movePlayer,
  startMeeting,
  travelVent,
  visiblePlayerIds,
} from '../game/rules';
import type { GameSettings, GameState } from '../game/types';
import type { LobbyPlayer, ServerMessage, ClientMessage, VisiblePlayer } from './protocol';
import { isClientMessage } from './protocol';

const TICK_MS = 66;
const VISION_SABOTAGE_SCALE = 0.4;

export class GameHost {
  private state: GameState | null = null;
  private readonly inputs = new Map<string, { dx: number; dy: number; seq: number }>();
  private readonly lastMessages = new Map<string, number>();
  private readonly chatTimes = new Map<string, number>();
  private timer: number | undefined;
  private lastTick = 0;
  private snapshotHandler: ((message: ServerMessage) => void) | undefined;
  private roleHandler: ((role: ServerMessage & { type: 'role' }) => void) | undefined;

  constructor(
    private readonly hostId: string,
    private readonly players: () => LobbyPlayer[],
    private readonly send: (message: ServerMessage, target?: string) => void,
    private readonly settings: () => GameSettings = () => DEFAULT_SETTINGS,
  ) {}

  onSnapshot(handler: (message: ServerMessage) => void): void {
    this.snapshotHandler = handler;
  }
  onRole(handler: (message: ServerMessage & { type: 'role' }) => void): void {
    this.roleHandler = handler;
  }
  getState(): GameState | null {
    return this.state;
  }

  removePlayer(id: string): void {
    const player = this.state?.players[id];
    if (!player) return;
    player.alive = false;
    this.inputs.delete(id);
    this.state!.message = `${player.name} lost connection and was removed.`;
    checkWinner(this.state!);
    this.publish(Date.now());
  }

  start(now = Date.now()): boolean {
    const roster = this.players();
    if (
      this.state ||
      roster.length < 4 ||
      roster.length > this.settings().maxPlayers ||
      roster.length > 10
    )
      return false;
    const settings = { ...DEFAULT_SETTINGS, ...this.settings() };
    if (settings.impostors >= roster.length || settings.impostors < 1) return false;
    this.state = createGameState(
      this.hostId,
      roster.map(({ id, name, color }) => ({ id, name, color })),
      settings,
    );
    for (const player of Object.values(this.state.players)) {
      const allies = Object.values(this.state.players)
        .filter((other) => other.role === 'impostor' && other.id !== player.id)
        .map((other) => other.id);
      const roleMessage = {
        type: 'role' as const,
        role: player.role,
        allies,
        tasks: player.assignedTasks,
      };
      if (player.id === this.hostId) this.roleHandler?.(roleMessage);
      else this.send(roleMessage, player.id);
    }
    this.lastTick = now;
    this.publish(now);
    this.timer = window.setInterval(() => this.tick(Date.now()), TICK_MS);
    return true;
  }

  stop(): void {
    if (this.timer !== undefined) window.clearInterval(this.timer);
    this.timer = undefined;
  }

  reset(): void {
    this.stop();
    this.state = null;
    this.inputs.clear();
    this.lastMessages.clear();
    this.chatTimes.clear();
  }

  receive(peerId: string, value: unknown, now = Date.now()): void {
    if (!isClientMessage(value)) return;
    const message = value as ClientMessage;
    if (message.type === 'ping') {
      this.send({ type: 'pong', sentAt: now }, peerId);
      return;
    }
    if (message.type === 'hello') return;
    const last = this.lastMessages.get(peerId) ?? 0;
    if (message.type !== 'chat' && now - last < 16) return;
    this.lastMessages.set(peerId, now);
    if (message.type === 'input') {
      const previous = this.inputs.get(peerId);
      if (previous && message.seq <= previous.seq) return;
      this.inputs.set(peerId, { dx: message.dx, dy: message.dy, seq: message.seq });
      return;
    }
    if (message.type === 'chat') {
      const previousChat = this.chatTimes.get(peerId) ?? 0;
      if (now - previousChat < 800) return;
      this.chatTimes.set(peerId, now);
      const player =
        this.state?.players[peerId] ?? this.players().find((entry) => entry.id === peerId);
      const text = message.text.trim().slice(0, 240);
      if (this.state?.phase === 'meeting' && player && !this.state.players[peerId]?.alive) return;
      if (player && text)
        this.sendAll({ type: 'chat', id: peerId, name: player.name, text, at: now });
      return;
    }
    if (message.type === 'ready') {
      const lobbyPlayer = this.players().find((player) => player.id === peerId);
      if (lobbyPlayer && !this.state) lobbyPlayer.ready = message.ready;
      return;
    }
    if (message.type === 'action' && message.action === 'start' && peerId === this.hostId)
      this.start(now);
    if (message.type === 'action' && this.state) this.action(peerId, message, now);
  }

  tick(now = Date.now()): void {
    const state = this.state;
    if (!state) return;
    if (state.phase === 'meeting' && state.meeting && now >= state.meeting.endsAt) {
      const meeting = state.meeting;
      if (meeting.phase === 'discussion') {
        meeting.phase = 'voting';
        meeting.endsAt = now + state.settings.votingSeconds * 1000;
      } else if (meeting.phase === 'voting') {
        meeting.phase = 'reveal';
        const alive = Object.values(state.players)
          .filter((player) => player.alive)
          .map((player) => player.id);
        ejectPlayer(state, castVotes(meeting.votes, alive));
        if (state.winner === null) meeting.endsAt = now + 5_000;
      } else {
        state.meeting = null;
        state.phase = 'playing';
        state.message = 'Meeting adjourned. Return to your duties.';
      }
      state.version += 1;
      this.publish(now);
      if (state.winner) this.stop();
      return;
    }
    if (state.phase !== 'playing') return;
    const elapsed = Math.min(now - this.lastTick, 150);
    this.lastTick = now;
    for (const [id, input] of this.inputs) {
      const player = state.players[id];
      if (!player) continue;
      const length = Math.hypot(input.dx, input.dy) || 1;
      const target = {
        x: player.position.x + (input.dx / length) * state.settings.speed * (elapsed / 1000),
        y: player.position.y + (input.dy / length) * state.settings.speed * (elapsed / 1000),
      };
      if (player.alive) movePlayer(state, id, target, elapsed, now);
      else {
        player.position = {
          x: Math.max(0, Math.min(STATION_MAP.width * STATION_MAP.tileSize, target.x)),
          y: Math.max(0, Math.min(STATION_MAP.height * STATION_MAP.tileSize, target.y)),
        };
      }
    }
    checkWinner(state);
    this.publish(now);
  }

  private action(
    id: string,
    message: Extract<ClientMessage, { type: 'action' }>,
    now: number,
  ): void {
    const state = this.state;
    if (!state) return;
    if (message.action === 'kill' && message.target) attemptKill(state, id, message.target, now);
    if (message.action === 'report' && message.target)
      startMeeting(state, id, 'body', now, message.target);
    if (message.action === 'emergency') startMeeting(state, id, 'emergency', now);
    if (message.action === 'task' && message.taskId) completeTask(state, id, message.taskId);
    if (message.action === 'vent' && message.target) travelVent(state, id, message.target, now);
    if (message.action === 'sabotage') {
      const player = state.players[id];
      if (
        player?.alive &&
        player.role === 'impostor' &&
        state.settings.visionSabotage &&
        state.sabotageEndsAt === null
      ) {
        state.sabotageEndsAt = now + 30_000;
        state.message = 'LIGHTS FAILURE · restore power before the timer expires';
      }
    }
    if (message.action === 'restore') {
      const player = state.players[id];
      const electrical = STATION_MAP.tasks.find((task) => task.room === 'electrical');
      if (
        player?.role === 'crew' &&
        electrical &&
        state.sabotageEndsAt !== null &&
        Math.hypot(
          player.position.x - electrical.x * STATION_MAP.tileSize,
          player.position.y - electrical.y * STATION_MAP.tileSize,
        ) <= 64
      ) {
        state.sabotageEndsAt = null;
        state.message = 'Power restored. Return to your duties.';
      }
    }
    if (message.action === 'vote') castVote(state, id, message.vote ?? null);
    state.version += 1;
    this.publish(now);
  }

  private publish(now: number): void {
    const state = this.state;
    if (!state) return;
    const peers = Object.keys(state.players);
    for (const id of peers) {
      const visibleIds = new Set(
        state.phase === 'meeting' || state.phase === 'ended'
          ? Object.keys(state.players)
          : visiblePlayerIds(state, id, state.sabotageEndsAt ? VISION_SABOTAGE_SCALE : 1),
      );
      const me = state.players[id]!;
      const visible: VisiblePlayer[] = Object.values(state.players)
        .filter((player) => visibleIds.has(player.id))
        .map((player) => ({
          id: player.id,
          name: player.name,
          color: player.color,
          alive: player.alive,
          ...player.position,
        }));
      const bodies = state.bodies
        .filter((body) => {
          if (!me.alive) return true;
          const distance = Math.hypot(
            body.position.x - me.position.x,
            body.position.y - me.position.y,
          );
          return (
            distance <= state.settings.vision &&
            lineVisible(STATION_MAP, me.position, body.position)
          );
        })
        .map((body) => ({ id: body.id, ...body.position }));
      const message: ServerMessage = {
        type: 'snapshot',
        version: state.version,
        phase: state.phase,
        selfId: id,
        players: visible,
        bodies,
        vision: me.alive
          ? state.settings.vision
          : Math.hypot(STATION_MAP.width, STATION_MAP.height) * STATION_MAP.tileSize,
        visionScale: state.sabotageEndsAt && me.role === 'crew' ? VISION_SABOTAGE_SCALE : 1,
        speed: state.settings.speed,
        input: { x: this.inputs.get(id)?.dx ?? 0, y: this.inputs.get(id)?.dy ?? 0 },
        tasksDone: state.completedTasks.length,
        tasksTotal: state.tasksTotal,
        ownCompletedTasks: me.completedTasks,
        meeting: state.meeting
          ? {
              phase: state.meeting.phase,
              endsAt: state.meeting.endsAt,
              votes: state.meeting.votes,
              players: Object.values(state.players).map(({ id: playerId, name, color, alive }) => ({
                id: playerId,
                name,
                color,
                alive,
              })),
            }
          : null,
        winner: state.winner,
        message: state.message,
        sabotageEndsAt: state.sabotageEndsAt,
        ...(state.phase === 'ended'
          ? {
              revealedRoles: Object.values(state.players).map((player) => ({
                id: player.id,
                role: player.role,
              })),
            }
          : {}),
      };
      if (id === this.hostId) this.snapshotHandler?.(message);
      else this.send(message, id);
    }
    if (state.phase === 'ended') this.stop();
    void now;
  }

  private sendAll(message: ServerMessage): void {
    const recipientIds = this.state
      ? Object.keys(this.state.players)
      : this.players().map((player) => player.id);
    for (const id of recipientIds) {
      if (id === this.hostId) this.snapshotHandler?.(message);
      else this.send(message, id);
    }
  }
}
