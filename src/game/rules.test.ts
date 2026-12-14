import { describe, expect, it } from 'vitest';
import {
  allAliveVoted,
  attemptKill,
  assignRoles,
  castVote,
  castVotes,
  checkWinner,
  completeTask,
  computeAdminRoomCounts,
  computeCameraFeeds,
  createGameState,
  CRITICAL_SABOTAGE_MS,
  enterVent,
  exitVent,
  expireVents,
  movePlayer,
  nearAdminTable,
  nearSecurityTerminal,
  resolveMeetingVotes,
  resolveSabotage,
  resumeFromMeeting,
  startMeeting,
  tickCriticalSabotage,
  travelVent,
  triggerSabotage,
  visiblePlayerIds,
} from './rules';
import { DEFAULT_SETTINGS, PLAYER_COLORS } from './defaults';
import { createDemoBots } from './demoBots';
import { getSabotageStation, isTileWalkable, isWalkable, lineVisible, STATION_MAP } from './map';
import type { PlayerState } from './types';

const roster = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase(), color: '#f06b55' }));
const roles = (random: () => number) => assignRoles(roster, 1, random).map(({ role }) => role);

describe('14-room Skeld station map and role assignment', () => {
  it('contains all 14 Skeld rooms, spaceship hull, thrusters, tasks, and vents', () => {
    expect(STATION_MAP.rooms).toHaveLength(14);
    expect(STATION_MAP.tasks).toHaveLength(14);
    expect(STATION_MAP.vents).toHaveLength(14);
    expect(STATION_MAP.hullPolygon?.length).toBeGreaterThanOrEqual(12);
    expect(STATION_MAP.thrusters?.length).toBe(3);

    for (const task of STATION_MAP.tasks) {
      expect(
        isWalkable(STATION_MAP, task.x * STATION_MAP.tileSize, task.y * STATION_MAP.tileSize),
      ).toBe(true);
    }
    for (const vent of STATION_MAP.vents) {
      expect(
        isWalkable(STATION_MAP, vent.x * STATION_MAP.tileSize, vent.y * STATION_MAP.tileSize),
      ).toBe(true);
      expect(vent.links.length).toBeGreaterThan(0);
    }

    expect(STATION_MAP.tasks.find((task) => task.id === 'medbay-scan')?.type).toBe('scan');
    expect(STATION_MAP.tasks.find((task) => task.id === 'upper-engine-align')?.type).toBe('engine');
    expect(STATION_MAP.tasks.find((task) => task.id === 'lower-engine-wires')?.type).toBe('engine');
    expect(STATION_MAP.tasks.find((task) => task.id === 'cafeteria-wires')?.type).toBe('chute');
    expect(STATION_MAP.tasks.find((task) => task.id === 'weapons-calibrate')?.type).toBe('asteroids');
    expect(STATION_MAP.tasks.find((task) => task.id === 'shields-wires')?.type).toBe('shields');
    expect(STATION_MAP.tasks.find((task) => task.id === 'navigation-download')?.type).toBe('chart');
    expect(STATION_MAP.tasks.find((task) => task.id === 'o2-sequence')?.type).toBe('o2filter');
    expect(STATION_MAP.cameras).toHaveLength(4);
    expect(STATION_MAP.securityTerminal?.room).toBe('security');
    expect(STATION_MAP.adminTable?.room).toBe('admin');
  });

  it('assigns paired tasks together and matches tasksTotal to assigned crew tasks', () => {
    for (let seed = 0; seed < 10; seed += 1) {
      let s = seed + 1;
      const seededRandom = () => {
        s = (s * 48271) % 2147483647;
        return s / 2147483647;
      };
      const state = createGameState(
        'a',
        roster,
        { ...DEFAULT_SETTINGS, taskCount: 6 },
        seededRandom,
        { a: 'impostor', b: 'crew', c: 'crew', d: 'crew' },
      );
      const crew = Object.values(state.players).filter((p) => p.role === 'crew');
      const expectedTotal = crew.reduce((sum, p) => sum + p.assignedTasks.length, 0);
      expect(state.tasksTotal).toBe(expectedTotal);
      for (const member of crew) {
        const hasUpper = member.assignedTasks.includes('upper-engine-align');
        const hasLower = member.assignedTasks.includes('lower-engine-wires');
        expect(hasUpper).toBe(hasLower);
        const hasSec = member.assignedTasks.includes('security-download');
        const hasComms = member.assignedTasks.includes('comms-download');
        expect(hasSec).toBe(hasComms);
      }
    }
  });

  it('assigns the requested number of impostors deterministically and respects forced roles', () => {
    expect(roles(() => 0).filter((role) => role === 'impostor')).toHaveLength(1);
    expect(roles(() => 0)).toEqual(roles(() => 0));
    expect(() => assignRoles(roster.slice(0, 1), 1)).toThrow(RangeError);

    const forced = createGameState('a', roster, DEFAULT_SETTINGS, () => 0.2, {
      a: 'impostor',
      b: 'crew',
      c: 'crew',
      d: 'crew',
    });
    expect(forced.players.a?.role).toBe('impostor');
    expect(forced.players.b?.role).toBe('crew');
    expect(forced.players.a?.assignedTasks).toHaveLength(0);
    expect(forced.players.b?.assignedTasks.length).toBeGreaterThan(0);
  });

  it('creates solo demo bots with unique colors excluding the player color', () => {
    const humanColor = PLAYER_COLORS[0]!;
    const bots = createDemoBots(humanColor, 4);
    expect(bots).toHaveLength(4);
    expect(bots.every((bot) => bot.color !== humanColor)).toBe(true);
    expect(new Set(bots.map((bot) => bot.color)).size).toBe(4);
  });
});

