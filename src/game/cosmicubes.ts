import { getCosmeticItem } from './cosmetics';
import type { CosmeticSlot, Role } from './types';

export interface CosmicubeNode {
  id: string;
  slot: CosmeticSlot;
  itemId: string;
  costPods: number;
  x: number; // Percentage 0..100 inside graph canvas
  y: number; // Percentage 0..100 inside graph canvas
  parentIds: string[];
}

export interface CosmicubeDefinition {
  id: string;
  name: string;
  subtitle: string;
  podName: string;
  accent: string;
  unlockCostBeans: number;
  starterPods: number;
  nodes: CosmicubeNode[];
}

export interface ProgressionState {
  beans: number;
  activeCubeId: string | null;
  unlockedCubes: string[];
  podsByCube: Record<string, number>;
  unlockedNodesByCube: Record<string, string[]>;
}

export interface MatchRewardSummary {
  beans: number;
  pods: number;
  cubeId: string | null;
  cubeName: string | null;
}

export const COSMICUBES: CosmicubeDefinition[] = [
  {
    id: 'skeld-recruit',
    name: 'Skeld Recruit Cube',
    subtitle: 'Starter orbital gear & Scrap Drone pet',
    podName: 'Recruit Pods',
    accent: '#38bdf8',
    unlockCostBeans: 0,
    starterPods: 80,
    nodes: [
      { id: 'sr-root', slot: 'nameplate', itemId: 'stars-drift', costPods: 20, x: 12, y: 50, parentIds: [] },
      { id: 'sr-chef', slot: 'hat', itemId: 'chef', costPods: 25, x: 32, y: 24, parentIds: ['sr-root'] },
      { id: 'sr-bandage', slot: 'visor', itemId: 'bandage', costPods: 25, x: 32, y: 76, parentIds: ['sr-root'] },
      { id: 'sr-antenna', slot: 'hat', itemId: 'antenna', costPods: 35, x: 54, y: 20, parentIds: ['sr-chef'] },
      { id: 'sr-security', slot: 'skin', itemId: 'security', costPods: 40, x: 54, y: 50, parentIds: ['sr-chef', 'sr-bandage'] },
      { id: 'sr-blush', slot: 'visor', itemId: 'blush', costPods: 30, x: 54, y: 80, parentIds: ['sr-bandage'] },
      { id: 'sr-alert', slot: 'nameplate', itemId: 'crimson-alert', costPods: 45, x: 74, y: 24, parentIds: ['sr-antenna', 'sr-security'] },
      { id: 'sr-mini-crew', slot: 'hat', itemId: 'mini-crew', costPods: 55, x: 74, y: 76, parentIds: ['sr-security', 'sr-blush'] },
      { id: 'sr-bot', slot: 'pet', itemId: 'mini-bot', costPods: 75, x: 90, y: 50, parentIds: ['sr-alert', 'sr-mini-crew'] },
    ],
  },
  {
    id: 'mira-lab',
    name: 'Mira Lab Cube',
    subtitle: 'High-altitude science coats, cyber optics & Lab Slime',
    podName: 'Lab Pods',
    accent: '#a78bfa',
    unlockCostBeans: 200,
    starterPods: 0,
    nodes: [
      { id: 'ml-root', slot: 'visor', itemId: 'mask', costPods: 25, x: 12, y: 50, parentIds: [] },
      { id: 'ml-coat', slot: 'skin', itemId: 'med-coat', costPods: 35, x: 32, y: 24, parentIds: ['ml-root'] },
      { id: 'ml-cherry', slot: 'hat', itemId: 'cherry', costPods: 30, x: 32, y: 76, parentIds: ['ml-root'] },
      { id: 'ml-cyber-v', slot: 'visor', itemId: 'cyber-visor', costPods: 45, x: 54, y: 18, parentIds: ['ml-coat'] },
      { id: 'ml-mira-np', slot: 'nameplate', itemId: 'mira-sky', costPods: 40, x: 54, y: 50, parentIds: ['ml-coat', 'ml-cherry'] },
      { id: 'ml-goggles', slot: 'hat', itemId: 'explorer', costPods: 40, x: 54, y: 82, parentIds: ['ml-cherry'] },
      { id: 'ml-hazmat', slot: 'skin', itemId: 'hazmat', costPods: 55, x: 73, y: 24, parentIds: ['ml-cyber-v', 'ml-mira-np'] },
      { id: 'ml-halo', slot: 'hat', itemId: 'halo', costPods: 60, x: 73, y: 54, parentIds: ['ml-mira-np'] },
      { id: 'ml-scouter', slot: 'visor', itemId: 'scanner-hud', costPods: 50, x: 73, y: 82, parentIds: ['ml-goggles'] },
      { id: 'ml-reactor-np', slot: 'nameplate', itemId: 'reactor-core', costPods: 65, x: 89, y: 24, parentIds: ['ml-hazmat'] },
      { id: 'ml-armor', slot: 'skin', itemId: 'cyber-armor', costPods: 80, x: 89, y: 54, parentIds: ['ml-halo', 'ml-hazmat'] },
      { id: 'ml-slime', slot: 'pet', itemId: 'slime-blob', costPods: 85, x: 89, y: 82, parentIds: ['ml-scouter', 'ml-halo'] },
    ],
  },
  {
    id: 'polus-expedition',
    name: 'Polus & Airship Cube',
    subtitle: 'Tundra parkas, Toppat regalia & cosmic pets',
    podName: 'Expedition Pods',
    accent: '#f59e0b',
    unlockCostBeans: 350,
    starterPods: 0,
    nodes: [
      { id: 'pe-root', slot: 'hat', itemId: 'visor-horn', costPods: 30, x: 12, y: 50, parentIds: [] },
      { id: 'pe-parka', slot: 'skin', itemId: 'explorer-vest', costPods: 40, x: 31, y: 24, parentIds: ['pe-root'] },
      { id: 'pe-frost', slot: 'nameplate', itemId: 'polus-ice', costPods: 40, x: 31, y: 76, parentIds: ['pe-root'] },
      { id: 'pe-viking', slot: 'hat', itemId: 'viking', costPods: 50, x: 52, y: 20, parentIds: ['pe-parka'] },
      { id: 'pe-tux', slot: 'skin', itemId: 'suit-tux', costPods: 55, x: 52, y: 50, parentIds: ['pe-parka', 'pe-frost'] },
      { id: 'pe-monocle', slot: 'visor', itemId: 'monocle', costPods: 45, x: 52, y: 80, parentIds: ['pe-frost'] },
      { id: 'pe-tophat', slot: 'hat', itemId: 'top-hat', costPods: 60, x: 71, y: 20, parentIds: ['pe-viking', 'pe-tux'] },
      { id: 'pe-captain-s', slot: 'skin', itemId: 'captain', costPods: 65, x: 71, y: 50, parentIds: ['pe-tux'] },
      { id: 'pe-stars', slot: 'visor', itemId: 'star-glasses', costPods: 55, x: 71, y: 80, parentIds: ['pe-monocle', 'pe-tux'] },
      { id: 'pe-crown', slot: 'hat', itemId: 'crown', costPods: 90, x: 89, y: 18, parentIds: ['pe-tophat'] },
      { id: 'pe-pup', slot: 'pet', itemId: 'astro-pup', costPods: 85, x: 89, y: 50, parentIds: ['pe-captain-s'] },
      { id: 'pe-ufo', slot: 'pet', itemId: 'ufo-drone', costPods: 95, x: 89, y: 82, parentIds: ['pe-stars', 'pe-captain-s'] },
      { id: 'pe-gold-np', slot: 'nameplate', itemId: 'golden-crew', costPods: 75, x: 71, y: 95, parentIds: ['pe-stars'] },
    ],
  },
];

