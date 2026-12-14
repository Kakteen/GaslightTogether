import { DEFAULT_SETTINGS } from './defaults';
import {
  DROPSHIP_MAP,
  getMapById,
  getSabotageStation,
  isWalkable,
  lineVisible,
  roomAt,
  roomNameById,
  STATION_MAP,
  type GameMap,
} from './map';
import type {
  CosmeticLoadout,
  GameSettings,
  GameState,
  MeetingOutcome,
  PlayerState,
  Role,
  SabotageKind,
  Vec2,
} from './types';

function activeGameMap(state: Pick<GameState, 'settings' | 'mapId'>): GameMap {
  return getMapById(state.settings?.mapId ?? state.mapId);
}

export function assignRoles<T>(
  players: T[],
  impostors: number,
  random = Math.random,
): Array<{ player: T; role: Role }> {
  if (impostors < 1 || impostors >= players.length)
    throw new RangeError('Impostor count must be between 1 and player count minus one');
  const shuffled = [...players];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  const bad = new Set(shuffled.slice(0, impostors));
  return players.map((player) => ({ player, role: bad.has(player) ? 'impostor' : 'crew' }));
}

function pickAssignedTasks(map: GameMap, taskCount: number, random: () => number): string[] {
  const shuffled = [...map.tasks];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  const selected: string[] = [];
  const pickedSet = new Set<string>();
  for (const candidate of shuffled) {
    if (selected.length >= taskCount) break;
    if (pickedSet.has(candidate.id)) continue;
    if (candidate.pairGroup) {
      const groupMembers = map.tasks.filter(
        (entry) => entry.pairGroup === candidate.pairGroup && !pickedSet.has(entry.id),
      );
      if (selected.length + groupMembers.length <= taskCount) {
        for (const member of groupMembers) {
          selected.push(member.id);
          pickedSet.add(member.id);
        }
      }
    } else {
      selected.push(candidate.id);
      pickedSet.add(candidate.id);
    }
  }
  return selected;
}

export function createLobbyGameState(
  hostId: string,
  players: Array<Pick<PlayerState, 'id' | 'name' | 'color'> & { cosmetics?: CosmeticLoadout }>,
  settings: GameSettings = DEFAULT_SETTINGS,
  random = Math.random,
): GameState {
  const spawnTiles = DROPSHIP_MAP.cafeteriaSpawns;
  const crew = Object.fromEntries(
    players.map((player, index) => {
      const spawn = spawnTiles[index % spawnTiles.length]!;
      return [
        player.id,
        {
          id: player.id,
          name: player.name,
          color: player.color,
          ...(player.cosmetics ? { cosmetics: player.cosmetics } : {}),
          role: 'crew' as Role,
          position: {
            x: spawn.x * DROPSHIP_MAP.tileSize,
            y: spawn.y * DROPSHIP_MAP.tileSize,
          },
          facing: spawn.x >= DROPSHIP_MAP.emergencyButton.x ? -1 : 1,
          alive: true,
          ready: player.id === hostId,
          completedTasks: [],
          assignedTasks: [],
          emergencyUses: 0,
          lastActionAt: 0,
          lastVentAt: 0,
          ventId: null,
          ventExpiresAt: 0,
          lastSeenAt: Date.now(),
        },
      ];
    }),
  ) as Record<string, PlayerState>;

  return {
    version: 1,
    matchId: `lobby-${Math.floor(random() * 1e9).toString(36)}`,
    mapId: settings.mapId ?? 'skeld',
    phase: 'lobby',
    hostId,
    players: crew,
    bodies: [],
    tasksTotal: 0,
    settings,
    meeting: null,
    completedTasks: [],
    sabotageActive: false,
    sabotageKind: null,
    sabotageEndsAt: 0,
    sabotageCooldownEndsAt: 0,
    lastKill: null,
    winner: null,
    message: 'Walk to the Customize laptop or wait for the host to launch.',
  };
}

