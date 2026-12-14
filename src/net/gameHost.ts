import { normalizeCosmeticLoadout } from '../game/cosmetics';
import { DEFAULT_SETTINGS } from '../game/defaults';
import { DROPSHIP_MAP, getMapById, lineVisible, roomAt } from '../game/map';
import {
  allAliveVoted,
  attemptKill,
  castVote,
  checkWinner,
  completeTask,
  computeAdminRoomCounts,
  computeCameraFeeds,
  createGameState,
  createLobbyGameState,
  enterVent,
  exitVent,
  expireVents,
  moveLobbyPlayer,
  movePlayer,
  nearAdminTable,
  nearPowerSwitch,
  nearSecurityTerminal,
  resolveMeetingVotes,
  resumeFromMeeting,
  startMeeting,
  travelVent,
  visiblePlayerIds,
} from '../game/rules';
import type { ChatChannel, GameSettings, GameState, Role } from '../game/types';
import type { ClientMessage, LobbyPlayer, ServerMessage, VisiblePlayer } from './protocol';
import { isClientMessage } from './protocol';

const TICK_MS = 33;
const VISION_SABOTAGE_SCALE = 0.38;
const SABOTAGE_COOLDOWN_MS = 25_000;

export class GameHost {
  private state: GameState | null = null;
  private readonly inputs = new Map<string, { dx: number; dy: number; seq: number }>();
  private readonly lastMessages = new Map<string, number>();
  private readonly chatTimes = new Map<string, number>();
  private readonly activeMonitors = new Map<string, 'cams' | 'admin'>();
  private timer: ReturnType<typeof globalThis.setInterval> | undefined;
  private lastTick = 0;
  private lastPublishAt = 0;
  private dirty = false;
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

  enterLobby(now = Date.now()): void {
    this.stop();
    this.inputs.clear();
    this.activeMonitors.clear();
    const settings = { ...DEFAULT_SETTINGS, ...this.settings() };
    const roster = this.players().map(({ id, name, color, cosmetics }) => ({
      id,
      name,
      color,
      ...(cosmetics ? { cosmetics: normalizeCosmeticLoadout(cosmetics) } : {}),
    }));
    this.state = createLobbyGameState(this.hostId, roster, settings);
    this.lastTick = now;
    this.publish(now);
    this.timer = globalThis.setInterval(() => this.tick(Date.now()), TICK_MS);
  }

  syncLobbyRoster(roster: LobbyPlayer[], now = Date.now()): void {
    const settings = { ...DEFAULT_SETTINGS, ...this.settings() };
    if (!this.state || this.state.phase !== 'lobby') {
      return;
    }
    this.state.settings = settings;
    this.state.mapId = settings.mapId ?? 'skeld';
    const nextIds = new Set(roster.map((player) => player.id));
    for (const existingId of Object.keys(this.state.players)) {
      if (!nextIds.has(existingId)) {
        delete this.state.players[existingId];
        this.inputs.delete(existingId);
      }
    }
    const spawns = DROPSHIP_MAP.cafeteriaSpawns;
    roster.forEach((member, index) => {
      const normalizedCosmetics = member.cosmetics
        ? normalizeCosmeticLoadout(member.cosmetics)
        : undefined;
      const existing = this.state!.players[member.id];
      if (existing) {
        existing.name = member.name;
        existing.color = member.color;
        existing.ready = member.ready;
        if (normalizedCosmetics) existing.cosmetics = normalizedCosmetics;
      } else {
        const spawn = spawns[index % spawns.length]!;
        this.state!.players[member.id] = {
          id: member.id,
          name: member.name,
          color: member.color,
          ...(normalizedCosmetics ? { cosmetics: normalizedCosmetics } : {}),
          role: 'crew',
          position: {
            x: spawn.x * DROPSHIP_MAP.tileSize,
            y: spawn.y * DROPSHIP_MAP.tileSize,
          },
          facing: spawn.x >= DROPSHIP_MAP.emergencyButton.x ? -1 : 1,
          alive: true,
          ready: member.ready,
          completedTasks: [],
          assignedTasks: [],
          emergencyUses: 0,
          lastActionAt: 0,
          lastVentAt: 0,
          ventId: null,
          ventExpiresAt: 0,
          lastSeenAt: now,
        };
      }
    });
    this.state.version += 1;
    this.dirty = true;
    this.publish(now);
  }

