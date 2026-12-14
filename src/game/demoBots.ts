import { DEFAULT_COSMETICS } from './cosmetics';
import { PLAYER_COLORS } from './defaults';
import { DROPSHIP_MAP, getMapById, isWalkable, roomAt, type GameMap } from './map';
import type { CosmeticLoadout, Vec2 } from './types';
import type { GameHost } from '../net/gameHost';
import type { LobbyPlayer } from '../net/protocol';

const BOT_NAMES = ['Nova', 'Vex', 'Kael', 'Lira', 'Orin'];

const BOT_COSMETICS: CosmeticLoadout[] = [
  { ...DEFAULT_COSMETICS, hat: 'astronaut-cap', visor: 'shades', skin: 'security', pet: 'mini-bot', nameplate: 'command-deck' },
  { ...DEFAULT_COSMETICS, hat: 'leaf', visor: 'blush', skin: 'explorer-vest', pet: 'slime-blob', nameplate: 'botany-bay' },
  { ...DEFAULT_COSMETICS, hat: 'chef', visor: 'none', skin: 'med-coat', pet: 'none', nameplate: 'nebula-drift' },
  { ...DEFAULT_COSMETICS, hat: 'antenna', visor: 'cyber-visor', skin: 'mechanic', pet: 'ufo-drone', nameplate: 'cyber-grid' },
  { ...DEFAULT_COSMETICS, hat: 'explorer', visor: 'bandage', skin: 'hazmat', pet: 'astro-pup', nameplate: 'reactor-core' },
];

export function createDemoBots(excludeColor: string, count = 4): LobbyPlayer[] {
  const colors = PLAYER_COLORS.filter((c) => c !== excludeColor);
  return Array.from({ length: count }, (_, i) => ({
    id: `demo-bot-${i + 1}`,
    name: BOT_NAMES[i % BOT_NAMES.length]!,
    color: colors[i % colors.length]!,
    cosmetics: BOT_COSMETICS[i % BOT_COSMETICS.length],
    ready: true,
    host: false,
  }));
}

interface BotBrain {
  mapId: string;
  waypoints: Vec2[];
  seq: number;
  lastActionCheck: number;
  lobbyPauseUntil: number;
  spokeMeetingKey: string;
  votedMeetingKey: string;
  ghostChatAt: number;
  stuckTicks: number;
  lastPos: Vec2 | null;
}

function tileCenter(map: GameMap, tx: number, ty: number): Vec2 {
  return {
    x: (tx + 0.5) * map.tileSize,
    y: (ty + 0.5) * map.tileSize,
  };
}

function nearestWalkableTile(map: GameMap, px: number, py: number): { tx: number; ty: number } {
  const startTx = Math.max(0, Math.min(map.width - 1, Math.floor(px / map.tileSize)));
  const startTy = Math.max(0, Math.min(map.height - 1, Math.floor(py / map.tileSize)));
  const center = tileCenter(map, startTx, startTy);
  if (isWalkable(map, center.x, center.y)) return { tx: startTx, ty: startTy };

  for (let radius = 1; radius <= 4; radius += 1) {
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        const nx = startTx + dx;
        const ny = startTy + dy;
        if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
        const pt = tileCenter(map, nx, ny);
        if (isWalkable(map, pt.x, pt.y)) return { tx: nx, ty: ny };
      }
    }
  }
  return { tx: Math.floor(map.emergencyButton.x), ty: Math.floor(map.emergencyButton.y) };
}