export function moveLobbyPlayer(
  state: GameState,
  id: string,
  target: Vec2,
  elapsed: number,
  now: number,
): boolean {
  const player = state.players[id];
  if (state.phase !== 'lobby' || !player) return false;
  const dx = target.x - player.position.x;
  const dy = target.y - player.position.y;
  const maxStep = Math.min(1, elapsed / 1000) * state.settings.speed + 3;
  const distance = Math.hypot(dx, dy);
  if (distance > maxStep) return false;
  if (!isWalkable(DROPSHIP_MAP, target.x, target.y)) return false;
  if (dx < -0.2) player.facing = -1;
  else if (dx > 0.2) player.facing = 1;
  player.position = target;
  player.lastSeenAt = now;
  state.version += 1;
  return true;
}

export function createGameState(
  hostId: string,
  players: Array<Pick<PlayerState, 'id' | 'name' | 'color'> & { cosmetics?: CosmeticLoadout }>,
  settings: GameSettings = DEFAULT_SETTINGS,
  random = Math.random,
  forcedRoles?: Record<string, Role>,
): GameState {
  const map = getMapById(settings.mapId);
  const roster = forcedRoles
    ? players.map((player) => ({
        player,
        role: forcedRoles[player.id] ?? ('crew' as Role),
      }))
    : assignRoles(players, Math.min(settings.impostors, players.length - 1), random);
  const taskCount = Math.min(settings.taskCount, map.tasks.length);
  const spawnTiles = map.cafeteriaSpawns;
  const crew = Object.fromEntries(
    roster.map(({ player, role }, index) => {
      const spawn = spawnTiles[index % spawnTiles.length]!;
      return [
        player.id,
        {
          id: player.id,
          name: player.name,
          color: player.color,
          ...(player.cosmetics ? { cosmetics: player.cosmetics } : {}),
          role,
          position: {
            x: spawn.x * map.tileSize,
            y: spawn.y * map.tileSize,
          },
          facing: spawn.x >= map.emergencyButton.x ? -1 : 1,
          alive: true,
          ready: true,
          completedTasks: [],
          assignedTasks: role === 'crew' ? pickAssignedTasks(map, taskCount, random) : [],
          emergencyUses: 1,
          lastActionAt: 0,
          lastVentAt: 0,
          ventId: null,
          ventExpiresAt: 0,
          lastSeenAt: Date.now(),
        },
      ];
    }),
  ) as Record<string, PlayerState>;
  const tasksTotal = Object.values(crew).reduce(
    (sum, member) => sum + (member.role === 'crew' ? member.assignedTasks.length : 0),
    0,
  );
  return {
    version: 1,
    matchId: `match-${Math.floor(random() * 1e9).toString(36)}`,
    mapId: settings.mapId ?? 'skeld',
    phase: 'playing',
    hostId,
    players: crew,
    bodies: [],
    tasksTotal,
    settings,
    meeting: null,
    completedTasks: [],
    sabotageActive: false,
    sabotageKind: null,
    sabotageEndsAt: 0,
    sabotageCooldownEndsAt: 0,
    lastKill: null,
    winner: null,
    message: `Complete your ${map.name} tasks and watch for impostors.`,
  };
}

export function movePlayer(
  state: GameState,
  id: string,
  target: Vec2,
  elapsed: number,
  now: number,
): boolean {
  const player = state.players[id];
  if (state.phase !== 'playing' || !player || !player.alive || player.ventId !== null)
    return false;
  const map = activeGameMap(state);
  const dx = target.x - player.position.x;
  const dy = target.y - player.position.y;
  const maxStep = Math.min(1, elapsed / 1000) * state.settings.speed + 3;
  const distance = Math.hypot(dx, dy);
  if (distance > maxStep) return false;
  if (!isWalkable(map, target.x, target.y)) return false;
  if (dx < -0.2) player.facing = -1;
  else if (dx > 0.2) player.facing = 1;
  player.position = target;
  player.lastSeenAt = now;
  state.version += 1;
  return true;
}

