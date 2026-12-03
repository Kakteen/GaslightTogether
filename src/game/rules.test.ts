import { describe, expect, it } from 'vitest';
import {
  allAliveVoted,
  attemptKill,
  assignRoles,
  castVote,
  castVotes,
  checkWinner,
  completeTask,
  createGameState,
  movePlayer,
  resolveMeetingVotes,
  resumeFromMeeting,
  startMeeting,
  travelVent,
} from './rules';
import { DEFAULT_SETTINGS } from './defaults';
import { isWalkable, STATION_MAP } from './map';
import type { PlayerState } from './types';

const roster = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase(), color: '#f06b55' }));
const roles = (random: () => number) => assignRoles(roster, 1, random).map(({ role }) => role);

describe('14-room station map and role assignment', () => {
  it('contains all 14 interconnected Skeld rooms and valid tasks', () => {
    expect(STATION_MAP.rooms).toHaveLength(14);
    expect(STATION_MAP.tasks).toHaveLength(14);
    for (const task of STATION_MAP.tasks) {
      expect(
        isWalkable(STATION_MAP, task.x * STATION_MAP.tileSize, task.y * STATION_MAP.tileSize),
      ).toBe(true);
    }
    for (const vent of STATION_MAP.vents) {
      expect(
        isWalkable(STATION_MAP, vent.x * STATION_MAP.tileSize, vent.y * STATION_MAP.tileSize),
      ).toBe(true);
    }
  });

  it('assigns the requested number of impostors deterministically', () => {
    expect(roles(() => 0).filter((role) => role === 'impostor')).toHaveLength(1);
    expect(roles(() => 0)).toEqual(roles(() => 0));
    expect(() => assignRoles(roster.slice(0, 1), 1)).toThrow(RangeError);
  });
});

describe('authoritative movement, kill, and vent rules', () => {
  const state = createGameState('a', roster, DEFAULT_SETTINGS, () => 0.1);
  const forcedPlayers = Object.values(state.players) as PlayerState[];
  forcedPlayers[0]!.role = 'impostor';
  forcedPlayers[1]!.role = 'crew';
  forcedPlayers[0]!.position = { x: 200, y: 300 };
  forcedPlayers[1]!.position = { x: 220, y: 300 };

  it('rejects movement beyond speed and through walls', () => {
    expect(movePlayer(state, 'a', { x: 900, y: 300 }, 100, 1_000)).toBe(false);
    expect(movePlayer(state, 'a', { x: 205, y: 300 }, 100, 1_000)).toBe(true);
    expect(movePlayer(state, 'a', { x: 210, y: 400 }, 100, 1_100)).toBe(false);
    expect(isWalkable(STATION_MAP, 400, 560)).toBe(false);
  });

  it('requires range and cooldown and creates a body on a valid kill', () => {
    forcedPlayers[0]!.position = { x: 200, y: 300 };
    forcedPlayers[1]!.position = { x: 220, y: 300 };
    expect(attemptKill(state, 'a', 'b', 500)).toBe(false);
    expect(attemptKill(state, 'a', 'b', 25_000)).toBe(true);
    expect(forcedPlayers[1]!.alive).toBe(false);
    expect(state.bodies).toHaveLength(1);
    expect(attemptKill(state, 'a', 'c', 26_000)).toBe(false);
  });

  it('allows venting only to linked vents and rejects self-vent', () => {
    const ventState = createGameState('a', roster, DEFAULT_SETTINGS, () => 0.1);
    const impostor = Object.values(ventState.players).find((player) => player.role === 'impostor')!;
    const sourceVent = STATION_MAP.vents[0]!;
    const linkedId = sourceVent.links[0]!;
    impostor.position = {
      x: sourceVent.x * STATION_MAP.tileSize,
      y: sourceVent.y * STATION_MAP.tileSize,
    };
    expect(travelVent(ventState, impostor.id, sourceVent.id, 5_000)).toBe(false);
    expect(travelVent(ventState, impostor.id, linkedId, 5_000)).toBe(true);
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
});
