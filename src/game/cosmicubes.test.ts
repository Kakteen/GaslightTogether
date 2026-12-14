import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COSMETICS,
  isValidCosmeticLoadout,
  normalizeCosmeticLoadout,
} from './cosmetics';
import {
  activateCube,
  applyMatchRewards,
  calculateMatchRewards,
  canUnlockCube,
  canUnlockCubeNode,
  COSMICUBES,
  createInitialProgressionState,
  findUnlockSourceForCosmetic,
  isCosmeticUnlocked,
  normalizeProgressionState,
  unlockCube,
  unlockCubeNode,
} from './cosmicubes';

describe('cosmetics and Cosmicubes DAG progression', () => {
  it('initializes starter progression with Skeld Recruit Cube and starter cosmetics unlocked', () => {
    const prog = createInitialProgressionState();
    expect(prog.beans).toBe(300);
    expect(prog.activeCubeId).toBe('skeld-recruit');
    expect(prog.unlockedCubes).toEqual(['skeld-recruit']);
    expect(prog.podsByCube['skeld-recruit']).toBe(80);

    expect(isCosmeticUnlocked(prog, 'hat', 'none')).toBe(true);
    expect(isCosmeticUnlocked(prog, 'hat', 'astronaut-cap')).toBe(true);
    expect(isCosmeticUnlocked(prog, 'hat', 'leaf')).toBe(true);
    expect(isCosmeticUnlocked(prog, 'visor', 'shades')).toBe(true);
    expect(isCosmeticUnlocked(prog, 'skin', 'flight-suit')).toBe(true);
    expect(isCosmeticUnlocked(prog, 'nameplate', 'default')).toBe(true);
    expect(isCosmeticUnlocked(prog, 'nameplate', 'stars-drift')).toBe(false);
    expect(isCosmeticUnlocked(prog, 'pet', 'mini-bot')).toBe(false);
  });

  it('enforces branching DAG prerequisites and Pod costs when unlocking nodes', () => {
    let prog = createInitialProgressionState();

    // Child node cannot be unlocked before its parent
    expect(canUnlockCubeNode(prog, 'skeld-recruit', 'sr-chef')).toBe(false);
    expect(unlockCubeNode(prog, 'skeld-recruit', 'sr-chef')).toBeNull();

    // Root node can be unlocked using starter Pods (20 of 80)
    expect(canUnlockCubeNode(prog, 'skeld-recruit', 'sr-root')).toBe(true);
    prog = unlockCubeNode(prog, 'skeld-recruit', 'sr-root')!;
    expect(prog.podsByCube['skeld-recruit']).toBe(60);
    expect(isCosmeticUnlocked(prog, 'nameplate', 'stars-drift')).toBe(true);

    // Child node sr-chef now unlockable (cost 25 Pods -> 35 remaining)
    expect(canUnlockCubeNode(prog, 'skeld-recruit', 'sr-chef')).toBe(true);
    prog = unlockCubeNode(prog, 'skeld-recruit', 'sr-chef')!;
    expect(prog.podsByCube['skeld-recruit']).toBe(35);
    expect(isCosmeticUnlocked(prog, 'hat', 'chef')).toBe(true);

    // Next child sr-antenna costs 35 Pods -> 0 remaining
    prog = unlockCubeNode(prog, 'skeld-recruit', 'sr-antenna')!;
    expect(prog.podsByCube['skeld-recruit']).toBe(0);

    // Locked out once Pods are depleted
    expect(canUnlockCubeNode(prog, 'skeld-recruit', 'sr-bandage')).toBe(false);
    expect(unlockCubeNode(prog, 'skeld-recruit', 'sr-bandage')).toBeNull();
  });

  it('unlocks new Cosmicubes with Beans, activates them, and pays out match rewards', () => {
    let prog = createInitialProgressionState();

    // Unlock Mira Lab Cube (200 Beans)
    expect(canUnlockCube(prog, 'mira-lab')).toBe(true);
    expect(canUnlockCube(prog, 'polus-expedition')).toBe(false); // costs 350 > 300
    prog = unlockCube(prog, 'mira-lab')!;
    expect(prog.beans).toBe(100);
    expect(prog.activeCubeId).toBe('mira-lab');
    expect(prog.unlockedCubes).toContain('mira-lab');

    // Cannot unlock Mira node with 0 Lab Pods yet
    expect(canUnlockCubeNode(prog, 'mira-lab', 'ml-root')).toBe(false);

    // Switch active cube and calculate rewards
    prog = activateCube(prog, 'skeld-recruit');
    expect(prog.activeCubeId).toBe('skeld-recruit');

    const reward = calculateMatchRewards({
      didWin: true,
      tasksCompleted: 4,
      ownRole: 'crew',
      activeCubeId: 'mira-lab',
    });
    expect(reward.beans).toBe(30 + 25 + 24);
    expect(reward.pods).toBe(25 + 20 + 32);
    expect(reward.cubeId).toBe('mira-lab');

    prog = applyMatchRewards(prog, reward);
    expect(prog.beans).toBe(100 + reward.beans);
    expect(prog.podsByCube['mira-lab']).toBe(reward.pods);
    expect(canUnlockCubeNode(prog, 'mira-lab', 'ml-root')).toBe(true);
  });

  it('locates unlock sources and validates/normalizes cosmetic loadouts and progression JSON', () => {
    const botSource = findUnlockSourceForCosmetic('pet', 'mini-bot');
    expect(botSource).toEqual({
      cubeId: 'skeld-recruit',
      cubeName: 'Skeld Recruit Cube',
      nodeId: 'sr-bot',
      costPods: 75,
    });

    for (const cube of COSMICUBES) {
      expect(cube.nodes.length).toBeGreaterThanOrEqual(9);
    }

    expect(isValidCosmeticLoadout(DEFAULT_COSMETICS)).toBe(true);
    expect(isValidCosmeticLoadout({ ...DEFAULT_COSMETICS, hat: 'unknown-hat' })).toBe(false);
    expect(
      normalizeCosmeticLoadout({
        hat: 'chef',
        visor: 'invalid-visor',
        skin: 'captain',
        pet: 'ufo-drone',
      }),
    ).toEqual({
      hat: 'chef',
      visor: 'none',
      skin: 'captain',
      pet: 'ufo-drone',
      nameplate: 'default',
    });

    const normalizedProg = normalizeProgressionState({
      beans: -40,
      unlockedCubes: ['mira-lab', 'bogus'],
      activeCubeId: 'mira-lab',
      unlockedNodesByCube: { 'skeld-recruit': ['sr-root', 'bogus-node'] },
    });
    expect(normalizedProg.beans).toBe(300);
    expect(normalizedProg.unlockedCubes).toEqual(['skeld-recruit', 'mira-lab']);
    expect(normalizedProg.activeCubeId).toBe('mira-lab');
    expect(normalizedProg.unlockedNodesByCube['skeld-recruit']).toEqual(['sr-root']);
  });
});
