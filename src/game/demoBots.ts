import { PLAYER_COLORS } from './defaults';
import { isWalkable, roomAt, STATION_MAP } from './map';
import type { Vec2 } from './types';
import type { GameHost } from '../net/gameHost';
import type { LobbyPlayer } from '../net/protocol';

const BOT_NAMES = ['Nova', 'Vex', 'Kael', 'Lira', 'Orin'];

export function createDemoBots(excludeColor: string, count = 4): LobbyPlayer[] {
  const colors = PLAYER_COLORS.filter((c) => c !== excludeColor);
  return Array.from({ length: count }, (_, i) => ({
    id: `demo-bot-${i + 1}`,
    name: BOT_NAMES[i % BOT_NAMES.length]!,
    color: colors[i % colors.length]!,
    ready: true,
    host: false,
  }));
}

interface BotBrain {
  waypoints: Vec2[];
  seq: number;
  lastActionCheck: number;
  spokeMeetingKey: string;
  votedMeetingKey: string;
  ghostChatAt: number;
  stuckTicks: number;
  lastPos: Vec2 | null;
}

function tileCenter(tx: number, ty: number): Vec2 {
  return {
    x: (tx + 0.5) * STATION_MAP.tileSize,
    y: (ty + 0.5) * STATION_MAP.tileSize,
  };
}

function nearestWalkableTile(px: number, py: number): { tx: number; ty: number } {
  const startTx = Math.max(0, Math.min(STATION_MAP.width - 1, Math.floor(px / STATION_MAP.tileSize)));
  const startTy = Math.max(
    0,
    Math.min(STATION_MAP.height - 1, Math.floor(py / STATION_MAP.tileSize)),
  );
  const center = tileCenter(startTx, startTy);
  if (isWalkable(STATION_MAP, center.x, center.y)) return { tx: startTx, ty: startTy };

  for (let radius = 1; radius <= 4; radius += 1) {
    for (let dy = -radius; dy <= radius; dy += 1) {
      for (let dx = -radius; dx <= radius; dx += 1) {
        const nx = startTx + dx;
        const ny = startTy + dy;
        if (nx < 0 || ny < 0 || nx >= STATION_MAP.width || ny >= STATION_MAP.height) continue;
        const pt = tileCenter(nx, ny);
        if (isWalkable(STATION_MAP, pt.x, pt.y)) return { tx: nx, ty: ny };
      }
    }
  }
  return { tx: Math.floor(STATION_MAP.emergencyButton.x), ty: Math.floor(STATION_MAP.emergencyButton.y) };
}