export function getCosmicube(cubeId: string | null | undefined): CosmicubeDefinition | undefined {
  if (!cubeId) return undefined;
  return COSMICUBES.find((cube) => cube.id === cubeId);
}

export function createInitialProgressionState(): ProgressionState {
  return {
    beans: 300,
    activeCubeId: 'skeld-recruit',
    unlockedCubes: ['skeld-recruit'],
    podsByCube: {
      'skeld-recruit': 80,
      'mira-lab': 0,
      'polus-expedition': 0,
    },
    unlockedNodesByCube: {
      'skeld-recruit': [],
      'mira-lab': [],
      'polus-expedition': [],
    },
  };
}

export function normalizeProgressionState(raw: unknown): ProgressionState {
  const base = createInitialProgressionState();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  const beans =
    typeof obj.beans === 'number' && Number.isFinite(obj.beans) && obj.beans >= 0
      ? Math.floor(obj.beans)
      : base.beans;

  const unlockedCubes = new Set<string>(['skeld-recruit']);
  if (Array.isArray(obj.unlockedCubes)) {
    for (const id of obj.unlockedCubes) {
      if (typeof id === 'string' && getCosmicube(id)) unlockedCubes.add(id);
    }
  }

  const activeCubeId =
    typeof obj.activeCubeId === 'string' && unlockedCubes.has(obj.activeCubeId)
      ? obj.activeCubeId
      : obj.activeCubeId === null
        ? null
        : 'skeld-recruit';

  const podsByCube: Record<string, number> = { ...base.podsByCube };
  if (obj.podsByCube && typeof obj.podsByCube === 'object') {
    for (const cube of COSMICUBES) {
      const val = (obj.podsByCube as Record<string, unknown>)[cube.id];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        podsByCube[cube.id] = Math.floor(val);
      }
    }
  }

  const unlockedNodesByCube: Record<string, string[]> = { ...base.unlockedNodesByCube };
  if (obj.unlockedNodesByCube && typeof obj.unlockedNodesByCube === 'object') {
    for (const cube of COSMICUBES) {
      const list = (obj.unlockedNodesByCube as Record<string, unknown>)[cube.id];
      const validIds = new Set(cube.nodes.map((node) => node.id));
      if (Array.isArray(list)) {
        unlockedNodesByCube[cube.id] = [
          ...new Set(list.filter((id): id is string => typeof id === 'string' && validIds.has(id))),
        ];
      }
    }
  }

  return {
    beans,
    activeCubeId,
    unlockedCubes: [...unlockedCubes],
    podsByCube,
    unlockedNodesByCube,
  };
}