describe('authoritative movement, kill, and timed two-step vent rules', () => {
  const state = createGameState('a', roster, DEFAULT_SETTINGS, () => 0.1);
  const forcedPlayers = Object.values(state.players) as PlayerState[];
  forcedPlayers[0]!.role = 'impostor';
  forcedPlayers[1]!.role = 'crew';
  forcedPlayers[0]!.position = { x: 336, y: 288 };
  forcedPlayers[1]!.position = { x: 356, y: 288 };

  it('rejects movement beyond speed, through walls, and through room obstacle hitboxes', () => {
    const tile = STATION_MAP.tileSize;
    expect(movePlayer(state, 'a', { x: 900, y: 288 }, 100, 1_000)).toBe(false);
    expect(movePlayer(state, 'a', { x: 341, y: 288 }, 100, 1_000)).toBe(true);
    expect(movePlayer(state, 'a', { x: 346, y: 450 }, 100, 1_100)).toBe(false);
    expect(isWalkable(STATION_MAP, 400, 560)).toBe(false);
    // Cafeteria emergency table & Electrical generator are solid obstacles
    expect(isWalkable(STATION_MAP, 36 * tile, 9.5 * tile)).toBe(false);
    expect(isWalkable(STATION_MAP, 25.5 * tile, 29.5 * tile)).toBe(false);
    // MedBay scan pad and vents remain smoothly walkable
    const scanTask = STATION_MAP.tasks.find((t) => t.id === 'medbay-scan')!;
    expect(isWalkable(STATION_MAP, scanTask.x * tile, scanTask.y * tile)).toBe(true);
    // Cafeteria north wall starts at y=4 tiles (128px); character sprite requires 15px clearance
    expect(isWalkable(STATION_MAP, 33.8 * STATION_MAP.tileSize, 4 * STATION_MAP.tileSize + 6)).toBe(
      false,
    );
    expect(isWalkable(STATION_MAP, 33.8 * STATION_MAP.tileSize, 4 * STATION_MAP.tileSize + 18)).toBe(
      true,
    );
  });

  it('keeps all spawns, doorways, tasks, vents, and stations reachable without blocking walkways', () => {
    const tile = STATION_MAP.tileSize;
    for (const spawn of STATION_MAP.cafeteriaSpawns) {
      expect(isWalkable(STATION_MAP, spawn.x * tile, spawn.y * tile)).toBe(true);
    }

    const w = STATION_MAP.width;
    const h = STATION_MAP.height;
    const startTx = Math.floor(STATION_MAP.cafeteriaSpawns[0]!.x);
    const startTy = Math.floor(STATION_MAP.cafeteriaSpawns[0]!.y);
    const visited = new Uint8Array(w * h);
    const queue: number[] = [startTy * w + startTx];
    visited[startTy * w + startTx] = 1;

    for (let head = 0; head < queue.length; head += 1) {
      const idx = queue[head]!;
      const cx = idx % w;
      const cy = Math.floor(idx / w);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (visited[nIdx]) continue;
        if (!isWalkable(STATION_MAP, (nx + 0.5) * tile, (ny + 0.5) * tile)) continue;
        visited[nIdx] = 1;
        queue.push(nIdx);
      }
    }

    const canReachNear = (ptX: number, ptY: number) => {
      const baseTx = Math.floor(ptX);
      const baseTy = Math.floor(ptY);
      for (let oy = -2; oy <= 2; oy += 1) {
        for (let ox = -2; ox <= 2; ox += 1) {
          const tx = baseTx + ox;
          const ty = baseTy + oy;
          if (tx >= 0 && ty >= 0 && tx < w && ty < h && visited[ty * w + tx] === 1) return true;
        }
      }
      return false;
    };

    for (const room of STATION_MAP.rooms) {
      expect(
        visited.some((_, idx) => {
          if (visited[idx] !== 1) return false;
          const tx = idx % w;
          const ty = Math.floor(idx / w);
          return tx >= room.x && tx < room.x + room.w && ty >= room.y && ty < room.y + room.h;
        }),
      ).toBe(true);
    }
    for (const task of STATION_MAP.tasks) {
      expect(canReachNear(task.x, task.y)).toBe(true);
    }
    for (const vent of STATION_MAP.vents) {
      expect(canReachNear(vent.x, vent.y)).toBe(true);
    }
    expect(canReachNear(STATION_MAP.powerSwitch.x, STATION_MAP.powerSwitch.y)).toBe(true);
    expect(canReachNear(STATION_MAP.securityTerminal!.x, STATION_MAP.securityTerminal!.y)).toBe(
      true,
    );
    expect(canReachNear(STATION_MAP.adminTable!.x, STATION_MAP.adminTable!.y)).toBe(true);
  });

  it('blocks line-of-sight on tall dividers while keeping tables see-through', () => {
    const tile = STATION_MAP.tileSize;
    expect(
      lineVisible(
        STATION_MAP,
        { x: 25.5 * tile, y: 31.8 * tile },
        { x: 25.5 * tile, y: 27.2 * tile },
      ),
    ).toBe(false);
    expect(
      lineVisible(
        STATION_MAP,
        { x: 36.0 * tile, y: 31.2 * tile },
        { x: 36.0 * tile, y: 35.8 * tile },
      ),
    ).toBe(false);
    expect(
      lineVisible(
        STATION_MAP,
        { x: 33.4 * tile, y: 9.5 * tile },
        { x: 38.6 * tile, y: 9.5 * tile },
      ),
    ).toBe(true);
    expect(
      lineVisible(
        STATION_MAP,
        { x: 41.4 * tile, y: 22.5 * tile },
        { x: 45.2 * tile, y: 22.5 * tile },
      ),
    ).toBe(true);
  });

  it('requires range and cooldown and creates a body on a valid kill', () => {
    forcedPlayers[0]!.position = { x: 336, y: 288 };
    forcedPlayers[1]!.position = { x: 356, y: 288 };
    expect(attemptKill(state, 'a', 'b', 500)).toBe(false);
    expect(attemptKill(state, 'a', 'b', 25_000)).toBe(true);
    expect(forcedPlayers[1]!.alive).toBe(false);
    expect(state.bodies).toHaveLength(1);
    expect(attemptKill(state, 'a', 'c', 26_000)).toBe(false);
  });

  it('enforces two-step timed venting, hides vented players, blocks actions, and auto-expires', () => {
    const ventState = createGameState(
      'a',
      roster,
      { ...DEFAULT_SETTINGS, ventSeconds: 20 },
      () => 0.1,
      { a: 'impostor', b: 'crew', c: 'crew', d: 'crew' },
    );
    const impostor = ventState.players.a!;
    const crewObserver = ventState.players.b!;
    const sourceVent = STATION_MAP.vents[0]!;
    const linkedId = sourceVent.links[0]!;
    const ventPos = {
      x: sourceVent.x * STATION_MAP.tileSize,
      y: sourceVent.y * STATION_MAP.tileSize,
    };
    impostor.position = { ...ventPos };
    crewObserver.position = { x: ventPos.x + 16, y: ventPos.y };

    // Cannot jump between vents before entering one
    expect(travelVent(ventState, impostor.id, linkedId, 5_000)).toBe(false);

    // Crewmates cannot enter vents
    crewObserver.position = { ...ventPos };
    expect(enterVent(ventState, crewObserver.id, 5_000)).toBe(false);

    // Impostor enters vent -> timer starts, hidden from nearby crew, cannot move/kill/start meeting
    expect(enterVent(ventState, impostor.id, 5_000)).toBe(true);
    expect(impostor.ventId).toBe(sourceVent.id);
    expect(impostor.ventExpiresAt).toBe(25_000);
    expect(visiblePlayerIds(ventState, crewObserver.id)).not.toContain(impostor.id);
    expect(movePlayer(ventState, impostor.id, { x: ventPos.x + 2, y: ventPos.y }, 100, 5_100)).toBe(
      false,
    );
    expect(attemptKill(ventState, impostor.id, crewObserver.id, 30_000)).toBe(false);
    expect(startMeeting(ventState, impostor.id, 'emergency', 5_200)).toBe(false);

    // Can hop to linked vent without resetting ventExpiresAt, cannot hop to self or unlinked vent
    expect(travelVent(ventState, impostor.id, sourceVent.id, 6_000)).toBe(false);
    expect(travelVent(ventState, impostor.id, linkedId, 6_000)).toBe(true);
    expect(impostor.ventId).toBe(linkedId);
    expect(impostor.ventExpiresAt).toBe(25_000);

    // Manual exit restores visibility & movement
    expect(exitVent(ventState, impostor.id, 7_000)).toBe(true);
    expect(impostor.ventId).toBeNull();
    expect(impostor.ventExpiresAt).toBe(0);

    // Auto-expiry forces exit after configured ventSeconds
    expect(enterVent(ventState, impostor.id, 10_000)).toBe(true);
    expect(expireVents(ventState, 29_999)).toBe(false);
    expect(impostor.ventId).not.toBeNull();
    expect(expireVents(ventState, 30_000)).toBe(true);
    expect(impostor.ventId).toBeNull();
    expect(impostor.ventExpiresAt).toBe(0);
  });
});