function findTilePath(from: Vec2, to: Vec2): Vec2[] {
  const start = nearestWalkableTile(from.x, from.y);
  const goal = nearestWalkableTile(to.x, to.y);
  if (start.tx === goal.tx && start.ty === goal.ty) return [to];

  const width = STATION_MAP.width;
  const height = STATION_MAP.height;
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
      const center = tileCenter(nx, ny);
      if (!isWalkable(STATION_MAP, center.x, center.y)) continue;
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

  // Keep only direction-change corner waypoints + final destination for smooth motion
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
      waypoints.push(tileCenter(prevTx, prevTy));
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

  private randomWalkPoint(): Vec2 {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const room = STATION_MAP.rooms[Math.floor(Math.random() * STATION_MAP.rooms.length)]!;
      const candidate = {
        x: (room.x + 1.5 + Math.random() * Math.max(1, room.w - 3)) * STATION_MAP.tileSize,
        y: (room.y + 1.5 + Math.random() * Math.max(1, room.h - 3)) * STATION_MAP.tileSize,
      };
      if (isWalkable(STATION_MAP, candidate.x, candidate.y)) return candidate;
    }
    return {
      x: STATION_MAP.emergencyButton.x * STATION_MAP.tileSize,
      y: STATION_MAP.emergencyButton.y * STATION_MAP.tileSize,
    };
  }

  private ensureBrain(botId: string, currentPos: Vec2, now: number): BotBrain {
    let brain = this.brains.get(botId);
    if (!brain) {
      brain = {
        waypoints: findTilePath(currentPos, this.randomWalkPoint()),
        seq: 0,
        lastActionCheck: now,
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

  private pickNextGoal(bot: { role: string; assignedTasks: string[]; completedTasks: string[]; position: Vec2 }): Vec2[] {
    if (bot.role === 'crew' && Math.random() < 0.6) {
      const nextTaskId = bot.assignedTasks.find((id) => !bot.completedTasks.includes(id));
      const nextTask = STATION_MAP.tasks.find((t) => t.id === nextTaskId);
      if (nextTask) {
        return findTilePath(bot.position, {
          x: nextTask.x * STATION_MAP.tileSize,
          y: nextTask.y * STATION_MAP.tileSize,
        });
      }
    }
    return findTilePath(bot.position, this.randomWalkPoint());
  }

  private step(now: number): void {
    const state = this.host.getState();
    if (!state || state.phase === 'ended') return;

    const bots = Object.values(state.players).filter((p) => p.id !== this.humanId);

    if (state.phase === 'meeting' && state.meeting) {
      const meetingKey = `${state.meeting.kind}:${state.meeting.reporter}:${state.meeting.phase}`;
      for (const bot of bots) {
        const brain = this.ensureBrain(bot.id, bot.position, now);
        if (state.meeting.phase === 'discussion' && brain.spokeMeetingKey !== meetingKey) {
          brain.spokeMeetingKey = meetingKey;
          if (bot.alive && Math.random() < 0.65) {
            const roomName = roomAt(STATION_MAP, bot.position)?.name ?? 'the corridor';
            const lines = [
              `I was near ${roomName} doing systems checks.`,
              `Has anyone checked MedBay or Electrical recently?`,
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
      const brain = this.ensureBrain(bot.id, bot.position, now);

      if (!bot.alive) {
        const currentTarget = brain.waypoints[0] ?? this.randomWalkPoint();
        const dist = Math.hypot(currentTarget.x - bot.position.x, currentTarget.y - bot.position.y);
        if (dist < 28 || brain.waypoints.length === 0) {
          brain.waypoints = [this.randomWalkPoint()];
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
        if (now - brain.ghostChatAt > 25_000 && Math.random() < 0.08) {
          brain.ghostChatAt = now;
          this.host.receive(
            bot.id,
            { type: 'chat', text: 'Watching The Skeld from ghost comms…' },
            now,
          );
        }
        continue;
      }

      // Skip movement steering while vented
      if (bot.ventId !== null) continue;

      if (brain.lastPos) {
        const moved = Math.hypot(bot.position.x - brain.lastPos.x, bot.position.y - brain.lastPos.y);
        if (moved < 2) brain.stuckTicks += 1;
        else brain.stuckTicks = 0;
      }
      brain.lastPos = { ...bot.position };

      if (brain.stuckTicks >= 6) {
        brain.stuckTicks = 0;
        brain.waypoints = this.pickNextGoal(bot);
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
          const nearTask = STATION_MAP.tasks.find(
            (t) =>
              bot.assignedTasks.includes(t.id) &&
              !bot.completedTasks.includes(t.id) &&
              Math.hypot(
                bot.position.x - t.x * STATION_MAP.tileSize,
                bot.position.y - t.y * STATION_MAP.tileSize,
              ) <= 60,
          );
          if (nearTask) {
            this.host.receive(bot.id, { type: 'action', action: 'task', taskId: nearTask.id }, now);
          }
        }
        brain.waypoints = this.pickNextGoal(bot);
      }

      const nextPoint = brain.waypoints[0] ?? bot.position;
      const dx = nextPoint.x - bot.position.x;
      const dy = nextPoint.y - bot.position.y;
      const dist = Math.hypot(dx, dy) || 1;
      let moveDx = dx / dist;
      let moveDy = dy / dist;

      const probeX = bot.position.x + moveDx * 18;
      const probeY = bot.position.y + moveDy * 18;
      if (!isWalkable(STATION_MAP, probeX, probeY)) {
        if (isWalkable(STATION_MAP, probeX, bot.position.y)) {
          moveDy = 0;
        } else if (isWalkable(STATION_MAP, bot.position.x, probeY)) {
          moveDx = 0;
        } else {
          brain.waypoints = this.pickNextGoal(bot);
          moveDx = 0;
          moveDy = 0;
        }
      }

      brain.seq += 1;
      this.host.receive(bot.id, { type: 'input', dx: moveDx, dy: moveDy, seq: brain.seq }, now);

      // Impostor bot triggers occasional lights sabotage or kills another bot so solo player can test Restore & Report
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