export function canUnlockCube(prog: ProgressionState, cubeId: string): boolean {
  const cube = getCosmicube(cubeId);
  if (!cube) return false;
  if (prog.unlockedCubes.includes(cubeId)) return false;
  return prog.beans >= cube.unlockCostBeans;
}

export function unlockCube(prog: ProgressionState, cubeId: string): ProgressionState | null {
  const cube = getCosmicube(cubeId);
  if (!cube || !canUnlockCube(prog, cubeId)) return null;
  return {
    ...prog,
    beans: prog.beans - cube.unlockCostBeans,
    unlockedCubes: [...prog.unlockedCubes, cubeId],
    activeCubeId: cubeId,
    podsByCube: {
      ...prog.podsByCube,
      [cubeId]: (prog.podsByCube[cubeId] ?? 0) + cube.starterPods,
    },
    unlockedNodesByCube: {
      ...prog.unlockedNodesByCube,
      [cubeId]: prog.unlockedNodesByCube[cubeId] ?? [],
    },
  };
}

export function activateCube(prog: ProgressionState, cubeId: string): ProgressionState {
  if (!prog.unlockedCubes.includes(cubeId)) return prog;
  return { ...prog, activeCubeId: cubeId };
}

export function canUnlockCubeNode(
  prog: ProgressionState,
  cubeId: string,
  nodeId: string,
): boolean {
  const cube = getCosmicube(cubeId);
  if (!cube || !prog.unlockedCubes.includes(cubeId)) return false;
  const node = cube.nodes.find((n) => n.id === nodeId);
  if (!node) return false;
  const unlocked = prog.unlockedNodesByCube[cubeId] ?? [];
  if (unlocked.includes(nodeId)) return false;
  const pods = prog.podsByCube[cubeId] ?? 0;
  if (pods < node.costPods) return false;
  if (node.parentIds.length === 0) return true;
  return node.parentIds.some((parentId) => unlocked.includes(parentId));
}

