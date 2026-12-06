export type Role = 'crew' | 'impostor';
export type Phase = 'lobby' | 'role-reveal' | 'playing' | 'meeting' | 'ended';
export type MeetingOutcome = 'ejected' | 'tie' | 'skipped';
export type ChatChannel = 'crew' | 'ghost';
export type Vec2 = { x: number; y: number };

export interface PlayerState {
  id: string;
  name: string;
  color: string;
  role: Role;
  position: Vec2;
  facing: number;
  alive: boolean;
  ready: boolean;
  completedTasks: string[];
  assignedTasks: string[];
  emergencyUses: number;
  lastActionAt: number;
  lastVentAt: number;
  ventId: string | null;
  ventExpiresAt: number;
  lastSeenAt: number;
}

export interface GameSettings {
  maxPlayers: number;
  impostors: number;
  speed: number;
  vision: number;
  killCooldown: number;
  ventSeconds: number;
  taskCount: number;
  discussionSeconds: number;
  votingSeconds: number;
  visionSabotage: boolean;
}

export interface BodyState {
  id: string;
  color: string;
  position: Vec2;
  reported: boolean;
}

export interface MeetingState {
  kind: 'body' | 'emergency';
  reporter: string;
  phase: 'discussion' | 'voting' | 'reveal';
  endsAt: number;
  votes: Record<string, string | null>;
  ejectedId: string | null;
  ejectedRole: Role | null;
  outcome: MeetingOutcome | null;
}

export interface KillEvent {
  id: string;
  killerId: string;
  killerName: string;
  killerColor: string;
  victimId: string;
  victimName: string;
  victimColor: string;
  at: number;
}

export interface GameState {
  version: number;
  matchId: string;
  phase: Phase;
  hostId: string;
  players: Record<string, PlayerState>;
  bodies: BodyState[];
  tasksTotal: number;
  settings: GameSettings;
  meeting: MeetingState | null;
  completedTasks: string[];
  sabotageActive: boolean;
  sabotageCooldownEndsAt: number;
  lastKill: KillEvent | null;
  winner: 'crew' | 'impostor' | null;
  message: string;
}
