import airshipMapData from '../maps/airship.json';
import dropshipMapData from '../maps/dropship.json';
import miraMapData from '../maps/mira.json';
import polusMapData from '../maps/polus.json';
import mapData from '../maps/station.json';
import type { MapId, SabotageKind, Vec2 } from './types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface MapRoom extends Rect {
  id: string;
  name: string;
  accent?: string;
  floorStyle?: string;
}
export interface StationPoint extends Vec2 {
  room: string;
}
export interface TaskPoint {
  id: string;
  name: string;
  room: string;
  type: string;
  pairGroup?: string;
  x: number;
  y: number;
}
export interface VentPoint extends Vec2 {
  id: string;
  room: string;
  links: string[];
}
export interface ThrusterPoint {
  x: number;
  y: number;
  h: number;
}
export interface SecurityCameraPoint {
  id: string;
  label: string;
  x: number;
  y: number;
  mountX: number;
  mountY: number;
  angle: number;
}
export type ObstacleShape = 'rect' | 'circle';
export type ObstacleKind =
  | 'emergency-table'
  | 'dining-table'
  | 'counter'
  | 'bed'
  | 'analyzer'
  | 'engine-core'
  | 'reactor-core'
  | 'desk'
  | 'server-rack'
  | 'generator'
  | 'crate'
  | 'drum'
  | 'admin-table'
  | 'gunner-station'
  | 'scrubber'
  | 'helm'
  | 'seat'
  | 'shields-core'
  | 'capacitor'
  | 'vitals-panel'
  | 'boiler-tank'
  | 'o2-tree'
  | 'specimen-tanks'
  | 'lava-pit'
  | 'snow-rock'
  | 'weather-node'
  | 'telescope'
  | 'planter'
  | 'gold-crate'
  | 'brig-cells'
  | 'weapons-rack'
  | 'couch'
  | 'bench'
  | (string & {});

export interface MapObstacle {
  id: string;
  room: string;
  kind: ObstacleKind;
  shape: ObstacleShape;
  x: number;
  y: number;
  w?: number;
  h?: number;
  r?: number;
  blocksVision: boolean;
}

export type MapEnvironment = 'space' | 'sky' | 'snow' | 'clouds';

export interface GameMap {
  id: string;
  name: string;
  environment?: MapEnvironment;
  tileSize: number;
  width: number;
  height: number;
  emergencyButton: StationPoint;
  powerSwitch: StationPoint;
  securityTerminal?: StationPoint;
  adminTable?: StationPoint;
  customizeLaptop?: StationPoint;
  cafeteriaSpawns: Vec2[];
  hullPolygon?: Vec2[];
  thrusters?: ThrusterPoint[];
  cameras?: SecurityCameraPoint[];
  rooms: MapRoom[];
  walkable: Rect[];
  walls: Rect[];
  obstacles?: MapObstacle[];
  tasks: TaskPoint[];
  vents: VentPoint[];
}

export const STATION_MAP: GameMap = { ...(mapData as GameMap), environment: 'space' };
export const DROPSHIP_MAP: GameMap = dropshipMapData as GameMap;
export const MIRA_MAP: GameMap = miraMapData as GameMap;
export const POLUS_MAP: GameMap = polusMapData as GameMap;
export const AIRSHIP_MAP: GameMap = airshipMapData as GameMap;

export const MAPS: Record<MapId, GameMap> = {
  skeld: STATION_MAP,
  mira: MIRA_MAP,
  polus: POLUS_MAP,
  airship: AIRSHIP_MAP,
};

export interface MapOption {
  id: MapId;
  name: string;
  subtitle: string;
  roomCount: number;
  accent: string;
  environment: MapEnvironment;
}

export const MAP_OPTIONS: MapOption[] = [
  {
    id: 'skeld',
    name: 'The Skeld',
    subtitle: 'Classic orbital starship with tight corridors',
    roomCount: STATION_MAP.rooms.length,
    accent: '#38bdf8',
    environment: 'space',
  },
  {
    id: 'mira',
    name: 'MIRA HQ',
    subtitle: 'High-altitude sky base with interconnected vents',
    roomCount: MIRA_MAP.rooms.length,
    accent: '#fbbf24',
    environment: 'sky',
  },
  {
    id: 'polus',
    name: 'Polus',
    subtitle: 'Frozen outpost with Lava Pit, Lab, Specimen & Office',
    roomCount: POLUS_MAP.rooms.length,
    accent: '#60a5fa',
    environment: 'snow',
  },
  {
    id: 'airship',
    name: 'The Airship',
    subtitle: 'Massive Toppat sky dreadnought with 16 chambers',
    roomCount: AIRSHIP_MAP.rooms.length,
    accent: '#f87171',
    environment: 'clouds',
  },
];