export function attemptKill(
  state: GameState,
  impostorId: string,
  targetId: string,
  now: number,
): boolean {
  const killer = state.players[impostorId];
  const target = state.players[targetId];
  if (
    state.phase !== 'playing' ||
    !killer ||
    !target ||
    killer.role !== 'impostor' ||
    target.role === 'impostor' ||
    !killer.alive ||
    !target.alive ||
    killer.ventId !== null ||
    target.ventId !== null ||
    killer.id === target.id
  )
    return false;
  const map = activeGameMap(state);
  if (now - killer.lastActionAt < state.settings.killCooldown * 1000) return false;
  if (Math.hypot(killer.position.x - target.position.x, killer.position.y - target.position.y) > 52)
    return false;
  if (!lineVisible(map, killer.position, target.position)) return false;
  killer.lastActionAt = now;
  target.alive = false;
  state.lastKill = {
    id: `${killer.id}-${target.id}-${now}`,
    killerId: killer.id,
    killerName: killer.name,
    killerColor: killer.color,
    ...(killer.cosmetics ? { killerCosmetics: killer.cosmetics } : {}),
    victimId: target.id,
    victimName: target.name,
    victimColor: target.color,
    ...(target.cosmetics ? { victimCosmetics: target.cosmetics } : {}),
    at: now,
  };
  state.bodies.push({
    id: target.id,
    color: target.color,
    ...(target.cosmetics ? { cosmetics: target.cosmetics } : {}),
    position: { ...target.position },
    reported: false,
  });
  state.version += 1;
  checkWinner(state);
  return true;
}

export function completeTask(state: GameState, playerId: string, taskId: string): boolean {
  const player = state.players[playerId];
  const map = activeGameMap(state);
  const task = map.tasks.find((entry) => entry.id === taskId);
  if (
    state.phase !== 'playing' ||
    !player ||
    player.role !== 'crew' ||
    !task ||
    !player.assignedTasks.includes(taskId) ||
    player.completedTasks.includes(taskId)
  )
    return false;
  const target = { x: task.x * map.tileSize, y: task.y * map.tileSize };
  if (
    Math.hypot(player.position.x - target.x, player.position.y - target.y) > 68 ||
    !lineVisible(map, player.position, target)
  )
    return false;
  player.completedTasks.push(taskId);
  state.completedTasks.push(`${playerId}:${taskId}`);
  state.version += 1;
  checkWinner(state);
  return true;
}

export function enterVent(state: GameState, playerId: string, now: number): boolean {
  const player = state.players[playerId];
  if (
    state.phase !== 'playing' ||
    !player ||
    player.role !== 'impostor' ||
    !player.alive ||
    player.ventId !== null
  )
    return false;
  if (player.lastVentAt > 0 && now - player.lastVentAt < 1_200) return false;
  const map = activeGameMap(state);
  const nearest = map.vents
    .map((entry) => ({
      entry,
      distance: Math.hypot(
        player.position.x - entry.x * map.tileSize,
        player.position.y - entry.y * map.tileSize,
      ),
    }))
    .filter(({ distance }) => distance <= 48)
    .sort((a, b) => a.distance - b.distance)[0]?.entry;
  if (!nearest) return false;
  const durationSeconds = Math.max(5, state.settings.ventSeconds || 20);
  player.ventId = nearest.id;
  player.ventExpiresAt = now + durationSeconds * 1000;
  player.position = {
    x: nearest.x * map.tileSize,
    y: nearest.y * map.tileSize,
  };
  state.version += 1;
  return true;
}

