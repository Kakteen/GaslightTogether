import { describe, expect, it } from 'vitest';
import {
  attemptKill,
  assignRoles,
  castVotes,
  checkWinner,
  completeTask,
  createGameState,
  movePlayer,
  startMeeting,
} from './rules';
import { DEFAULT_SETTINGS } from './defaults';
import { isWalkable, STATION_MAP } from './map';
import type { PlayerState } from './types';

const roster = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase(), color: '#fff' }));
const roles = (random: () => number) => assignRoles(roster, 1, random).map(({ role }) => role);

describe('role assignment', () => {
  it('assigns the requested number of impostors deterministically', () => {
    expect(roles(() => 0).filter((role) => role === 'impostor')).toHaveLength(1);
    expect(roles(() => 0)).toEqual(roles(() => 0));
    expect(() => assignRoles(roster.slice(0, 1), 1)).toThrow(RangeError);
  });
});

describe('authoritative movement and kill rules', () => {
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
});

describe('meeting votes and win conditions', () => {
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

  it('requires an assigned task at its station and validates emergency meeting use', () => {
    const state = createGameState('a', roster, DEFAULT_SETTINGS, () => 0.1);
    const crew = Object.values(state.players).find((player) => player.role === 'crew')!;
    const taskId = crew.assignedTasks[0]!;
    expect(completeTask(state, crew.id, taskId)).toBe(false);
    const task = STATION_MAP.tasks.find((candidate) => candidate.id === taskId)!;
    crew.position = { x: task.x * 32, y: task.y * 32 };
    expect(completeTask(state, crew.id, taskId)).toBe(true);
    expect(completeTask(state, crew.id, taskId)).toBe(false);
    expect(startMeeting(state, crew.id, 'emergency', 100)).toBe(true);
    expect(startMeeting(state, crew.id, 'emergency', 101)).toBe(false);
  });
});