describe('meeting votes, continuation, and win conditions', () => {
  it('handles skip and tied votes without ejecting anyone', () => {
    expect(castVotes({ a: 'b', b: 'skip', c: 'b' }, ['a', 'b', 'c'])).toBe('b');
    expect(castVotes({ a: 'b', b: 'skip' }, ['a', 'b'])).toBeNull();
    expect(castVotes({ a: 'b', b: 'a' }, ['a', 'b'])).toBeNull();
  });

  it('checks parity and task-completion victories', () => {
    const state = createGameState(
      'a',
      roster,
      { ...DEFAULT_SETTINGS, impostors: 2, taskCount: 1 },
      () => 0.1,
    );
    expect(checkWinner(state)).toBe('impostor');
    for (const player of Object.values(state.players)) player.role = 'crew';
    state.players[Object.keys(state.players)[0]!]!.alive = false;
    expect(checkWinner(state)).toBe('crew');
    state.phase = 'playing';
    state.winner = null;
    const taskState = createGameState(
      'a',
      roster,
      { ...DEFAULT_SETTINGS, taskCount: 1 },
      () => 0.1,
    );
    for (const player of Object.values(taskState.players))
      if (player.role === 'impostor') player.alive = false;
    taskState.completedTasks = Array(taskState.tasksTotal).fill('complete');
    expect(checkWinner(taskState)).toBe('crew');
  });

  it('requires Cafeteria table proximity for emergency meetings and resumes cleanly after skip', () => {
    const state = createGameState('a', roster, DEFAULT_SETTINGS, () => 0.1);
    const crew = Object.values(state.players).find((player) => player.role === 'crew')!;
    const farTask = STATION_MAP.tasks.find((candidate) => candidate.room === 'weapons')!;
    crew.position = { x: farTask.x * STATION_MAP.tileSize, y: farTask.y * STATION_MAP.tileSize };
    expect(startMeeting(state, crew.id, 'emergency', 100)).toBe(false);

    crew.position = {
      x: 34.0 * STATION_MAP.tileSize,
      y: STATION_MAP.emergencyButton.y * STATION_MAP.tileSize,
    };
    state.sabotageActive = true;
    expect(startMeeting(state, crew.id, 'emergency', 100)).toBe(false);

    state.sabotageActive = false;
    expect(startMeeting(state, crew.id, 'emergency', 100)).toBe(true);
    state.meeting!.phase = 'voting';
    const deadCrew = Object.values(state.players).find((player) => player.id !== crew.id && player.role === 'crew')!;
    deadCrew.alive = false;
    expect(castVote(state, deadCrew.id, 'skip')).toBe(false);
    expect(state.meeting!.votes[deadCrew.id]).toBeUndefined();
    for (const player of Object.values(state.players)) {
      if (player.alive) expect(castVote(state, player.id, 'skip')).toBe(true);
    }
    expect(allAliveVoted(state)).toBe(true);

    resolveMeetingVotes(state, 10_000);
    expect(state.meeting?.phase).toBe('reveal');
    expect(state.meeting?.outcome).toBe('skipped');
    expect(state.winner).toBeNull();

    resumeFromMeeting(state, 15_000);
    expect(state.phase).toBe('playing');
    expect(state.meeting).toBeNull();
    expect(state.bodies).toHaveLength(0);
  });

  it('requires an assigned task at its station', () => {
    const state = createGameState('a', roster, DEFAULT_SETTINGS, () => 0.1);
    const crew = Object.values(state.players).find((player) => player.role === 'crew')!;
    const taskId = crew.assignedTasks[0]!;
    expect(completeTask(state, crew.id, taskId)).toBe(false);
    const task = STATION_MAP.tasks.find((candidate) => candidate.id === taskId)!;
    crew.position = { x: task.x * STATION_MAP.tileSize, y: task.y * STATION_MAP.tileSize };
    expect(completeTask(state, crew.id, taskId)).toBe(true);
    expect(completeTask(state, crew.id, taskId)).toBe(false);
  });

  it('tracks Admin room counts anonymously and exposes 4 wall-mounted hallway Security Camera feeds', () => {
    const state = createGameState('a', roster, DEFAULT_SETTINGS, () => 0.1, {
      a: 'impostor',
      b: 'crew',
      c: 'crew',
      d: 'crew',
    });
    const tile = STATION_MAP.tileSize;
    const adminVent = STATION_MAP.vents.find((v) => v.id === 'vent-admin')!;
    // Place 'a' in Admin vent, 'b' beside Admin table, 'c' on MedBay hallway, 'd' in front of Security terminal
    state.players.a!.position = { x: adminVent.x * tile, y: adminVent.y * tile };
    state.players.a!.ventId = 'vent-admin';
    state.players.b!.position = { x: 41.6 * tile, y: 22.5 * tile };
    state.players.c!.position = { x: 24.5 * tile, y: 8.5 * tile }; // Corridor (should not appear on Admin)
    state.players.d!.position = { x: 17.0 * tile, y: 18.65 * tile };

    expect(nearAdminTable(state.players.b!.position)).toBe(true);
    expect(nearSecurityTerminal(state.players.d!.position)).toBe(true);

    for (const cam of STATION_MAP.cameras ?? []) {
      expect(isTileWalkable(STATION_MAP, cam.x, cam.y)).toBe(true);
      expect(Math.hypot(cam.mountX - cam.x, cam.mountY - cam.y)).toBeGreaterThan(0.25);
    }

    const adminCounts = computeAdminRoomCounts(state);
    expect(adminCounts.admin).toBe(2); // includes vented impostor + crew at Admin table
    expect(adminCounts.security).toBe(1);
    expect(adminCounts.cafeteria).toBe(0);

    const feeds = computeCameraFeeds(state);
    const medCam = feeds.find((cam) => cam.id === 'cam-medbay');
    expect(medCam?.players.map((p) => p.id)).toContain('c');
    expect(medCam?.players.map((p) => p.id)).not.toContain('a');
  });
});