export function unlockCubeNode(
  prog: ProgressionState,
  cubeId: string,
  nodeId: string,
): ProgressionState | null {
  const cube = getCosmicube(cubeId);
  if (!cube || !canUnlockCubeNode(prog, cubeId, nodeId)) return null;
  const node = cube.nodes.find((n) => n.id === nodeId)!;
  const unlocked = prog.unlockedNodesByCube[cubeId] ?? [];
  return {
    ...prog,
    podsByCube: {
      ...prog.podsByCube,
      [cubeId]: (prog.podsByCube[cubeId] ?? 0) - node.costPods,
    },
    unlockedNodesByCube: {
      ...prog.unlockedNodesByCube,
      [cubeId]: [...unlocked, nodeId],
    },
  };
}

export function isCosmeticUnlocked(
  prog: ProgressionState,
  slot: CosmeticSlot,
  itemId: string,
): boolean {
  const item = getCosmeticItem(slot, itemId);
  if (item.starter) return true;
  for (const cube of COSMICUBES) {
    const unlocked = prog.unlockedNodesByCube[cube.id] ?? [];
    if (cube.nodes.some((n) => n.slot === slot && n.itemId === itemId && unlocked.includes(n.id))) {
      return true;
    }
  }
  return false;
}

export function findUnlockSourceForCosmetic(
  slot: CosmeticSlot,
  itemId: string,
): { cubeId: string; cubeName: string; nodeId: string; costPods: number } | null {
  for (const cube of COSMICUBES) {
    const node = cube.nodes.find((n) => n.slot === slot && n.itemId === itemId);
    if (node) {
      return {
        cubeId: cube.id,
        cubeName: cube.name,
        nodeId: node.id,
        costPods: node.costPods,
      };
    }
  }
  return null;
}

export function calculateMatchRewards(params: {
  didWin: boolean;
  tasksCompleted: number;
  ownRole: Role | null;
  activeCubeId: string | null;
}): MatchRewardSummary {
  const taskBonusBeans = Math.max(0, params.tasksCompleted) * 6;
  const roleWinBonus = params.didWin ? 25 : 0;
  const roleParticipate = params.ownRole === 'impostor' ? 10 : 0;
  const beans = 30 + roleWinBonus + taskBonusBeans + roleParticipate;

  const cube = getCosmicube(params.activeCubeId);
  if (!cube) {
    return { beans, pods: 0, cubeId: null, cubeName: null };
  }
  const pods = 25 + (params.didWin ? 20 : 0) + Math.max(0, params.tasksCompleted) * 8;
  return {
    beans,
    pods,
    cubeId: cube.id,
    cubeName: cube.name,
  };
}

export function applyMatchRewards(
  prog: ProgressionState,
  reward: MatchRewardSummary,
): ProgressionState {
  const nextPods = { ...prog.podsByCube };
  if (reward.cubeId && prog.unlockedCubes.includes(reward.cubeId)) {
    nextPods[reward.cubeId] = (nextPods[reward.cubeId] ?? 0) + reward.pods;
  }
  return {
    ...prog,
    beans: prog.beans + reward.beans,
    podsByCube: nextPods,
  };
}