  removePlayer(id: string): void {
    if (!this.state) return;
    if (this.state.phase === 'lobby') {
      delete this.state.players[id];
      this.inputs.delete(id);
      this.dirty = true;
      this.publish(Date.now());
      return;
    }
    const player = this.state.players[id];
    if (!player) return;
    player.alive = false;
    player.ventId = null;
    player.ventExpiresAt = 0;
    this.inputs.delete(id);
    this.activeMonitors.delete(id);
    if (this.state.phase !== 'ended') {
      this.state.message = `${player.name} lost connection and was removed.`;
      if (this.state.phase === 'meeting' && this.state.meeting?.phase === 'voting') {
        if (allAliveVoted(this.state)) {
          this.state.meeting.endsAt = Math.min(this.state.meeting.endsAt, Date.now() + 900);
        }
      }
      checkWinner(this.state);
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
    this.activeMonitors.clear();

    const cloned = structuredClone(restoredState);
    cloned.hostId = this.hostId;
    this.state = cloned;
    this.lastTick = now;

    if (this.state.phase === 'lobby') {
      delete this.state.players[departingHostId];
      this.state.message = `${newHostName} is now host.`;
      this.publish(now);
      this.timer = globalThis.setInterval(() => this.tick(Date.now()), TICK_MS);
      return;
    }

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

  start(now = Date.now(), forcedRoles?: Record<string, Role>): boolean {
    const roster = this.players();
    if (
      (this.state && this.state.phase !== 'lobby') ||
      roster.length < 4 ||
      roster.length > this.settings().maxPlayers ||
      roster.length > 10
    )
      return false;
    const settings = { ...DEFAULT_SETTINGS, ...this.settings() };
    if (settings.impostors >= roster.length || settings.impostors < 1) return false;
    this.stop();
    this.inputs.clear();
    this.activeMonitors.clear();
    this.state = createGameState(
      this.hostId,
      roster.map(({ id, name, color, cosmetics }) => ({
        id,
        name,
        color,
        ...(cosmetics ? { cosmetics: normalizeCosmeticLoadout(cosmetics) } : {}),
      })),
      settings,
      Math.random,
      forcedRoles,
    );
    this.state.matchId = `match-${now}-${Math.floor(Math.random() * 1e6).toString(36)}`;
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
    this.activeMonitors.clear();
  }

  receive(peerId: string, value: unknown, now = Date.now()): void {
    if (!isClientMessage(value)) return;
    const message = value as ClientMessage;
    if (message.type === 'ping') {
      this.send({ type: 'pong', sentAt: message.sentAt }, peerId);
      return;
    }
    if (message.type === 'hello') return;
    const isStopInput = message.type === 'input' && message.dx === 0 && message.dy === 0;
    const prevInput = message.type === 'input' ? this.inputs.get(peerId) : undefined;
    const isDirectionChange =
      message.type === 'input' &&
      (!prevInput ||
        Math.abs(prevInput.dx - message.dx) > 0.01 ||
        Math.abs(prevInput.dy - message.dy) > 0.01);
    const last = this.lastMessages.get(peerId) ?? 0;
    if (
      !isStopInput &&
      !isDirectionChange &&
      message.type !== 'chat' &&
      message.type !== 'color' &&
      message.type !== 'cosmetic' &&
      now - last < 16
    )
      return;
    this.lastMessages.set(peerId, now);
    if (message.type === 'input') {
      if (prevInput && message.seq <= prevInput.seq) return;
      this.inputs.set(peerId, { dx: message.dx, dy: message.dy, seq: message.seq });
      this.dirty = true;
      return;
    }
    if (message.type === 'cosmetic') {
      const normalized = normalizeCosmeticLoadout(message.cosmetics);
      const lobbyPlayer = this.players().find((entry) => entry.id === peerId);
      if (lobbyPlayer) lobbyPlayer.cosmetics = normalized;
      if (this.state?.phase === 'lobby' && this.state.players[peerId]) {
        this.state.players[peerId]!.cosmetics = normalized;
        this.state.version += 1;
        this.dirty = true;
        this.publish(now);
      }
      return;
    }
    if (message.type === 'chat') {
      const previousChat = this.chatTimes.get(peerId) ?? 0;
      if (now - previousChat < 450) return;
      this.chatTimes.set(peerId, now);
      const text = message.text.trim().slice(0, 240);
      if (!text) return;

      if (!this.state || this.state.phase === 'lobby') {
        const lobbyPlayer = this.players().find((entry) => entry.id === peerId);
        const sender = this.state?.players[peerId] ?? lobbyPlayer;
        if (sender) {
          this.sendToRecipients(
            {
              type: 'chat',
              id: peerId,
              name: sender.name,
              color: sender.color,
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
      if (!gamePlayer || !gamePlayer.alive) return;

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
      if (lobbyPlayer && (!this.state || this.state.phase === 'lobby')) {
        lobbyPlayer.ready = message.ready;
        if (this.state?.players[peerId]) {
          this.state.players[peerId]!.ready = message.ready;
        }
      }
      return;
    }
    if (message.type === 'action' && message.action === 'start' && peerId === this.hostId) {
      this.start(now);
      return;
    }
    if (message.type === 'action' && this.state && this.state.phase !== 'lobby') {
      this.action(peerId, message, now);
    }
  }

  tick(now = Date.now()): void {
    const state = this.state;
    if (!state) return;

    if (state.phase === 'lobby') {
      const elapsed = Math.min(now - this.lastTick, 150);
      this.lastTick = now;
      let anyMoved = false;
      for (const [id, input] of this.inputs) {
        const player = state.players[id];
        if (!player) continue;
        const length = Math.hypot(input.dx, input.dy);
        if (length === 0) continue;
        const clampedLen = Math.min(1, length);
        const stepX = (input.dx / length) * clampedLen * state.settings.speed * (elapsed / 1000);
        const stepY = (input.dy / length) * clampedLen * state.settings.speed * (elapsed / 1000);
        const movedFull = moveLobbyPlayer(
          state,
          id,
          { x: player.position.x + stepX, y: player.position.y + stepY },
          elapsed,
          now,
        );
        if (movedFull) {
          anyMoved = true;
        } else {
          const movedX =
            Math.abs(stepX) > 0.05 &&
            moveLobbyPlayer(
              state,
              id,
              { x: player.position.x + stepX, y: player.position.y },
              elapsed,
              now,
            );
          if (movedX) {
            anyMoved = true;
          } else if (
            Math.abs(stepY) > 0.05 &&
            moveLobbyPlayer(
              state,
              id,
              { x: player.position.x, y: player.position.y + stepY },
              elapsed,
              now,
            )
          ) {
            anyMoved = true;
          }
        }
      }
      if (this.dirty || anyMoved || now - this.lastPublishAt >= 200) {
        this.publish(now);
      }
      return;
    }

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
        this.activeMonitors.clear();
      }
      this.publish(now);
      if (state.winner) this.stop();
      return;
    }
    if (state.phase !== 'playing') return;
    const map = getMapById(state.settings?.mapId ?? state.mapId);
    const ventExpired = expireVents(state, now);
    const elapsed = Math.min(now - this.lastTick, 150);
    this.lastTick = now;
    let anyMoved = false;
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
        if (movedFull) {
          anyMoved = true;
        } else {
          const movedX =
            Math.abs(stepX) > 0.05 &&
            movePlayer(
              state,
              id,
              { x: player.position.x + stepX, y: player.position.y },
              elapsed,
              now,
            );
          if (movedX) {
            anyMoved = true;
          } else if (
            Math.abs(stepY) > 0.05 &&
            movePlayer(
              state,
              id,
              { x: player.position.x, y: player.position.y + stepY },
              elapsed,
              now,
            )
          ) {
            anyMoved = true;
          }
        }
      } else {
        anyMoved = true;
        if (stepX < -0.2) player.facing = -1;
        else if (stepX > 0.2) player.facing = 1;
        player.position = {
          x: Math.max(0, Math.min(map.width * map.tileSize, player.position.x + stepX)),
          y: Math.max(0, Math.min(map.height * map.tileSize, player.position.y + stepY)),
        };
      }
    }
    const prevWinner = state.winner;
    checkWinner(state);
    if (
      this.dirty ||
      anyMoved ||
      ventExpired ||
      state.winner !== prevWinner ||
      now - this.lastPublishAt >= 200
    ) {
      this.publish(now);
    }
  }

  private action(
    id: string,
    message: Extract<ClientMessage, { type: 'action' }>,
    now: number,
  ): void {
    const state = this.state;
    if (!state) return;
    const map = getMapById(state.settings?.mapId ?? state.mapId);
    if (message.action === 'kill' && message.target) attemptKill(state, id, message.target, now);
    if (message.action === 'report' && message.target) {
      if (startMeeting(state, id, 'body', now, message.target)) {
        this.inputs.clear();
        this.activeMonitors.clear();
      }
    }
    if (message.action === 'emergency') {
      if (startMeeting(state, id, 'emergency', now)) {
        this.inputs.clear();
        this.activeMonitors.clear();
      }
    }
    if (message.action === 'task' && message.taskId) completeTask(state, id, message.taskId);
    if (message.action === 'enter-vent') {
      if (enterVent(state, id, now)) {
        this.inputs.delete(id);
        this.activeMonitors.delete(id);
      }
    }
    if (message.action === 'vent' && message.target) travelVent(state, id, message.target, now);
    if (message.action === 'exit-vent') exitVent(state, id, now);
    if (message.action === 'watch-monitor') {
      const player = state.players[id];
      if (!player || state.phase !== 'playing' || player.ventId !== null) {
        this.activeMonitors.delete(id);
      } else if (message.target === 'cams' && nearSecurityTerminal(player.position, map)) {
        this.activeMonitors.set(id, 'cams');
        this.inputs.delete(id);
      } else if (message.target === 'admin' && nearAdminTable(player.position, map)) {
        this.activeMonitors.set(id, 'admin');
        this.inputs.delete(id);
      } else {
        this.activeMonitors.delete(id);
      }
    }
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
        state.message = `LIGHTS SABOTAGED · Restore power in ${map.rooms.find((r) => r.id === map.powerSwitch.room)?.name ?? 'Electrical'}`;
      }
    }
    if (message.action === 'restore') {
      const player = state.players[id];
      if (
        state.phase === 'playing' &&
        player?.alive &&
        player.role === 'crew' &&
        state.sabotageActive &&
        nearPowerSwitch(player.position, map)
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
    this.lastPublishAt = now;
    this.dirty = false;
    const allPlayers = Object.values(state.players);
    const allPlayerIds = Object.keys(state.players);
    const selectedMapId = state.settings.mapId ?? state.mapId ?? 'skeld';

    if (state.phase === 'lobby') {
      const lobbyVisible: VisiblePlayer[] = allPlayers.map((player) => ({
        id: player.id,
        name: player.name,
        color: player.color,
        ...(player.cosmetics ? { cosmetics: player.cosmetics } : {}),
        alive: true,
        facing: player.facing,
        ...player.position,
      }));
      for (const id of allPlayerIds) {
        const selfInput = this.inputs.get(id);
        const message: ServerMessage = {
          type: 'snapshot',
          version: state.version,
          matchId: state.matchId,
          mapId: selectedMapId,
          phase: 'lobby',
          selfId: id,
          players: lobbyVisible,
          bodies: [],
          vision: 1800,
          visionScale: 1,
          speed: state.settings.speed,
          input: { x: selfInput?.dx ?? 0, y: selfInput?.dy ?? 0 },
          ackSeq: selfInput?.seq ?? 0,
          roomName: 'Dropship',
          tasksDone: 0,
          tasksTotal: 0,
          ownCompletedTasks: [],
          emergencyUsesLeft: 0,
          killCooldownMs: 0,
          sabotageCooldownMs: 0,
          sabotageActive: false,
          ventId: null,
          ventTimeLeftMs: 0,
          meeting: null,
          winner: null,
          message: state.message,
        };
        if (id === this.hostId) this.snapshotHandler?.(message);
        else this.send(message, id);
      }
      return;
    }

    const map = getMapById(selectedMapId);
    const meetingPlayers = state.meeting
      ? allPlayers.map(({ id: playerId, name, color, cosmetics, alive }) => ({
          id: playerId,
          name,
          color,
          ...(cosmetics ? { cosmetics } : {}),
          alive,
        }))
      : null;
    const revealedRoles =
      state.phase === 'ended'
        ? allPlayers.map((player) => ({
            id: player.id,
            role: player.role,
          }))
        : undefined;
    const reporterName = state.meeting
      ? (state.players[state.meeting.reporter]?.name ?? 'Crewmate')
      : '';
    const ghostVision = Math.hypot(map.width, map.height) * map.tileSize;
    const effectiveBodyVision = state.sabotageActive
      ? state.settings.vision * VISION_SABOTAGE_SCALE
      : state.settings.vision;

    let camsActive = false;
    let hasAdminWatcher = false;
    for (const [watcherId, mode] of this.activeMonitors) {
      const watcher = state.players[watcherId];
      if (
        state.phase !== 'playing' ||
        !watcher ||
        watcher.ventId !== null ||
        (mode === 'cams' && !nearSecurityTerminal(watcher.position, map)) ||
        (mode === 'admin' && !nearAdminTable(watcher.position, map))
      ) {
        this.activeMonitors.delete(watcherId);
        continue;
      }
      if (mode === 'cams' && watcher.alive) camsActive = true;
      if (mode === 'admin') hasAdminWatcher = true;
    }
    const sharedCamFeeds =
      this.activeMonitors.size > 0 && [...this.activeMonitors.values()].includes('cams')
        ? computeCameraFeeds(state)
        : undefined;
    const sharedAdminCounts = hasAdminWatcher ? computeAdminRoomCounts(state) : undefined;

    for (const id of allPlayerIds) {
      const visibleIds = new Set(
        state.phase === 'meeting' || state.phase === 'ended'
          ? allPlayerIds
          : visiblePlayerIds(state, id, state.sabotageActive ? VISION_SABOTAGE_SCALE : 1),
      );
      const me = state.players[id]!;
      const visible: VisiblePlayer[] = allPlayers
        .filter((player) => visibleIds.has(player.id))
        .map((player) => ({
          id: player.id,
          name: player.name,
          color: player.color,
          ...(player.cosmetics ? { cosmetics: player.cosmetics } : {}),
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
          return (
            distance <= effectiveBodyVision &&
            lineVisible(map, me.position, body.position)
          );
        })
        .map((body) => ({
          id: body.id,
          color: body.color,
          ...(body.cosmetics ? { cosmetics: body.cosmetics } : {}),
          ...body.position,
        }));
      const killCooldownMs =
        me.role === 'impostor'
          ? Math.max(0, state.settings.killCooldown * 1000 - (now - me.lastActionAt))
          : 0;
      const sabotageCooldownMs =
        me.role === 'impostor' ? Math.max(0, state.sabotageCooldownEndsAt - now) : 0;
      const currentRoom = roomAt(map, me.position)?.name ?? 'Corridor';
      const selfInput = this.inputs.get(id);

      const activeKillEvent =
        state.lastKill &&
        now - state.lastKill.at <= 2_600 &&
        (id === state.lastKill.killerId || id === state.lastKill.victimId)
          ? state.lastKill
          : undefined;

      const message: ServerMessage = {
        type: 'snapshot',
        version: state.version,
        matchId: state.matchId,
        mapId: selectedMapId,
        phase: state.phase,
        selfId: id,
        players: visible,
        bodies,
        vision: me.alive ? state.settings.vision : ghostVision,
        visionScale: state.sabotageActive && me.role === 'crew' && me.alive ? VISION_SABOTAGE_SCALE : 1,
        speed: state.settings.speed,
        input: { x: selfInput?.dx ?? 0, y: selfInput?.dy ?? 0 },
        ackSeq: selfInput?.seq ?? 0,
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
        meeting: state.meeting && meetingPlayers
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
              players: meetingPlayers,
            }
          : null,
        winner: state.winner,
        message: state.message,
        camsActive,
        ...(activeKillEvent ? { killEvent: activeKillEvent } : {}),
        ...(this.activeMonitors.get(id) === 'cams' && sharedCamFeeds ? { camFeeds: sharedCamFeeds } : {}),
        ...(this.activeMonitors.get(id) === 'admin' && sharedAdminCounts
          ? { adminCounts: sharedAdminCounts }
          : {}),
        ...(revealedRoles ? { revealedRoles } : {}),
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