export function travelVent(
  state: GameState,
  playerId: string,
  ventId: string,
  now: number,
): boolean {
  const player = state.players[playerId];
  const map = activeGameMap(state);
  const vent = map.vents.find((entry) => entry.id === ventId);
  if (
    state.phase !== 'playing' ||
    !player ||
    player.role !== 'impostor' ||
    !player.alive ||
    !player.ventId ||
    now >= player.ventExpiresAt ||
    !vent
  )
    return false;
  const currentVent = map.vents.find((entry) => entry.id === player.ventId);
  if (!currentVent || !currentVent.links.includes(ventId)) return false;
  player.ventId = vent.id;
  player.position = { x: vent.x * map.tileSize, y: vent.y * map.tileSize };
  state.version += 1;
  return true;
}

export function exitVent(state: GameState, playerId: string, now: number): boolean {
  const player = state.players[playerId];
  if (!player || player.ventId === null) return false;
  player.ventId = null;
  player.ventExpiresAt = 0;
  player.lastVentAt = now;
  state.version += 1;
  return true;
}

export function expireVents(state: GameState, now: number): boolean {
  if (state.phase !== 'playing') return false;
  let expired = false;
  for (const player of Object.values(state.players)) {
    if (player.ventId !== null && now >= player.ventExpiresAt) {
      player.ventId = null;
      player.ventExpiresAt = 0;
      player.lastVentAt = now;
      expired = true;
    }
  }
  if (expired) state.version += 1;
  return expired;
}

export function nearEmergencyButton(pos: Vec2, map: GameMap = STATION_MAP): boolean {
  const btn = map.emergencyButton;
  return Math.hypot(pos.x - btn.x * map.tileSize, pos.y - btn.y * map.tileSize) <= 78;
}

export function nearPowerSwitch(pos: Vec2, map: GameMap = STATION_MAP): boolean {
  const sw = map.powerSwitch;
  const swPos = { x: sw.x * map.tileSize, y: sw.y * map.tileSize };
  return Math.hypot(pos.x - swPos.x, pos.y - swPos.y) <= 68 && lineVisible(map, pos, swPos);
}

export function nearSabotageStation(
  pos: Vec2,
  map: GameMap = STATION_MAP,
  kind: SabotageKind = 'lights',
): boolean {
  if (kind === 'lights') return nearPowerSwitch(pos, map);
  const station = getSabotageStation(map, kind);
  const stPos = { x: station.x * map.tileSize, y: station.y * map.tileSize };
  return Math.hypot(pos.x - stPos.x, pos.y - stPos.y) <= 72 && lineVisible(map, pos, stPos);
}

export const CRITICAL_SABOTAGE_MS = 35_000;
export const SABOTAGE_COOLDOWN_DURATION_MS = 25_000;

export function triggerSabotage(
  state: GameState,
  playerId: string,
  kind: SabotageKind,
  now: number,
): boolean {
  const player = state.players[playerId];
  if (
    state.phase !== 'playing' ||
    !player?.alive ||
    player.role !== 'impostor' ||
    state.sabotageActive ||
    now < state.sabotageCooldownEndsAt
  ) {
    return false;
  }
  if (kind === 'lights' && !state.settings.visionSabotage) return false;
  const map = activeGameMap(state);
  const station = getSabotageStation(map, kind);
  const roomLabel = roomNameById(map, station.room);
  state.sabotageActive = true;
  state.sabotageKind = kind;
  state.sabotageEndsAt = kind === 'lights' ? 0 : now + CRITICAL_SABOTAGE_MS;
  state.message =
    kind === 'lights'
      ? `LIGHTS SABOTAGED · Restore power in ${roomLabel}`
      : `${station.label.toUpperCase()} · Fix in ${roomLabel}!`;
  state.version += 1;
  return true;
}

