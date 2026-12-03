import { DEFAULT_SETTINGS } from './defaults';
import { isWalkable, lineVisible, STATION_MAP } from './map';
import type { GameSettings, GameState, PlayerState, Role, Vec2 } from './types';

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

export function createGameState(
  hostId: string,
  players: Array<Pick<PlayerState, 'id' | 'name' | 'color'>>,
  settings: GameSettings = DEFAULT_SETTINGS,
  random = Math.random,
): GameState {
  const roster = assignRoles(players, Math.min(settings.impostors, players.length - 1), random);
  const taskCount = Math.min(settings.taskCount, STATION_MAP.tasks.length);
  const spawnTiles = [
    { x: 6, y: 12 },
    { x: 16, y: 12 },
    { x: 30, y: 12 },
    { x: 6, y: 4 },
    { x: 16, y: 4 },
    { x: 30, y: 4 },
    { x: 6, y: 20 },
    { x: 16, y: 20 },
    { x: 30, y: 20 },
    { x: 28, y: 12 },
  ];
  const crew = Object.fromEntries(
    roster.map(({ player, role }, index) => {
      const shuffledTasks = [...STATION_MAP.tasks];
      for (let i = shuffledTasks.length - 1; i > 0; i -= 1) {
        const j = Math.floor(random() * (i + 1));
        [shuffledTasks[i], shuffledTasks[j]] = [shuffledTasks[j]!, shuffledTasks[i]!];
      }
      return [
        player.id,
        {
          ...player,
          role,
          position: {
            x: spawnTiles[index % spawnTiles.length]!.x * STATION_MAP.tileSize,
            y: spawnTiles[index % spawnTiles.length]!.y * STATION_MAP.tileSize,
          },
          alive: true,
          ready: true,
          completedTasks: [],
          assignedTasks:
            role === 'crew' ? shuffledTasks.slice(0, taskCount).map((task) => task.id) : [],
          emergencyUses: 1,
          lastActionAt: 0,
          lastSeenAt: Date.now(),
        },
      ];
    }),
  ) as Record<string, PlayerState>;
  return {
    version: 1,
    phase: 'playing',
    hostId,
    players: crew,
    bodies: [],
    tasksTotal: taskCount * roster.filter(({ role }) => role === 'crew').length,
    settings,
    meeting: null,
    completedTasks: [],
    sabotageEndsAt: null,
    winner: null,
    message: 'Keep the station online.',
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
  if (state.phase !== 'playing' || !player || !player.alive) return false;
  const dx = target.x - player.position.x;
  const dy = target.y - player.position.y;
  const maxStep = Math.min(1, elapsed / 1000) * state.settings.speed + 3;
  const distance = Math.hypot(dx, dy);
  if (distance > maxStep) return false;
  if (!isWalkable(STATION_MAP, target.x, target.y)) return false;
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
    !killer.alive ||
    !target.alive ||
    killer.id === target.id
  )
    return false;
  if (now - killer.lastActionAt < state.settings.killCooldown * 1000) return false;
  if (Math.hypot(killer.position.x - target.position.x, killer.position.y - target.position.y) > 46)
    return false;
  if (!lineVisible(STATION_MAP, killer.position, target.position)) return false;
  killer.lastActionAt = now;
  target.alive = false;
  state.bodies.push({ id: target.id, position: { ...target.position }, reported: false });
  state.version += 1;
  checkWinner(state, now);
  return true;
}

export function completeTask(state: GameState, playerId: string, taskId: string): boolean {
  const player = state.players[playerId];
  const task = STATION_MAP.tasks.find((entry) => entry.id === taskId);
  if (
    state.phase !== 'playing' ||
    !player ||
    player.role !== 'crew' ||
    !task ||
    !player.assignedTasks.includes(taskId) ||
    player.completedTasks.includes(taskId)
  )
    return false;
  const target = { x: task.x * STATION_MAP.tileSize, y: task.y * STATION_MAP.tileSize };
  if (Math.hypot(player.position.x - target.x, player.position.y - target.y) > 58) return false;
  player.completedTasks.push(taskId);
  state.completedTasks.push(`${playerId}:${taskId}`);
  state.version += 1;
  checkWinner(state);
  return true;
}

