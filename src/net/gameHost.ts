import { DEFAULT_SETTINGS } from '../game/defaults';
import { lineVisible, roomAt, STATION_MAP } from '../game/map';
import {
  allAliveVoted,
  attemptKill,
  castVote,
  checkWinner,
  completeTask,
  createGameState,
  enterVent,
  exitVent,
  expireVents,
  movePlayer,
  nearPowerSwitch,
  resolveMeetingVotes,
  resumeFromMeeting,
  startMeeting,
  travelVent,
  visiblePlayerIds,
} from '../game/rules';
import type { ChatChannel, GameSettings, GameState } from '../game/types';
import type { LobbyPlayer, ServerMessage, ClientMessage, VisiblePlayer } from './protocol';
import { isClientMessage } from './protocol';

const TICK_MS = 66;
const VISION_SABOTAGE_SCALE = 0.38;
const SABOTAGE_COOLDOWN_MS = 25_000;

export class GameHost {
  private state: GameState | null = null;
  private readonly inputs = new Map<string, { dx: number; dy: number; seq: number }>();
  private readonly lastMessages = new Map<string, number>();
  private readonly chatTimes = new Map<string, number>();
  private timer: ReturnType<typeof globalThis.setInterval> | undefined;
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
    player.ventId = null;
    player.ventExpiresAt = 0;
    this.inputs.delete(id);
    if (this.state!.phase !== 'ended') {
      this.state!.message = `${player.name} lost connection and was removed.`;
      if (this.state!.phase === 'meeting' && this.state!.meeting?.phase === 'voting') {
        if (allAliveVoted(this.state!)) {
          this.state!.meeting.endsAt = Math.min(this.state!.meeting.endsAt, Date.now() + 900);
        }
      }
      checkWinner(this.state!);
    }
    this.publish(Date.now());
  }

  resumeFromState(
    restoredState: GameState,
    departingHostId: string,
    newHostName: string,
    now = Date.now(),
  ): void {
    this.stop();
    this.inputs.clear();
    this.lastMessages.clear();
    this.chatTimes.clear();

    const cloned = structuredClone(restoredState);
    cloned.hostId = this.hostId;
    this.state = cloned;
    this.lastTick = now;

    const departing = this.state.players[departingHostId];
    if (departing) {
      departing.alive = false;
      departing.ventId = null;
      departing.ventExpiresAt = 0;
      if (this.state.phase !== 'ended') {
        this.state.message = `${departing.name} left — ${newHostName} is now host.`;
        if (this.state.phase === 'meeting' && this.state.meeting?.phase === 'voting') {
          if (allAliveVoted(this.state)) {
            this.state.meeting.endsAt = Math.min(this.state.meeting.endsAt, now + 900);
          }
        }
        checkWinner(this.state);
      }
    }

    this.publish(now);
    if (this.state.phase !== 'ended') {
      this.timer = globalThis.setInterval(() => this.tick(Date.now()), TICK_MS);
    }
  }

  start(now = Date.now(), forcedRoles?: Record<string, import('../game/types').Role>): boolean {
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
      Math.random,
      forcedRoles,
    );
    const initialDelay = Math.max(0, (settings.killCooldown - 10) * 1000);
    for (const player of Object.values(this.state.players)) {
      if (player.role === 'impostor') {
        player.lastActionAt = now - initialDelay;
      }
      const allies =
        player.role === 'impostor'
          ? Object.values(this.state.players)
              .filter((other) => other.role === 'impostor' && other.id !== player.id)
              .map((other) => other.id)
          : [];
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
    this.timer = globalThis.setInterval(() => this.tick(Date.now()), TICK_MS);
    return true;
  }

  stop(): void {
    if (this.timer !== undefined) globalThis.clearInterval(this.timer);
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
    const isStopInput = message.type === 'input' && message.dx === 0 && message.dy === 0;
    const last = this.lastMessages.get(peerId) ?? 0;
    if (!isStopInput && message.type !== 'chat' && message.type !== 'color' && now - last < 16) return;
    this.lastMessages.set(peerId, now);
    if (message.type === 'input') {
      const previous = this.inputs.get(peerId);
      if (previous && message.seq <= previous.seq) return;
      this.inputs.set(peerId, { dx: message.dx, dy: message.dy, seq: message.seq });
      return;
    }
    if (message.type === 'chat') {
      const previousChat = this.chatTimes.get(peerId) ?? 0;
      if (now - previousChat < 450) return;
      this.chatTimes.set(peerId, now);
      const text = message.text.trim().slice(0, 240);
      if (!text) return;

      if (!this.state) {
        const lobbyPlayer = this.players().find((entry) => entry.id === peerId);
        if (lobbyPlayer) {
          this.sendToRecipients(
            {
              type: 'chat',
              id: peerId,
              name: lobbyPlayer.name,
              color: lobbyPlayer.color,
              text,
              at: now,
              channel: 'crew',
            },
            this.players().map((player) => player.id),
          );
        }
        return;
      }

      const gamePlayer = this.state.players[peerId];
      if (!gamePlayer) return;
      if (!gamePlayer.alive) {
        const ghostIds = Object.values(this.state.players)
          .filter((player) => !player.alive)
          .map((player) => player.id);
        this.sendToRecipients(
          {
            type: 'chat',
            id: peerId,
            name: gamePlayer.name,
            color: gamePlayer.color,
            text,
            at: now,
            channel: 'ghost',
          },
          ghostIds,
        );
        return;
      }

      if (this.state.phase === 'meeting' || this.state.phase === 'ended') {
        const channel: ChatChannel = 'crew';
        this.sendToRecipients(
          {
            type: 'chat',
            id: peerId,
            name: gamePlayer.name,
            color: gamePlayer.color,
            text,
            at: now,
            channel,
          },
          Object.keys(this.state.players),
        );
      }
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
        state.version += 1;
      } else if (meeting.phase === 'voting') {
        resolveMeetingVotes(state, now);
      } else {
        resumeFromMeeting(state, now);
        this.lastTick = now;
        this.inputs.clear();
      }
      this.publish(now);
      if (state.winner) this.stop();
      return;
    }
    if (state.phase !== 'playing') return;
    expireVents(state, now);
    const elapsed = Math.min(now - this.lastTick, 150);
    this.lastTick = now;
    for (const [id, input] of this.inputs) {
      const player = state.players[id];
      if (!player || (player.alive && player.ventId !== null)) continue;
      const length = Math.hypot(input.dx, input.dy);
      if (length === 0) continue;
      const stepX = (input.dx / length) * state.settings.speed * (elapsed / 1000);
      const stepY = (input.dy / length) * state.settings.speed * (elapsed / 1000);
      if (player.alive) {
        const movedFull = movePlayer(
          state,
          id,
          { x: player.position.x + stepX, y: player.position.y + stepY },
          elapsed,
          now,
        );
        if (!movedFull) {
          const movedX =
            Math.abs(stepX) > 0.05 &&
            movePlayer(
              state,
              id,
              { x: player.position.x + stepX, y: player.position.y },
              elapsed,
              now,
            );
          if (!movedX && Math.abs(stepY) > 0.05) {
            movePlayer(
              state,
              id,
              { x: player.position.x, y: player.position.y + stepY },
              elapsed,
              now,
            );
          }
        }
      } else {
        if (stepX < -0.2) player.facing = -1;
        else if (stepX > 0.2) player.facing = 1;
        player.position = {
          x: Math.max(0, Math.min(STATION_MAP.width * STATION_MAP.tileSize, player.position.x + stepX)),
          y: Math.max(0, Math.min(STATION_MAP.height * STATION_MAP.tileSize, player.position.y + stepY)),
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
    if (message.action === 'report' && message.target) {
      if (startMeeting(state, id, 'body', now, message.target)) {
        this.inputs.clear();
      }
    }
    if (message.action === 'emergency') {
      if (startMeeting(state, id, 'emergency', now)) {
        this.inputs.clear();
      }
    }
    if (message.action === 'task' && message.taskId) completeTask(state, id, message.taskId);
    if (message.action === 'enter-vent') {
      if (enterVent(state, id, now)) this.inputs.delete(id);
    }
    if (message.action === 'vent' && message.target) travelVent(state, id, message.target, now);
    if (message.action === 'exit-vent') exitVent(state, id, now);
    if (message.action === 'sabotage') {
      const player = state.players[id];
      if (
        state.phase === 'playing' &&
        player?.alive &&
        player.role === 'impostor' &&
        state.settings.visionSabotage &&
        !state.sabotageActive &&
        now >= state.sabotageCooldownEndsAt
      ) {
        state.sabotageActive = true;
        state.message = 'LIGHTS SABOTAGED · Restore power in Electrical';
      }
    }
    if (message.action === 'restore') {
      const player = state.players[id];
      if (
        state.phase === 'playing' &&
        player?.alive &&
        player.role === 'crew' &&
        state.sabotageActive &&
        nearPowerSwitch(player.position)
      ) {
        state.sabotageActive = false;
        state.sabotageCooldownEndsAt = now + SABOTAGE_COOLDOWN_MS;
        state.message = 'Power restored. Return to your duties.';
      }
    }
    if (message.action === 'vote') {
      if (castVote(state, id, message.vote ?? null) && allAliveVoted(state) && state.meeting) {
        state.meeting.endsAt = Math.min(state.meeting.endsAt, now + 900);
      }
    }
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
          : visiblePlayerIds(state, id, state.sabotageActive ? VISION_SABOTAGE_SCALE : 1),
      );
      const me = state.players[id]!;
      const visible: VisiblePlayer[] = Object.values(state.players)
        .filter((player) => visibleIds.has(player.id))
        .map((player) => ({
          id: player.id,
          name: player.name,
          color: player.color,
          alive: player.alive,
          facing: player.facing,
          ...player.position,
        }));
      const bodies = state.bodies
        .filter((body) => {
          if (body.reported) return false;
          if (!me.alive) return true;
          const distance = Math.hypot(
            body.position.x - me.position.x,
            body.position.y - me.position.y,
          );
          const effectiveVision = state.sabotageActive
            ? state.settings.vision * VISION_SABOTAGE_SCALE
            : state.settings.vision;
          return (
            distance <= effectiveVision &&
            lineVisible(STATION_MAP, me.position, body.position)
          );
        })
        .map((body) => ({ id: body.id, color: body.color, ...body.position }));
      const killCooldownMs =
        me.role === 'impostor'
          ? Math.max(0, state.settings.killCooldown * 1000 - (now - me.lastActionAt))
          : 0;
      const sabotageCooldownMs =
        me.role === 'impostor' ? Math.max(0, state.sabotageCooldownEndsAt - now) : 0;
      const currentRoom = roomAt(STATION_MAP, me.position)?.name ?? 'Corridor';
      const reporterName = state.meeting
        ? (state.players[state.meeting.reporter]?.name ?? 'Crewmate')
        : '';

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
        visionScale: state.sabotageActive && me.role === 'crew' && me.alive ? VISION_SABOTAGE_SCALE : 1,
        speed: state.settings.speed,
        input: { x: this.inputs.get(id)?.dx ?? 0, y: this.inputs.get(id)?.dy ?? 0 },
        roomName: currentRoom,
        tasksDone: state.completedTasks.length,
        tasksTotal: state.tasksTotal,
        ownCompletedTasks: me.completedTasks,
        emergencyUsesLeft: me.emergencyUses,
        killCooldownMs,
        sabotageCooldownMs,
        sabotageActive: state.sabotageActive,
        ventId: me.ventId,
        ventTimeLeftMs: me.ventId ? Math.max(0, me.ventExpiresAt - now) : 0,
        meeting: state.meeting
          ? {
              kind: state.meeting.kind,
              reporterName,
              phase: state.meeting.phase,
              endsAt: state.meeting.endsAt,
              votedIds: Object.keys(state.meeting.votes),
              votes: state.meeting.phase === 'reveal' ? state.meeting.votes : null,
              ejectedId: state.meeting.ejectedId,
              ejectedRole: state.meeting.ejectedRole,
              outcome: state.meeting.outcome,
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
  }

  private sendToRecipients(message: ServerMessage, recipientIds: string[]): void {
    for (const id of recipientIds) {
      if (id === this.hostId) this.snapshotHandler?.(message);
      else this.send(message, id);
    }
  }
}