export function resolveSabotage(state: GameState, playerId: string, now: number): boolean {
  const player = state.players[playerId];
  if (
    state.phase !== 'playing' ||
    !player?.alive ||
    player.role !== 'crew' ||
    !state.sabotageActive
  ) {
    return false;
  }
  const map = activeGameMap(state);
  const kind: SabotageKind = state.sabotageKind ?? 'lights';
  if (!nearSabotageStation(player.position, map, kind)) return false;
  state.sabotageActive = false;
  state.sabotageKind = null;
  state.sabotageEndsAt = 0;
  state.sabotageCooldownEndsAt = now + SABOTAGE_COOLDOWN_DURATION_MS;
  state.message =
    kind === 'lights'
      ? 'Power restored. Return to your duties.'
      : kind === 'reactor'
        ? 'Reactor stabilized! Return to your duties.'
        : 'Oxygen levels restored! Return to your duties.';
  state.version += 1;
  return true;
}

export function tickCriticalSabotage(state: GameState, now: number): boolean {
  if (
    state.phase !== 'playing' ||
    !state.sabotageActive ||
    !state.sabotageEndsAt ||
    state.sabotageKind === 'lights' ||
    !state.sabotageKind
  ) {
    return false;
  }
  if (now < state.sabotageEndsAt) return false;
  const map = activeGameMap(state);
  const station = getSabotageStation(map, state.sabotageKind);
  state.sabotageActive = false;
  state.sabotageKind = null;
  state.sabotageEndsAt = 0;
  state.winner = 'impostor';
  state.phase = 'ended';
  state.message = `${station.label} was not resolved in time — Impostors win!`;
  state.version += 1;
  return true;
}

export function nearSecurityTerminal(pos: Vec2, map: GameMap = STATION_MAP): boolean {
  const term = map.securityTerminal;
  if (!term) return false;
  const termPos = { x: term.x * map.tileSize, y: term.y * map.tileSize };
  return (
    Math.hypot(pos.x - termPos.x, pos.y - termPos.y) <= 68 && lineVisible(map, pos, termPos)
  );
}

export function nearAdminTable(pos: Vec2, map: GameMap = STATION_MAP): boolean {
  const table = map.adminTable;
  if (!table) return false;
  return Math.hypot(pos.x - table.x * map.tileSize, pos.y - table.y * map.tileSize) <= 78;
}

export function computeAdminRoomCounts(state: GameState): Record<string, number> {
  const map = activeGameMap(state);
  const counts: Record<string, number> = {};
  for (const room of map.rooms) {
    counts[room.id] = 0;
  }
  for (const player of Object.values(state.players)) {
    if (!player.alive) continue;
    const room = roomAt(map, player.position);
    if (room) counts[room.id] = (counts[room.id] ?? 0) + 1;
  }
  for (const body of state.bodies) {
    if (body.reported) continue;
    const room = roomAt(map, body.position);
    if (room) counts[room.id] = (counts[room.id] ?? 0) + 1;
  }
  return counts;
}

export function computeCameraFeeds(state: GameState, rangePx = 260) {
  const map = activeGameMap(state);
  const cameras = map.cameras ?? [];
  const players = Object.values(state.players);
  const tile = map.tileSize;
  return cameras.map((cam) => {
    const camPos = { x: cam.x * tile, y: cam.y * tile };
    const visiblePlayers = players
      .filter(
        (player) =>
          player.alive &&
          player.ventId === null &&
          Math.hypot(player.position.x - camPos.x, player.position.y - camPos.y) <= rangePx &&
          lineVisible(map, camPos, player.position),
      )
      .map((player) => ({
        id: player.id,
        name: player.name,
        color: player.color,
        ...(player.cosmetics ? { cosmetics: player.cosmetics } : {}),
        alive: player.alive,
        facing: player.facing,
        x: player.position.x,
        y: player.position.y,
      }));
    const visibleBodies = state.bodies
      .filter(
        (body) =>
          !body.reported &&
          Math.hypot(body.position.x - camPos.x, body.position.y - camPos.y) <= rangePx &&
          lineVisible(map, camPos, body.position),
      )
      .map((body) => ({
        id: body.id,
        color: body.color,
        ...(body.cosmetics ? { cosmetics: body.cosmetics } : {}),
        x: body.position.x,
        y: body.position.y,
      }));
    return {
      id: cam.id,
      label: cam.label,
      x: cam.x,
      y: cam.y,
      players: visiblePlayers,
      bodies: visibleBodies,
    };
  });
}

