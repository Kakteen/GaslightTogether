import mapData from '../maps/station.json';
import type { Vec2 } from './types';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface MapRoom extends Rect {
  id: string;
  name: string;
}
export interface TaskPoint {
  id: string;
  name: string;
  room: string;
  type: string;
  x: number;
  y: number;
}
export interface VentPoint extends Vec2 {
  id: string;
  room: string;
  links: string[];
}
export interface GameMap {
  id: string;
  name: string;
  tileSize: number;
  width: number;
  height: number;
  rooms: MapRoom[];
  walkable: Rect[];
  walls: Rect[];
  tasks: TaskPoint[];
  vents: VentPoint[];
}

export const STATION_MAP: GameMap = mapData;
export const pixelWidth = (map: GameMap) => map.width * map.tileSize;
export const pixelHeight = (map: GameMap) => map.height * map.tileSize;

export function isWalkable(map: GameMap, x: number, y: number, radius = 10): boolean {
  const tileX = x / map.tileSize;
  const tileY = y / map.tileSize;
  return [
    [tileX - radius / map.tileSize, tileY],
    [tileX + radius / map.tileSize, tileY],
    [tileX, tileY - radius / map.tileSize],
    [tileX, tileY + radius / map.tileSize],
  ].every(([px, py]) =>
    map.walkable.some(
      (rect) => px >= rect.x && py >= rect.y && px < rect.x + rect.w && py < rect.y + rect.h,
    ),
  );
}

export function roomAt(map: GameMap, pos: Vec2): MapRoom | undefined {
  const x = pos.x / map.tileSize;
  const y = pos.y / map.tileSize;
  return map.rooms.find(
    (room) => x >= room.x && y >= room.y && x < room.x + room.w && y < room.y + room.h,
  );
}

export function lineVisible(map: GameMap, from: Vec2, to: Vec2): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  const steps = Math.ceil(distance / (map.tileSize / 3));
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    if (!isWalkable(map, from.x + dx * t, from.y + dy * t, 0)) return false;
  }
  return true;
}