function findTilePath(map: GameMap, from: Vec2, to: Vec2): Vec2[] {
  const start = nearestWalkableTile(map, from.x, from.y);
  const goal = nearestWalkableTile(map, to.x, to.y);
  if (start.tx === goal.tx && start.ty === goal.ty) return [to];

  const width = map.width;
  const height = map.height;
  const total = width * height;
  const visited = new Uint8Array(total);
  const parent = new Int32Array(total).fill(-1);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const startIdx = start.ty * width + start.tx;
  const goalIdx = goal.ty * width + goal.tx;
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;

  let found = false;
  while (head < tail) {
    const cur = queue[head++]!;
    if (cur === goalIdx) {
      found = true;
      break;
    }
    const cx = cur % width;
    const cy = Math.floor(cur / width);
    for (const [ox, oy] of dirs) {
      const nx = cx + ox;
      const ny = cy + oy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const nIdx = ny * width + nx;
      if (visited[nIdx]) continue;
      const center = tileCenter(map, nx, ny);
      if (!isWalkable(map, center.x, center.y)) continue;
      visited[nIdx] = 1;
      parent[nIdx] = cur;
      queue[tail++] = nIdx;
    }
  }

  if (!found) return [to];

  const tileCoords: Array<{ tx: number; ty: number }> = [];
  let cursor = goalIdx;
  while (cursor !== -1 && cursor !== startIdx) {
    tileCoords.push({ tx: cursor % width, ty: Math.floor(cursor / width) });
    cursor = parent[cursor]!;
  }
  tileCoords.reverse();

  const waypoints: Vec2[] = [];
  let prevDx = 0;
  let prevDy = 0;
  let prevTx = start.tx;
  let prevTy = start.ty;
  for (let i = 0; i < tileCoords.length; i += 1) {
    const cur = tileCoords[i]!;
    const dx = cur.tx - prevTx;
    const dy = cur.ty - prevTy;
    if (i > 0 && (dx !== prevDx || dy !== prevDy)) {
      waypoints.push(tileCenter(map, prevTx, prevTy));
    }
    prevDx = dx;
    prevDy = dy;
    prevTx = cur.tx;
    prevTy = cur.ty;
  }
  waypoints.push(to);
  return waypoints;
}

export class DemoBotController {
  private readonly brains = new Map<string, BotBrain>();
  private timer: number | undefined;
  private lastSabotageTrigger = 0;

  constructor(
    private readonly host: GameHost,
    private readonly humanId: string,
  ) {}

  start(): void {
    this.stop();
    this.lastSabotageTrigger = Date.now();
    this.timer = window.setInterval(() => this.step(Date.now()), 220);
  }

  stop(): void {
    if (this.timer !== undefined) window.clearInterval(this.timer);
    this.timer = undefined;
    this.brains.clear();
  }