describe('Dropship lobby and 4 playable maps', () => {
  it('supports walkable Dropship lobby state and blocks walking through walls or laptop obstacle', async () => {
    const {
      DROPSHIP_MAP,
      MAPS,
      MAP_OPTIONS,
      nearCustomizeLaptop,
    } = await import('./map');
    const { createLobbyGameState, moveLobbyPlayer } = await import('./rules');

    expect(MAP_OPTIONS.map((opt) => opt.id)).toEqual(['skeld', 'mira', 'polus', 'airship']);
    expect(Object.keys(MAPS)).toEqual(['skeld', 'mira', 'polus', 'airship']);

    for (const spawn of DROPSHIP_MAP.cafeteriaSpawns) {
      expect(isWalkable(DROPSHIP_MAP, spawn.x * DROPSHIP_MAP.tileSize, spawn.y * DROPSHIP_MAP.tileSize)).toBe(true);
    }

    const lobbyState = createLobbyGameState(
      'a',
      roster,
      { ...DEFAULT_SETTINGS, mapId: 'mira' },
      () => 0.1,
    );
    expect(lobbyState.phase).toBe('lobby');
    expect(lobbyState.mapId).toBe('mira');
    expect(lobbyState.tasksTotal).toBe(0);

    const p = lobbyState.players.a!;
    const startX = p.position.x;
    const startY = p.position.y;
    expect(moveLobbyPlayer(lobbyState, 'a', { x: startX + 8, y: startY }, 100, 1_000)).toBe(true);
    expect(moveLobbyPlayer(lobbyState, 'a', { x: 0, y: 0 }, 100, 1_100)).toBe(false);

    const laptop = DROPSHIP_MAP.customizeLaptop!;
    expect(
      nearCustomizeLaptop({
        x: laptop.x * DROPSHIP_MAP.tileSize,
        y: (laptop.y + 1.1) * DROPSHIP_MAP.tileSize,
      }),
    ).toBe(true);
  });

  it('ensures Skeld, MIRA HQ, Polus, and The Airship have valid spawns, stations, and connected reachable rooms', async () => {
    const { MAPS } = await import('./map');

    for (const [mapId, map] of Object.entries(MAPS)) {
      const tile = map.tileSize;
      expect(map.rooms.length, `${mapId} rooms`).toBeGreaterThanOrEqual(10);
      expect(map.tasks.length, `${mapId} tasks`).toBeGreaterThanOrEqual(8);
      expect(map.vents.length, `${mapId} vents`).toBeGreaterThanOrEqual(6);
      expect(map.cafeteriaSpawns.length, `${mapId} spawns`).toBeGreaterThanOrEqual(4);

      for (const spawn of map.cafeteriaSpawns) {
        expect(isWalkable(map, spawn.x * tile, spawn.y * tile), `${mapId} spawn`).toBe(true);
      }

      const w = map.width;
      const h = map.height;
      const startTx = Math.floor(map.cafeteriaSpawns[0]!.x);
      const startTy = Math.floor(map.cafeteriaSpawns[0]!.y);
      const visited = new Uint8Array(w * h);
      const queue: number[] = [startTy * w + startTx];
      visited[startTy * w + startTx] = 1;

      for (let head = 0; head < queue.length; head += 1) {
        const idx = queue[head]!;
        const cx = idx % w;
        const cy = Math.floor(idx / w);
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const nIdx = ny * w + nx;
          if (visited[nIdx]) continue;
          if (!isWalkable(map, (nx + 0.5) * tile, (ny + 0.5) * tile)) continue;
          visited[nIdx] = 1;
          queue.push(nIdx);
        }
      }

      const canReachNear = (ptX: number, ptY: number) => {
        const baseTx = Math.floor(ptX);
        const baseTy = Math.floor(ptY);
        for (let oy = -2; oy <= 2; oy += 1) {
          for (let ox = -2; ox <= 2; ox += 1) {
            const tx = baseTx + ox;
            const ty = baseTy + oy;
            if (tx >= 0 && ty >= 0 && tx < w && ty < h && visited[ty * w + tx] === 1) return true;
          }
        }
        return false;
      };

      for (const room of map.rooms) {
        expect(
          visited.some((_, idx) => {
            if (visited[idx] !== 1) return false;
            const tx = idx % w;
            const ty = Math.floor(idx / w);
            return tx >= room.x && tx < room.x + room.w && ty >= room.y && ty < room.y + room.h;
          }),
          `${mapId} room ${room.id} reachable`,
        ).toBe(true);
      }

      for (const task of map.tasks) {
        expect(canReachNear(task.x, task.y), `${mapId} task ${task.id}`).toBe(true);
      }
      for (const vent of map.vents) {
        expect(canReachNear(vent.x, vent.y), `${mapId} vent ${vent.id}`).toBe(true);
        expect(vent.links.length, `${mapId} vent ${vent.id} links`).toBeGreaterThan(0);
      }
      expect(canReachNear(map.emergencyButton.x, map.emergencyButton.y), `${mapId} emergency`).toBe(true);
      expect(canReachNear(map.powerSwitch.x, map.powerSwitch.y), `${mapId} power`).toBe(true);
      if (map.securityTerminal) {
        expect(canReachNear(map.securityTerminal.x, map.securityTerminal.y), `${mapId} security`).toBe(true);
      }
      if (map.adminTable) {
        expect(canReachNear(map.adminTable.x, map.adminTable.y), `${mapId} admin`).toBe(true);
      }

      expect((map.obstacles ?? []).length, `${mapId} machine obstacles`).toBeGreaterThanOrEqual(20);
      const state = createGameState('a', roster, { ...DEFAULT_SETTINGS, mapId: mapId as 'skeld' | 'mira' | 'polus' | 'airship' }, () => 0.1);
      expect(state.mapId).toBe(mapId);
    }

    const polusRoomIds = MAPS.polus.rooms.map((r) => r.id);
    expect(polusRoomIds).toEqual(
      expect.arrayContaining(['dropship', 'security', 'electrical', 'o2', 'boiler', 'communications', 'weapons', 'storage', 'laboratory', 'office', 'admin', 'decon', 'specimens', 'courtyard']),
    );
    expect(MAPS.polus.obstacles?.some((o) => o.kind === 'lava-pit')).toBe(true);
    expect(MAPS.polus.obstacles?.some((o) => o.kind === 'vitals-panel')).toBe(true);
    expect(MAPS.polus.obstacles?.some((o) => o.kind === 'specimen-tanks')).toBe(true);
    expect(getSabotageStation(MAPS.polus, 'reactor').room).toBe('laboratory');
  });
});