export function startMeeting(
  state: GameState,
  playerId: string,
  kind: 'body' | 'emergency',
  now: number,
  bodyId?: string,
): boolean {
  const player = state.players[playerId];
  const map = activeGameMap(state);
  if (
    state.phase !== 'playing' ||
    !player ||
    !player.alive ||
    player.ventId !== null ||
    state.meeting
  )
    return false;
  if (kind === 'body') {
    const body = state.bodies.find((entry) => entry.id === bodyId && !entry.reported);
    if (
      !body ||
      Math.hypot(player.position.x - body.position.x, player.position.y - body.position.y) > 64
    )
      return false;
    body.reported = true;
  } else {
    if (state.sabotageActive) return false;
    if (!nearEmergencyButton(player.position, map)) return false;
    if (player.emergencyUses <= 0) return false;
    player.emergencyUses -= 1;
  }
  for (const member of Object.values(state.players)) {
    member.ventId = null;
    member.ventExpiresAt = 0;
  }
  if (state.sabotageActive && state.sabotageKind && state.sabotageKind !== 'lights') {
    state.sabotageActive = false;
    state.sabotageKind = null;
    state.sabotageEndsAt = 0;
    state.sabotageCooldownEndsAt = now + SABOTAGE_COOLDOWN_DURATION_MS;
  }
  state.phase = 'meeting';
  state.meeting = {
    kind,
    reporter: playerId,
    phase: 'discussion',
    endsAt: now + state.settings.discussionSeconds * 1000,
    votes: {},
    ejectedId: null,
    ejectedRole: null,
    outcome: null,
  };
  state.message =
    kind === 'body'
      ? `${player.name} reported a body.`
      : `${player.name} called an emergency meeting.`;
  state.version += 1;
  return true;
}

export function castVote(state: GameState, voterId: string, vote: string | null): boolean {
  const voter = state.players[voterId];
  if (state.phase !== 'meeting' || state.meeting?.phase !== 'voting' || !voter?.alive) return false;
  if (Object.prototype.hasOwnProperty.call(state.meeting.votes, voterId)) return false;
  const alive = Object.values(state.players)
    .filter((player) => player.alive)
    .map((player) => player.id);
  const normalized = vote === null ? 'skip' : vote;
  if (normalized !== 'skip' && !alive.includes(normalized)) return false;
  state.meeting.votes[voterId] = normalized;
  state.version += 1;
  return true;
}

export function allAliveVoted(state: GameState): boolean {
  if (!state.meeting) return false;
  const alive = Object.values(state.players).filter((player) => player.alive);
  return (
    alive.length > 0 &&
    alive.every((player) => Object.prototype.hasOwnProperty.call(state.meeting!.votes, player.id))
  );
}

export function ejectPlayer(state: GameState, playerId: string | null): void {
  if (playerId && state.players[playerId]) state.players[playerId]!.alive = false;
  checkWinner(state);
}

export function visiblePlayerIds(state: GameState, observerId: string, visionScale = 1): string[] {
  const observer = state.players[observerId];
  if (!observer) return [];
  if (!observer.alive) return Object.keys(state.players);
  const map = activeGameMap(state);
  const radius = state.settings.vision * visionScale;
  return Object.values(state.players)
    .filter(
      (player) =>
        player.id === observerId ||
        (!player.alive || player.ventId !== null
          ? false
          : Math.hypot(
              player.position.x - observer.position.x,
              player.position.y - observer.position.y,
            ) <= radius && lineVisible(map, observer.position, player.position)),
    )
    .map((player) => player.id);
}

