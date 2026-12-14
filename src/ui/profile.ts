import { DEFAULT_COSMETICS, normalizeCosmeticLoadout } from '../game/cosmetics';
import {
  createInitialProgressionState,
  normalizeProgressionState,
  type ProgressionState,
} from '../game/cosmicubes';
import { PLAYER_COLORS } from '../game/defaults';
import type { CosmeticLoadout } from '../game/types';

export const PLAYER_NAME_STORAGE_KEY = 'gaslighttogether-name';
export const PLAYER_COLOR_STORAGE_KEY = 'gaslighttogether-color';
export const PLAYER_COSMETICS_STORAGE_KEY = 'gaslighttogether-cosmetics-v1';
export const PLAYER_PROGRESSION_STORAGE_KEY = 'gaslighttogether-cosmicubes-v1';

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function normalizePlayerName(raw: string | null | undefined): string {
  const cleaned = (raw ?? '').trim().slice(0, 18);
  return cleaned || 'Pilot';
}

export function loadSavedName(storage: StorageLike | null = getDefaultStorage()): string {
  try {
    return normalizePlayerName(storage?.getItem(PLAYER_NAME_STORAGE_KEY));
  } catch {
    return 'Pilot';
  }
}

export function savePlayerName(
  name: string,
  storage: StorageLike | null = getDefaultStorage(),
): string {
  const normalized = normalizePlayerName(name);
  try {
    storage?.setItem(PLAYER_NAME_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage quota/privacy failures.
  }
  return normalized;
}

export function loadSavedColor(storage: StorageLike | null = getDefaultStorage()): string {
  try {
    const saved = storage?.getItem(PLAYER_COLOR_STORAGE_KEY);
    if (saved && PLAYER_COLORS.includes(saved)) return saved;
  } catch {
    // Ignore storage quota/privacy failures.
  }
  return PLAYER_COLORS[0]!;
}

export function savePlayerColor(
  swatch: string,
  storage: StorageLike | null = getDefaultStorage(),
): string {
  const valid = PLAYER_COLORS.includes(swatch) ? swatch : PLAYER_COLORS[0]!;
  try {
    storage?.setItem(PLAYER_COLOR_STORAGE_KEY, valid);
  } catch {
    // Ignore storage quota/privacy failures.
  }
  return valid;
}

export function loadSavedCosmetics(
  storage: StorageLike | null = getDefaultStorage(),
): CosmeticLoadout {
  try {
    const raw = storage?.getItem(PLAYER_COSMETICS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_COSMETICS };
    return normalizeCosmeticLoadout(JSON.parse(raw) as Partial<CosmeticLoadout>);
  } catch {
    return { ...DEFAULT_COSMETICS };
  }
}

export function savePlayerCosmetics(
  loadout: CosmeticLoadout,
  storage: StorageLike | null = getDefaultStorage(),
): CosmeticLoadout {
  const normalized = normalizeCosmeticLoadout(loadout);
  try {
    storage?.setItem(PLAYER_COSMETICS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota/privacy failures.
  }
  return normalized;
}

export function loadProgression(
  storage: StorageLike | null = getDefaultStorage(),
): ProgressionState {
  try {
    const raw = storage?.getItem(PLAYER_PROGRESSION_STORAGE_KEY);
    if (!raw) return createInitialProgressionState();
    return normalizeProgressionState(JSON.parse(raw));
  } catch {
    return createInitialProgressionState();
  }
}

export function saveProgression(
  prog: ProgressionState,
  storage: StorageLike | null = getDefaultStorage(),
): ProgressionState {
  const normalized = normalizeProgressionState(prog);
  try {
    storage?.setItem(PLAYER_PROGRESSION_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota/privacy failures.
  }
  return normalized;
}

export const PLAYER_STATS_STORAGE_KEY = 'gaslighttogether-stats-v1';

export interface CareerStats {
  matchesPlayed: number;
  crewWins: number;
  impostorWins: number;
  tasksCompleted: number;
  gamesSurvived: number;
}

export function createEmptyCareerStats(): CareerStats {
  return {
    matchesPlayed: 0,
    crewWins: 0,
    impostorWins: 0,
    tasksCompleted: 0,
    gamesSurvived: 0,
  };
}

export function loadCareerStats(
  storage: StorageLike | null = getDefaultStorage(),
): CareerStats {
  try {
    const raw = storage?.getItem(PLAYER_STATS_STORAGE_KEY);
    if (!raw) return createEmptyCareerStats();
    const obj = JSON.parse(raw) as Partial<CareerStats>;
    const cleanNum = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
    return {
      matchesPlayed: cleanNum(obj.matchesPlayed),
      crewWins: cleanNum(obj.crewWins),
      impostorWins: cleanNum(obj.impostorWins),
      tasksCompleted: cleanNum(obj.tasksCompleted),
      gamesSurvived: cleanNum(obj.gamesSurvived),
    };
  } catch {
    return createEmptyCareerStats();
  }
}

export function recordCareerMatch(
  params: {
    didWin: boolean;
    role: 'crew' | 'impostor' | null;
    tasksCompleted: number;
    survived: boolean;
  },
  storage: StorageLike | null = getDefaultStorage(),
): CareerStats {
  const current = loadCareerStats(storage);
  const next: CareerStats = {
    matchesPlayed: current.matchesPlayed + 1,
    crewWins: current.crewWins + (params.didWin && params.role !== 'impostor' ? 1 : 0),
    impostorWins: current.impostorWins + (params.didWin && params.role === 'impostor' ? 1 : 0),
    tasksCompleted: current.tasksCompleted + Math.max(0, Math.floor(params.tasksCompleted)),
    gamesSurvived: current.gamesSurvived + (params.survived ? 1 : 0),
  };
  try {
    storage?.setItem(PLAYER_STATS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota/privacy failures.
  }
  return next;
}