describe('multi-sabotage system and kill cosmetics', () => {
  it('triggers reactor/o2 critical sabotages, resolves at station, and awards impostor win on expiry', () => {
    const richRoster = roster.map((member, idx) => ({
      ...member,
      cosmetics: {
        hat: idx === 0 ? 'crown' : 'chef',
        visor: 'none',
        skin: 'none',
        pet: 'none',
        nameplate: 'default',
      },
    }));
    const state = createGameState(
      'a',
      richRoster,
      { ...DEFAULT_SETTINGS, visionSabotage: false },
      () => 0.1,
      { a: 'impostor', b: 'crew', c: 'crew', d: 'crew' },
    );

    // Lights blocked when visionSabotage is false, but reactor and o2 work
    expect(triggerSabotage(state, 'a', 'lights', 1_000)).toBe(false);
    expect(triggerSabotage(state, 'a', 'reactor', 1_000)).toBe(true);
    expect(state.sabotageActive).toBe(true);
    expect(state.sabotageKind).toBe('reactor');
    expect(state.sabotageEndsAt).toBe(1_000 + CRITICAL_SABOTAGE_MS);

    // Cannot resolve from far away
    expect(resolveSabotage(state, 'b', 2_000)).toBe(false);
    const reactorStation = getSabotageStation(STATION_MAP, 'reactor');
    state.players.b!.position = {
      x: reactorStation.x * STATION_MAP.tileSize,
      y: reactorStation.y * STATION_MAP.tileSize,
    };
    expect(resolveSabotage(state, 'b', 2_000)).toBe(true);
    expect(state.sabotageActive).toBe(false);
    expect(state.sabotageKind).toBeNull();
    expect(state.sabotageEndsAt).toBe(0);

    // Cooldown prevents immediate re-sabotage, then O2 meltdown triggers impostor win if unfixed
    expect(triggerSabotage(state, 'a', 'o2', 5_000)).toBe(false);
    expect(triggerSabotage(state, 'a', 'o2', 30_000)).toBe(true);
    expect(tickCriticalSabotage(state, 30_000 + CRITICAL_SABOTAGE_MS - 1)).toBe(false);
    expect(state.phase).toBe('playing');
    expect(tickCriticalSabotage(state, 30_000 + CRITICAL_SABOTAGE_MS)).toBe(true);
    expect(state.phase).toBe('ended');
    expect(state.winner).toBe('impostor');
  });

  it('clears critical sabotage on body report while keeping lights active, and records cosmetics in KillEvent', () => {
    const fiveRoster = ['a', 'b', 'c', 'd', 'e'].map((id, idx) => ({
      id,
      name: id.toUpperCase(),
      color: '#f06b55',
      cosmetics: {
        hat: idx === 0 ? 'crown' : 'plant',
        visor: 'shades',
        skin: 'none',
        pet: 'none',
        nameplate: 'default',
      },
    }));
    const state = createGameState('a', fiveRoster, DEFAULT_SETTINGS, () => 0.1, {
      a: 'impostor',
      b: 'crew',
      c: 'crew',
      d: 'crew',
      e: 'crew',
    });
    state.players.b!.position = { ...state.players.a!.position };
    expect(attemptKill(state, 'a', 'b', 25_000)).toBe(true);
    expect(state.lastKill?.killerCosmetics?.hat).toBe('crown');
    expect(state.lastKill?.victimCosmetics?.hat).toBe('plant');

    // Critical reactor sabotage clears when body is reported
    expect(triggerSabotage(state, 'a', 'reactor', 26_000)).toBe(true);
    state.players.c!.position = { ...state.players.b!.position };
    expect(startMeeting(state, 'c', 'body', 27_000, 'b')).toBe(true);
    expect(state.sabotageActive).toBe(false);
    expect(state.sabotageKind).toBeNull();

    // Resume and verify lights sabotage remains active across body report
    resumeFromMeeting(state, 35_000);
    expect(triggerSabotage(state, 'a', 'lights', 65_000)).toBe(true);
    state.players.c!.position = { ...state.players.d!.position };
    state.players.a!.position = { ...state.players.d!.position };
    expect(attemptKill(state, 'a', 'd', 66_000)).toBe(true);
    expect(startMeeting(state, 'c', 'body', 67_000, 'd')).toBe(true);
    expect(state.sabotageActive).toBe(true);
    expect(state.sabotageKind).toBe('lights');
  });
});


