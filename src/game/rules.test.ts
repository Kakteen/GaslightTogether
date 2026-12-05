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
  enterVent,
  exitVent,
  expireVents,
  movePlayer,
  nearAdminTable,
  nearSecurityTerminal,
  resolveMeetingVotes,
  resumeFromMeeting,
  startMeeting,
  travelVent,
  visiblePlayerIds,
} from './rules';
import { DEFAULT_SETTINGS, PLAYER_COLORS } from './defaults';
import { createDemoBots } from './demoBots';
import { isWalkable, STATION_MAP } from './map';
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
    expect(STATION_MAP.cameras).toHaveLength(4);
    expect(STATION_MAP.securityTerminal?.room).toBe('security');
    expect(STATION_MAP.adminTable?.room).toBe('admin');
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
  forcedPlayers[0]!.position = { x: 240, y: 300 };
  forcedPlayers[1]!.position = { x: 260, y: 300 };

  it('rejects movement beyond speed and through walls', () => {
    expect(movePlayer(state, 'a', { x: 900, y: 300 }, 100, 1_000)).toBe(false);
    expect(movePlayer(state, 'a', { x: 245, y: 300 }, 100, 1_000)).toBe(true);
    expect(movePlayer(state, 'a', { x: 250, y: 450 }, 100, 1_100)).toBe(false);
    expect(isWalkable(STATION_MAP, 400, 560)).toBe(false);
    // Cafeteria north wall starts at y=4 tiles (128px); character sprite requires 15px clearance
    expect(isWalkable(STATION_MAP, 36 * STATION_MAP.tileSize, 4 * STATION_MAP.tileSize + 6)).toBe(
      false,
    );
    expect(isWalkable(STATION_MAP, 36 * STATION_MAP.tileSize, 4 * STATION_MAP.tileSize + 18)).toBe(
      true,
    );
  });

  it('requires range and cooldown and creates a body on a valid kill', () => {
    forcedPlayers[0]!.position = { x: 240, y: 300 };
    forcedPlayers[1]!.position = { x: 260, y: 300 };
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
      x: STATION_MAP.emergencyButton.x * STATION_MAP.tileSize,
      y: STATION_MAP.emergencyButton.y * STATION_MAP.tileSize,
    };
    state.sabotageActive = true;
    expect(startMeeting(state, crew.id, 'emergency', 100)).toBe(false);

    state.sabotageActive = false;
    expect(startMeeting(state, crew.id, 'emergency', 100)).toBe(true);
    state.meeting!.phase = 'voting';
    for (const player of Object.values(state.players)) {
      expect(castVote(state, player.id, 'skip')).toBe(true);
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

  it('tracks Admin room counts anonymously and exposes 4 hallway Security Camera feeds', () => {
    const state = createGameState('a', roster, DEFAULT_SETTINGS, () => 0.1, {
      a: 'impostor',
      b: 'crew',
      c: 'crew',
      d: 'crew',
    });
    const tile = STATION_MAP.tileSize;
    // Place 'a' in Admin vent, 'b' at Admin table, 'c' on MedBay hallway camera, 'd' in Security terminal
    state.players.a!.position = { x: 41.5 * tile, y: 24.5 * tile };
    state.players.a!.ventId = 'vent-admin';
    state.players.b!.position = { x: 43.2 * tile, y: 22.5 * tile };
    state.players.c!.position = { x: 24.5 * tile, y: 8.5 * tile }; // Corridor (should not appear on Admin)
    state.players.d!.position = { x: 16.9 * tile, y: 18.4 * tile };

    expect(nearAdminTable(state.players.b!.position)).toBe(true);
    expect(nearSecurityTerminal(state.players.d!.position)).toBe(true);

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
