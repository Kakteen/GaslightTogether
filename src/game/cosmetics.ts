import type { CosmeticLoadout, CosmeticSlot } from './types';

export interface CosmeticItem {
  id: string;
  slot: CosmeticSlot;
  name: string;
  starter?: boolean;
  cubeId?: string;
  accent?: string;
  secondary?: string;
  description: string;
}

export const DEFAULT_COSMETICS: CosmeticLoadout = {
  hat: 'none',
  visor: 'none',
  skin: 'none',
  pet: 'none',
  nameplate: 'default',
};

export const HAT_ITEMS: CosmeticItem[] = [
  { id: 'none', slot: 'hat', name: 'None', starter: true, description: 'Clean helmet dome' },
  {
    id: 'astronaut-cap',
    slot: 'hat',
    name: 'Cadet Cap',
    starter: true,
    accent: '#38bdf8',
    description: 'Standard orbital crew cap',
  },
  {
    id: 'leaf',
    slot: 'hat',
    name: 'Sprout Leaf',
    starter: true,
    accent: '#4ade80',
    description: 'Fresh greenhouse seedling',
  },
  {
    id: 'chef',
    slot: 'hat',
    name: 'Chef Toque',
    cubeId: 'skeld-recruit',
    accent: '#f8fafc',
    description: 'Cafeteria culinary toque',
  },
  {
    id: 'antenna',
    slot: 'hat',
    name: 'Comms Antenna',
    cubeId: 'skeld-recruit',
    accent: '#38bdf8',
    description: 'Live telemetry receiver',
  },
  {
    id: 'mini-crew',
    slot: 'hat',
    name: 'Mini Crewmate',
    cubeId: 'skeld-recruit',
    accent: '#f06b55',
    description: 'Tiny passenger riding along',
  },
  {
    id: 'cherry',
    slot: 'hat',
    name: 'Double Cherry',
    cubeId: 'mira-lab',
    accent: '#ef4444',
    secondary: '#4ade80',
    description: 'Sweet hydroponic pair',
  },
  {
    id: 'explorer',
    slot: 'hat',
    name: 'Lab Goggles',
    cubeId: 'mira-lab',
    accent: '#fbbf24',
    secondary: '#38bdf8',
    description: 'Forehead-mounted field optics',
  },
  {
    id: 'halo',
    slot: 'hat',
    name: 'Orbital Halo',
    cubeId: 'mira-lab',
    accent: '#fde047',
    description: 'Floating golden ring',
  },
  {
    id: 'plasma-crest',
    slot: 'hat',
    name: 'Reactor Crest',
    cubeId: 'mira-lab',
    accent: '#a78bfa',
    description: 'Charged plasma fin',
  },
  {
    id: 'visor-horn',
    slot: 'hat',
    name: 'Snow Beanie',
    cubeId: 'polus-expedition',
    accent: '#ef4444',
    secondary: '#f8fafc',
    description: 'Warm Polus winter knit',
  },
  {
    id: 'viking',
    slot: 'hat',
    name: 'Polus Helm',
    cubeId: 'polus-expedition',
    accent: '#94a3b8',
    secondary: '#f8fafc',
    description: 'Horned outpost helmet',
  },
  {
    id: 'top-hat',
    slot: 'hat',
    name: 'Toppat Hat',
    cubeId: 'polus-expedition',
    accent: '#1e293b',
    secondary: '#fbbf24',
    description: 'Classic sky-clan cylinder',
  },
  {
    id: 'captain-cap',
    slot: 'hat',
    name: 'Airship Captain',
    cubeId: 'polus-expedition',
    accent: '#e2e8f0',
    secondary: '#eab308',
    description: 'High-command officer cap',
  },
  {
    id: 'crown',
    slot: 'hat',
    name: 'Royal Crown',
    cubeId: 'polus-expedition',
    accent: '#facc15',
    secondary: '#ef4444',
    description: 'Jeweled sovereign crown',
  },
];