export function isMapId(value: unknown): value is MapId {
  return value === 'skeld' || value === 'mira' || value === 'polus' || value === 'airship';
}

export function getMapById(id?: string | null): GameMap {
  if (id === 'dropship') return DROPSHIP_MAP;
  if (isMapId(id)) return MAPS[id];
  return STATION_MAP;
}

export function isSabotageKind(value: unknown): value is SabotageKind {
  return value === 'lights' || value === 'reactor' || value === 'o2';
}

export interface SabotageStation {
  kind: SabotageKind;
  label: string;
  actionLabel: string;
  room: string;
  x: number;
  y: number;
}

export function getSabotageStation(map: GameMap, kind: SabotageKind): SabotageStation {
  if (kind === 'reactor') {
    const reactorTask =
      map.tasks.find(
        (t) =>
          t.id === 'reactor-keypad' ||
          t.id === 'mira-reactor' ||
          t.id === 'polus-lab-drill' ||
          t.id === 'polus-lab-scan' ||
          t.id === 'air-cockpit-chart',
      ) ?? map.tasks[0]!;
    return {
      kind: 'reactor',
      label:
        map.id === 'polus'
          ? 'Seismic Stabilizers'
          : map.id === 'airship'
            ? 'Avert Crash Course'
            : 'Reactor Meltdown',
      actionLabel:
        map.id === 'polus'
          ? 'Reset Stabilizer'
          : map.id === 'airship'
            ? 'Avert Crash'
            : 'Stabilize Reactor',
      room: reactorTask.room,
      x: reactorTask.x,
      y: reactorTask.y,
    };
  }
  if (kind === 'o2') {
    const o2Task =
      map.tasks.find(
        (t) =>
          t.id === 'o2-sequence' ||
          t.id === 'mira-o2' ||
          t.id === 'polus-o2-canister' ||
          t.id === 'air-records-o2',
      ) ?? map.tasks[map.tasks.length - 1]!;
    return {
      kind: 'o2',
      label: 'Oxygen Depletion',
      actionLabel: 'Restore O2',
      room: o2Task.room,
      x: o2Task.x,
      y: o2Task.y,
    };
  }
  return {
    kind: 'lights',
    label: 'Lights Sabotage',
    actionLabel: 'Fix Lights',
    room: map.powerSwitch.room,
    x: map.powerSwitch.x,
    y: map.powerSwitch.y,
  };
}

export function nearCustomizeLaptop(pos: Vec2): boolean {
  const laptop = DROPSHIP_MAP.customizeLaptop;
  if (!laptop) return false;
  return (
    Math.hypot(pos.x - laptop.x * DROPSHIP_MAP.tileSize, pos.y - laptop.y * DROPSHIP_MAP.tileSize) <= 78
  );
}

export const pixelWidth = (map: GameMap) => map.width * map.tileSize;
export const pixelHeight = (map: GameMap) => map.height * map.tileSize;

export function isTileWalkable(map: GameMap, tileX: number, tileY: number): boolean {
  return map.walkable.some(
    (rect) => tileX >= rect.x && tileY >= rect.y && tileX < rect.x + rect.w && tileY < rect.y + rect.h,
  );
}

export function hitsObstacle(map: GameMap, x: number, y: number, radius = 12): boolean {
  const obstacles = map.obstacles;
  if (!obstacles || obstacles.length === 0) return false;
  const tile = map.tileSize;
  const left = x - radius;
  const right = x + radius;
  const top = y - (radius > 0 ? radius + 3 : 0);
  const bottom = y + radius;

  for (const obs of obstacles) {
    if (obs.shape === 'circle') {
      const cx = obs.x * tile;
      const cy = obs.y * tile;
      const effR = (obs.r ?? 0) * tile + radius;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy < effR * effR) return true;
    } else {
      const ox1 = obs.x * tile;
      const oy1 = obs.y * tile;
      const ox2 = ox1 + (obs.w ?? 0) * tile;
      const oy2 = oy1 + (obs.h ?? 0) * tile;
      if (right > ox1 && left < ox2 && bottom > oy1 && top < oy2) return true;
    }
  }
  return false;
}