export function tallyVotes(
  votes: Record<string, string | null>,
  aliveIds: string[],
): { ejectedId: string | null; outcome: MeetingOutcome } {
  const tally = new Map<string, number>();
  for (const voter of aliveIds) {
    const vote = votes[voter];
    if (vote && (aliveIds.includes(vote) || vote === 'skip'))
      tally.set(vote, (tally.get(vote) ?? 0) + 1);
  }
  if (tally.size === 0) return { ejectedId: null, outcome: 'skipped' };
  const maxVotes = Math.max(...tally.values());
  const winners = [...tally].filter(([, count]) => count === maxVotes).map(([id]) => id);
  if (winners.length > 1) return { ejectedId: null, outcome: 'tie' };
  if (winners[0] === 'skip') return { ejectedId: null, outcome: 'skipped' };
  return { ejectedId: winners[0]!, outcome: 'ejected' };
}

export function castVotes(votes: Record<string, string | null>, aliveIds: string[]): string | null {
  return tallyVotes(votes, aliveIds).ejectedId;
}

export function resolveMeetingVotes(state: GameState, now: number): void {
  if (!state.meeting) return;
  const meeting = state.meeting;
  const alive = Object.values(state.players)
    .filter((player) => player.alive)
    .map((player) => player.id);
  const { ejectedId, outcome } = tallyVotes(meeting.votes, alive);
  const target = ejectedId ? state.players[ejectedId] : undefined;
  meeting.phase = 'reveal';
  meeting.ejectedId = ejectedId;
  meeting.ejectedRole = target?.role ?? null;
  meeting.outcome = outcome;
  ejectPlayer(state, ejectedId);
  if (outcome === 'ejected' && target) {
    const remainingImpostors = Object.values(state.players).filter(
      (player) => player.alive && player.role === 'impostor',
    ).length;
    state.message = `${target.name} was ejected (${target.role === 'impostor' ? 'Impostor' : 'Crew'}). ${remainingImpostors} impostor${remainingImpostors === 1 ? '' : 's'} remain.`;
  } else if (outcome === 'tie') {
    state.message = 'No one was ejected (Tie vote).';
  } else {
    state.message = 'No one was ejected (Skipped).';
  }
  if (state.winner === null) meeting.endsAt = now + 5_000;
  state.version += 1;
}

export function resumeFromMeeting(state: GameState, now: number): void {
  const map = activeGameMap(state);
  state.meeting = null;
  state.phase = 'playing';
  state.bodies = [];
  state.lastKill = null;
  const spawns = map.cafeteriaSpawns;
  let index = 0;
  for (const player of Object.values(state.players)) {
    if (player.alive) {
      const spawn = spawns[index % spawns.length]!;
      player.position = {
        x: spawn.x * map.tileSize,
        y: spawn.y * map.tileSize,
      };
      player.facing = spawn.x >= map.emergencyButton.x ? -1 : 1;
      index += 1;
    }
    if (player.role === 'impostor') {
      player.lastActionAt = now;
      player.lastVentAt = now;
      player.ventId = null;
      player.ventExpiresAt = 0;
    }
  }
  state.message = 'Meeting adjourned. Return to your duties.';
  state.version += 1;
}

export function checkWinner(state: GameState): GameState['winner'] {
  if (state.tasksTotal > 0 && state.completedTasks.length >= state.tasksTotal) {
    state.winner = 'crew';
  } else {
    const alive = Object.values(state.players).filter((player) => player.alive);
    const impostors = alive.filter((player) => player.role === 'impostor').length;
    const crew = alive.length - impostors;
    if (impostors === 0) state.winner = 'crew';
    else if (impostors >= crew) state.winner = 'impostor';
  }
  if (state.winner) {
    state.phase = 'ended';
    state.message =
      state.winner === 'crew' ? 'The crew secured the station.' : 'The impostors took control.';
  }
  return state.winner;
}