export const VISOR_ITEMS: CosmeticItem[] = [
  { id: 'none', slot: 'visor', name: 'Clear Visor', starter: true, description: 'Standard glass' },
  {
    id: 'shades',
    slot: 'visor',
    name: 'Dark Shades',
    starter: true,
    accent: '#0f172a',
    description: 'Cool polarized sunglasses',
  },
  {
    id: 'bandage',
    slot: 'visor',
    name: 'MedBay Patch',
    cubeId: 'skeld-recruit',
    accent: '#fef3c7',
    description: 'Freshly applied bandage',
  },
  {
    id: 'blush',
    slot: 'visor',
    name: 'Rosy Tint',
    cubeId: 'skeld-recruit',
    accent: '#fb7185',
    description: 'Cheerful helmet glow',
  },
  {
    id: 'mask',
    slot: 'visor',
    name: 'Bio Mask',
    cubeId: 'mira-lab',
    accent: '#bae6fd',
    description: 'Cleanroom filtration mask',
  },
  {
    id: 'cyber-visor',
    slot: 'visor',
    name: 'Cyber Visor',
    cubeId: 'mira-lab',
    accent: '#38bdf8',
    description: 'Glowing neon targeting strip',
  },
  {
    id: 'scanner-hud',
    slot: 'visor',
    name: 'HUD Scouter',
    cubeId: 'mira-lab',
    accent: '#4ade80',
    description: 'Tactical readout lens',
  },
  {
    id: 'monocle',
    slot: 'visor',
    name: 'Gold Monocle',
    cubeId: 'polus-expedition',
    accent: '#facc15',
    description: 'Refined Toppat eyewear',
  },
  {
    id: 'star-glasses',
    slot: 'visor',
    name: 'Star Shades',
    cubeId: 'polus-expedition',
    accent: '#fbbf24',
    description: 'Showstopper star frames',
  },
];

export const SKIN_ITEMS: CosmeticItem[] = [
  { id: 'none', slot: 'skin', name: 'Standard Suit', starter: true, description: 'Clean spacewear' },
  {
    id: 'mechanic',
    slot: 'skin',
    name: 'Deck Mechanic',
    starter: true,
    accent: '#334155',
    secondary: '#f59e0b',
    description: 'Utility overalls & tool belt',
  },
  {
    id: 'security',
    slot: 'skin',
    name: 'Security Vest',
    cubeId: 'skeld-recruit',
    accent: '#1e293b',
    secondary: '#38bdf8',
    description: 'Armored patrol chestplate',
  },
  {
    id: 'med-coat',
    slot: 'skin',
    name: 'MedBay Coat',
    cubeId: 'mira-lab',
    accent: '#f1f5f9',
    secondary: '#2dd4bf',
    description: 'Clinical lab coat & badge',
  },
  {
    id: 'hazmat',
    slot: 'skin',
    name: 'Bio Hazmat',
    cubeId: 'mira-lab',
    accent: '#eab308',
    secondary: '#1e293b',
    description: 'Sealed specimen suit',
  },
  {
    id: 'explorer-vest',
    slot: 'skin',
    name: 'Field Parka',
    cubeId: 'polus-expedition',
    accent: '#b45309',
    secondary: '#fef3c7',
    description: 'Fur-trimmed tundra jacket',
  },
  {
    id: 'suit-tux',
    slot: 'skin',
    name: 'Toppat Tux',
    cubeId: 'polus-expedition',
    accent: '#0f172a',
    secondary: '#ef4444',
    description: 'Formal crimson-tie tuxedo',
  },
  {
    id: 'captain',
    slot: 'skin',
    name: 'Airship Admiral',
    cubeId: 'polus-expedition',
    accent: '#1e3a5f',
    secondary: '#facc15',
    description: 'Gold-epaulette flight coat',
  },
  {
    id: 'cyber-armor',
    slot: 'skin',
    name: 'Quantum Rig',
    cubeId: 'mira-lab',
    accent: '#312e81',
    secondary: '#a78bfa',
    description: 'Powered orbital exo-harness',
  },
];

export const PET_ITEMS: CosmeticItem[] = [
  { id: 'none', slot: 'pet', name: 'No Pet', starter: true, description: 'Solo patrol' },
  {
    id: 'mini-bot',
    slot: 'pet',
    name: 'Scrap Drone',
    cubeId: 'skeld-recruit',
    accent: '#94a3b8',
    secondary: '#38bdf8',
    description: 'Hovering maintenance bot',
  },
  {
    id: 'slime-blob',
    slot: 'pet',
    name: 'Lab Slime',
    cubeId: 'mira-lab',
    accent: '#4ade80',
    secondary: '#bbf7d0',
    description: 'Bouncy hydroponic buddy',
  },
  {
    id: 'squig-alien',
    slot: 'pet',
    name: 'Polus Larva',
    cubeId: 'polus-expedition',
    accent: '#f472b6',
    secondary: '#fbcfe8',
    description: 'Curious alien critter',
  },
  {
    id: 'astro-pup',
    slot: 'pet',
    name: 'Space Pup',
    cubeId: 'polus-expedition',
    accent: '#e2e8f0',
    secondary: '#38bdf8',
    description: 'Loyal helmeted hound',
  },
  {
    id: 'ufo-drone',
    slot: 'pet',
    name: 'Toppat Saucer',
    cubeId: 'polus-expedition',
    accent: '#64748b',
    secondary: '#facc15',
    description: 'Miniature cruising saucer',
  },
];