export function isWalkable(map: GameMap, x: number, y: number, radius = 12): boolean {
  const tileX = x / map.tileSize;
  const tileY = y / map.tileSize;
  if (radius <= 0) {
    return isTileWalkable(map, tileX, tileY) && !hitsObstacle(map, x, y, 0);
  }
  const rx = radius / map.tileSize;
  const ryTop = (radius + 3) / map.tileSize;
  const ryBottom = radius / map.tileSize;
  const floorClear = [
    [tileX - rx, tileY],
    [tileX + rx, tileY],
    [tileX, tileY - ryTop],
    [tileX, tileY + ryBottom],
    [tileX - rx * 0.72, tileY - ryTop * 0.72],
    [tileX + rx * 0.72, tileY - ryTop * 0.72],
    [tileX - rx * 0.72, tileY + ryBottom * 0.72],
    [tileX + rx * 0.72, tileY + ryBottom * 0.72],
  ].every(([px, py]) => isTileWalkable(map, px, py));

  if (!floorClear) return false;
  return !hitsObstacle(map, x, y, radius);
}

export function roomAt(map: GameMap, pos: Vec2): MapRoom | undefined {
  const x = pos.x / map.tileSize;
  const y = pos.y / map.tileSize;
  return map.rooms.find(
    (room) => x >= room.x && y >= room.y && x < room.x + room.w && y < room.y + room.h,
  );
}

/**
 * Computes intersection distance along ray (ox + cos*t, oy + sin*t) with rectangle [x1,x2] x [y1,y2].
 * Returns null if no intersection within [0, maxDist].
 */
export function rayRectIntersectionDist(
  ox: number,
  oy: number,
  cos: number,
  sin: number,
  maxDist: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number | null {
  let tMin = 0;
  let tMax = maxDist;

  if (Math.abs(cos) < 1e-8) {
    if (ox <= x1 || ox >= x2) return null;
  } else {
    const invD = 1 / cos;
    let t1 = (x1 - ox) * invD;
    let t2 = (x2 - ox) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(sin) < 1e-8) {
    if (oy <= y1 || oy >= y2) return null;
  } else {
    const invD = 1 / sin;
    let t1 = (y1 - oy) * invD;
    let t2 = (y2 - oy) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (tMin <= 0 || tMin >= maxDist) return null;
  return tMin;
}

function segmentIntersectsRect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const checks: Array<[number, number]> = [
    [-dx, ax - x1],
    [dx, x2 - ax],
    [-dy, ay - y1],
    [dy, y2 - ay],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) < 1e-8) {
      if (q <= 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 < t1 && t0 < 0.999 && t1 > 0.001;
}

export function lineVisible(map: GameMap, from: Vec2, to: Vec2): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(distance / (map.tileSize / 4)));
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    if (!isTileWalkable(map, (from.x + dx * t) / map.tileSize, (from.y + dy * t) / map.tileSize))
      return false;
  }

  const tile = map.tileSize;
  for (const obs of map.obstacles ?? []) {
    if (!obs.blocksVision) continue;
    if (obs.shape === 'rect') {
      const x1 = obs.x * tile;
      const y1 = obs.y * tile;
      const x2 = x1 + (obs.w ?? 0) * tile;
      const y2 = y1 + (obs.h ?? 0) * tile;
      if (segmentIntersectsRect(from.x, from.y, to.x, to.y, x1, y1, x2, y2)) {
        return false;
      }
    } else {
      const cx = obs.x * tile;
      const cy = obs.y * tile;
      const r = (obs.r ?? 0) * tile;
      if (distance > 1e-5) {
        const proj = Math.max(0, Math.min(1, ((cx - from.x) * dx + (cy - from.y) * dy) / (distance * distance)));
        const px = from.x + dx * proj;
        const py = from.y + dy * proj;
        if ((px - cx) * (px - cx) + (py - cy) * (py - cy) < r * r) return false;
      }
    }
  }
  return true;
}

export function roomNameById(map: GameMap, roomId: string): string {
  return map.rooms.find((room) => room.id === roomId)?.name ?? roomId;
}