  private randomWalkPoint(map: GameMap): Vec2 {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const room = map.rooms[Math.floor(Math.random() * map.rooms.length)]!;
      const candidate = {
        x: (room.x + 1.5 + Math.random() * Math.max(1, room.w - 3)) * map.tileSize,
        y: (room.y + 1.5 + Math.random() * Math.max(1, room.h - 3)) * map.tileSize,
      };
      if (isWalkable(map, candidate.x, candidate.y)) return candidate;
    }
    return {
      x: map.emergencyButton.x * map.tileSize,
      y: map.emergencyButton.y * map.tileSize,
    };
  }

  private ensureBrain(map: GameMap, botId: string, currentPos: Vec2, now: number): BotBrain {
    let brain = this.brains.get(botId);
    if (!brain || brain.mapId !== map.id) {
      brain = {
        mapId: map.id,
        waypoints: findTilePath(map, currentPos, this.randomWalkPoint(map)),
        seq: brain?.seq ?? 0,
        lastActionCheck: now,
        lobbyPauseUntil: now + Math.floor(Math.random() * 1400),
        spokeMeetingKey: '',
        votedMeetingKey: '',
        ghostChatAt: 0,
        stuckTicks: 0,
        lastPos: null,
      };
      this.brains.set(botId, brain);
    }
    return brain;
  }

  private pickNextGoal(
    map: GameMap,
    bot: { role: string; assignedTasks: string[]; completedTasks: string[]; position: Vec2 },
  ): Vec2[] {
    if (bot.role === 'crew' && Math.random() < 0.6 && map.tasks.length > 0) {
      const nextTaskId = bot.assignedTasks.find((id) => !bot.completedTasks.includes(id));
      const nextTask = map.tasks.find((t) => t.id === nextTaskId);
      if (nextTask) {
        return findTilePath(map, bot.position, {
          x: nextTask.x * map.tileSize,
          y: nextTask.y * map.tileSize,
        });
      }
    }
    return findTilePath(map, bot.position, this.randomWalkPoint(map));
  }

  private step(now: number): void {
    const state = this.host.getState();
    if (!state || state.phase === 'ended') return;

    const map =
      state.phase === 'lobby'
        ? DROPSHIP_MAP
        : getMapById(state.settings?.mapId ?? state.mapId);
    const bots = Object.values(state.players).filter((p) => p.id !== this.humanId);

    if (state.phase === 'lobby') {
      for (const bot of bots) {
        const brain = this.ensureBrain(map, bot.id, bot.position, now);
        if (now < brain.lobbyPauseUntil) {
          brain.seq += 1;
          this.host.receive(bot.id, { type: 'input', dx: 0, dy: 0, seq: brain.seq }, now);
          continue;
        }
        while (
          brain.waypoints.length > 0 &&
          Math.hypot(brain.waypoints[0]!.x - bot.position.x, brain.waypoints[0]!.y - bot.position.y) <
            18
        ) {
          brain.waypoints.shift();
        }
        if (brain.waypoints.length === 0) {
          brain.lobbyPauseUntil = now + 900 + Math.floor(Math.random() * 1900);
          brain.waypoints = findTilePath(map, bot.position, this.randomWalkPoint(map));
          brain.seq += 1;
          this.host.receive(bot.id, { type: 'input', dx: 0, dy: 0, seq: brain.seq }, now);
          continue;
        }
        const nextPoint = brain.waypoints[0]!;
        const dx = nextPoint.x - bot.position.x;
        const dy = nextPoint.y - bot.position.y;
        const dist = Math.hypot(dx, dy) || 1;
        brain.seq += 1;
        this.host.receive(
          bot.id,
          { type: 'input', dx: (dx / dist) * 0.72, dy: (dy / dist) * 0.72, seq: brain.seq },
          now,
        );
      }
      return;
    }

    if (state.phase === 'meeting' && state.meeting) {
      const meetingKey = `${state.meeting.kind}:${state.meeting.reporter}:${state.meeting.phase}`;
      for (const bot of bots) {
        const brain = this.ensureBrain(map, bot.id, bot.position, now);
        if (state.meeting.phase === 'discussion' && brain.spokeMeetingKey !== meetingKey) {
          brain.spokeMeetingKey = meetingKey;
          if (bot.alive && Math.random() < 0.65) {
            const roomName = roomAt(map, bot.position)?.name ?? 'the corridor';
            const lines = [
              `I was near ${roomName} doing systems checks.`,
              `Has anyone checked ${map.rooms[1]?.name ?? 'MedBay'} recently?`,
              `Everything looked clear around ${roomName}.`,
              `Let's compare where everyone was before voting.`,
            ];
            this.host.receive(
              bot.id,
              {
                type: 'chat',
                text: lines[Math.floor(Math.random() * lines.length)]!,
              },
              now,
            );
          }
        }
        if (
          state.meeting.phase === 'voting' &&
          bot.alive &&
          brain.votedMeetingKey !== meetingKey &&
          !Object.prototype.hasOwnProperty.call(state.meeting.votes, bot.id)
        ) {
          brain.votedMeetingKey = meetingKey;
          const alive = Object.values(state.players)
            .filter((p) => p.alive && p.id !== bot.id)
            .map((p) => p.id);
          const pick =
            Math.random() < 0.65 || alive.length === 0
              ? 'skip'
              : alive[Math.floor(Math.random() * alive.length)]!;
          this.host.receive(bot.id, { type: 'action', action: 'vote', vote: pick }, now);
        }
      }
      return;
    }

    if (state.phase !== 'playing') return;

    for (const bot of bots) {
      const brain = this.ensureBrain(map, bot.id, bot.position, now);

      if (!bot.alive) {
        const currentTarget = brain.waypoints[0] ?? this.randomWalkPoint(map);
        const dist = Math.hypot(currentTarget.x - bot.position.x, currentTarget.y - bot.position.y);
        if (dist < 28 || brain.waypoints.length === 0) {
          brain.waypoints = [this.randomWalkPoint(map)];
        }
        const target = brain.waypoints[0]!;
        const dx = target.x - bot.position.x;
        const dy = target.y - bot.position.y;
        const mag = Math.hypot(dx, dy) || 1;
        brain.seq += 1;
        this.host.receive(
          bot.id,
          { type: 'input', dx: dx / mag, dy: dy / mag, seq: brain.seq },
          now,
        );
        continue;
      }

      if (bot.ventId !== null) continue;

      if (brain.lastPos) {
        const moved = Math.hypot(bot.position.x - brain.lastPos.x, bot.position.y - brain.lastPos.y);
        if (moved < 2) brain.stuckTicks += 1;
        else brain.stuckTicks = 0;
      }
      brain.lastPos = { ...bot.position };

      if (brain.stuckTicks >= 6) {
        brain.stuckTicks = 0;
        brain.waypoints = this.pickNextGoal(map, bot);
      }

      while (
        brain.waypoints.length > 0 &&
        Math.hypot(brain.waypoints[0]!.x - bot.position.x, brain.waypoints[0]!.y - bot.position.y) <
          18
      ) {
        brain.waypoints.shift();
      }

      if (brain.waypoints.length === 0) {
        if (bot.role === 'crew') {
          const nearTask = map.tasks.find(
            (t) =>
              bot.assignedTasks.includes(t.id) &&
              !bot.completedTasks.includes(t.id) &&
              Math.hypot(
                bot.position.x - t.x * map.tileSize,
                bot.position.y - t.y * map.tileSize,
              ) <= 60,
          );
          if (nearTask) {
            this.host.receive(bot.id, { type: 'action', action: 'task', taskId: nearTask.id }, now);
          }
        }
        brain.waypoints = this.pickNextGoal(map, bot);
      }

      const nextPoint = brain.waypoints[0] ?? bot.position;
      const dx = nextPoint.x - bot.position.x;
      const dy = nextPoint.y - bot.position.y;
      const dist = Math.hypot(dx, dy) || 1;
      let moveDx = dx / dist;
      let moveDy = dy / dist;

      const probeX = bot.position.x + moveDx * 18;
      const probeY = bot.position.y + moveDy * 18;
      if (!isWalkable(map, probeX, probeY)) {
        if (isWalkable(map, probeX, bot.position.y)) {
          moveDy = 0;
        } else if (isWalkable(map, bot.position.x, probeY)) {
          moveDx = 0;
        } else {
          brain.waypoints = this.pickNextGoal(map, bot);
          moveDx = 0;
          moveDy = 0;
        }
      }

      brain.seq += 1;
      this.host.receive(bot.id, { type: 'input', dx: moveDx, dy: moveDy, seq: brain.seq }, now);

      if (bot.role === 'impostor' && now - brain.lastActionCheck > 4_000) {
        brain.lastActionCheck = now;
        if (!state.sabotageActive && now - this.lastSabotageTrigger > 22_000 && Math.random() < 0.45) {
          this.lastSabotageTrigger = now;
          this.host.receive(bot.id, { type: 'action', action: 'sabotage' }, now);
        } else {
          const botVictim = Object.values(state.players).find(
            (other) =>
              other.id !== bot.id &&
              other.id !== this.humanId &&
              other.alive &&
              other.role === 'crew' &&
              Math.hypot(other.position.x - bot.position.x, other.position.y - bot.position.y) <= 48,
          );
          if (botVictim) {
            this.host.receive(
              bot.id,
              { type: 'action', action: 'kill', target: botVictim.id },
              now,
            );
          }
        }
      }
    }
  }
}