export const NAMEPLATE_ITEMS: CosmeticItem[] = [
  {
    id: 'default',
    slot: 'nameplate',
    name: 'Standard Slate',
    starter: true,
    accent: '#1e293b',
    secondary: '#475569',
    description: 'Clean metallic plate',
  },
  {
    id: 'skeld-hull',
    slot: 'nameplate',
    name: 'Skeld Hull',
    starter: true,
    accent: '#1e3a4c',
    secondary: '#38bdf8',
    description: 'Riveted spaceship bulkhead',
  },
  {
    id: 'stars-drift',
    slot: 'nameplate',
    name: 'Deep Starfield',
    cubeId: 'skeld-recruit',
    accent: '#090d1e',
    secondary: '#7dd3fc',
    description: 'Midnight orbital cosmos',
  },
  {
    id: 'reactor-core',
    slot: 'nameplate',
    name: 'Reactor Glow',
    cubeId: 'mira-lab',
    accent: '#112a3a',
    secondary: '#22d3ee',
    description: 'Charged manifold energy',
  },
  {
    id: 'mira-sky',
    slot: 'nameplate',
    name: 'Mira Clouds',
    cubeId: 'mira-lab',
    accent: '#312e81',
    secondary: '#c4b5fd',
    description: 'High-altitude twilight',
  },
  {
    id: 'polus-ice',
    slot: 'nameplate',
    name: 'Polus Frost',
    cubeId: 'polus-expedition',
    accent: '#134e4a',
    secondary: '#99f6e4',
    description: 'Crystalline tundra ridge',
  },
  {
    id: 'crimson-alert',
    slot: 'nameplate',
    name: 'Red Alert',
    cubeId: 'skeld-recruit',
    accent: '#450a0a',
    secondary: '#f87171',
    description: 'Emergency klaxon stripes',
  },
  {
    id: 'golden-crew',
    slot: 'nameplate',
    name: 'Toppat Gold',
    cubeId: 'polus-expedition',
    accent: '#422006',
    secondary: '#facc15',
    description: 'Gilded airship crest',
  },
];

export const COSMETICS_BY_SLOT: Record<CosmeticSlot, CosmeticItem[]> = {
  hat: HAT_ITEMS,
  visor: VISOR_ITEMS,
  skin: SKIN_ITEMS,
  pet: PET_ITEMS,
  nameplate: NAMEPLATE_ITEMS,
};

const VALID_IDS: Record<CosmeticSlot, Set<string>> = {
  hat: new Set(HAT_ITEMS.map((item) => item.id)),
  visor: new Set(VISOR_ITEMS.map((item) => item.id)),
  skin: new Set(SKIN_ITEMS.map((item) => item.id)),
  pet: new Set(PET_ITEMS.map((item) => item.id)),
  nameplate: new Set(NAMEPLATE_ITEMS.map((item) => item.id)),
};

export function isValidCosmeticId(slot: CosmeticSlot, id: unknown): id is string {
  return typeof id === 'string' && VALID_IDS[slot].has(id);
}

export function getCosmeticItem(slot: CosmeticSlot, id?: string | null): CosmeticItem {
  const list = COSMETICS_BY_SLOT[slot];
  return list.find((item) => item.id === id) ?? list[0]!;
}

export function normalizeCosmeticLoadout(raw?: Partial<CosmeticLoadout> | null): CosmeticLoadout {
  return {
    hat: isValidCosmeticId('hat', raw?.hat) ? raw.hat : DEFAULT_COSMETICS.hat,
    visor: isValidCosmeticId('visor', raw?.visor) ? raw.visor : DEFAULT_COSMETICS.visor,
    skin: isValidCosmeticId('skin', raw?.skin) ? raw.skin : DEFAULT_COSMETICS.skin,
    pet: isValidCosmeticId('pet', raw?.pet) ? raw.pet : DEFAULT_COSMETICS.pet,
    nameplate: isValidCosmeticId('nameplate', raw?.nameplate)
      ? raw.nameplate
      : DEFAULT_COSMETICS.nameplate,
  };
}

export function isValidCosmeticLoadout(value: unknown): value is CosmeticLoadout {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    isValidCosmeticId('hat', obj.hat) &&
    isValidCosmeticId('visor', obj.visor) &&
    isValidCosmeticId('skin', obj.skin) &&
    isValidCosmeticId('pet', obj.pet) &&
    isValidCosmeticId('nameplate', obj.nameplate)
  );
}
