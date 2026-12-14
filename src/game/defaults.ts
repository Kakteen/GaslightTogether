import type { GameSettings } from './types';

export const DEFAULT_SETTINGS: GameSettings = {
  mapId: 'skeld',
  maxPlayers: 10,
  impostors: 1,
  speed: 165,
  vision: 240,
  killCooldown: 24,
  ventSeconds: 20,
  taskCount: 5,
  discussionSeconds: 30,
  votingSeconds: 45,
  visionSabotage: true,
};

export const PLAYER_COLORS = [
  '#f06b55',
  '#4cc9a5',
  '#f3bd55',
  '#8e83f5',
  '#55b9e8',
  '#e77ec5',
  '#9cce69',
  '#e4e6df',
  '#c5885c',
  '#6685d9',
  '#ff9f43',
  '#2f9e66',
];