export function travelVent(
  state: GameState,
  playerId: string,
  ventId: string,
  now: number,
): boolean {
  const player = state.players[playerId];
  const vent = STATION_MAP.vents.find((entry) => entry.id === ventId);
  if (state.phase !== 'playing' || !player || player.role !== 'impostor' || !player.alive || !vent)
    return false;
  const atVent = STATION_MAP.vents.find(
    (entry) =>
      Math.hypot(
        player.position.x - entry.x * STATION_MAP.tileSize,
        player.position.y - entry.y * STATION_MAP.tileSize,
      ) <= 42,
  );
  if (!atVent || !atVent.links.includes(ventId) || now - player.lastActionAt < 5_000) return false;
  player.position = { x: vent.x * STATION_MAP.tileSize, y: vent.y * STATION_MAP.tileSize };
  player.lastActionAt = now;
  state.version += 1;
  return true;
}

export function startMeeting(
  state: GameState,
  playerId: string,
  kind: 'body' | 'emergency',
  now: number,
  bodyId?: string,
): boolean {
  const player = state.players[playerId];
  if (state.phase !== 'playing' || !player || !player.alive || state.meeting) return false;
  if (kind === 'body') {
    const body = state.bodies.find((entry) => entry.id === bodyId && !entry.reported);
    if (
      !body ||
      Math.hypot(player.position.x - body.position.x, player.position.y - body.position.y) > 58
    )
      return false;
    body.reported = true;
  } else {
    if (player.emergencyUses <= 0) return false;
    player.emergencyUses -= 1;
  }
  state.phase = 'meeting';
  state.meeting = {
    kind,
    reporter: playerId,
    phase: 'discussion',
    endsAt: now + state.settings.discussionSeconds * 1000,
    votes: {},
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
  const alive = Object.values(state.players)
    .filter((player) => player.alive)
    .map((player) => player.id);
  if (vote !== null && vote !== 'skip' && !alive.includes(vote)) return false;
  state.meeting.votes[voterId] = vote;
  state.version += 1;
  return true;
}

export function ejectPlayer(state: GameState, playerId: string | null): void {
  if (playerId && state.players[playerId]) state.players[playerId]!.alive = false;
  checkWinner(state);
}

export function visiblePlayerIds(state: GameState, observerId: string, visionScale = 1): string[] {
  const observer = state.players[observerId];
  if (!observer) return [];
  if (!observer.alive) return Object.keys(state.players);
  const radius = state.settings.vision * visionScale;
  return Object.values(state.players)
    .filter(
      (player) =>
        player.id === observerId ||
        (!player.alive
          ? false
          : Math.hypot(
              player.position.x - observer.position.x,
              player.position.y - observer.position.y,
            ) <= radius && lineVisible(STATION_MAP, observer.position, player.position)),
    )
    .map((player) => player.id);
}

export function castVotes(votes: Record<string, string | null>, aliveIds: string[]): string | null {
  const tally = new Map<string, number>();
  for (const voter of aliveIds) {
    const vote = votes[voter];
    if (vote && (aliveIds.includes(vote) || vote === 'skip'))
      tally.set(vote, (tally.get(vote) ?? 0) + 1);
  }
  if (tally.size === 0) return null;
  const maxVotes = Math.max(...tally.values());
  const winners = [...tally].filter(([, count]) => count === maxVotes).map(([id]) => id);
  return winners.length === 1 && winners[0] !== 'skip' ? winners[0]! : null;
}

export function checkWinner(state: GameState, now = Date.now()): GameState['winner'] {
  if (state.completedTasks.length >= state.tasksTotal) state.winner = 'crew';
  else {
    const alive = Object.values(state.players).filter((player) => player.alive);
    const impostors = alive.filter((player) => player.role === 'impostor').length;
    const crew = alive.length - impostors;
    if (impostors === 0) state.winner = 'crew';
    else if (impostors >= crew) state.winner = 'impostor';
    if (state.sabotageEndsAt !== null && now >= state.sabotageEndsAt) state.winner = 'impostor';
  }
  if (state.winner) {
    state.phase = 'ended';
    state.message =
      state.winner === 'crew' ? 'The crew secured the station.' : 'The impostors took control.';
  }
  return state.winner;
}
