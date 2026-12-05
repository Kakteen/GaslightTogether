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
}
export interface GameMap {
  id: string;
  name: string;
  tileSize: number;
  width: number;
  height: number;
  emergencyButton: StationPoint;
  powerSwitch: StationPoint;
  securityTerminal?: StationPoint;
  adminTable?: StationPoint;
  cafeteriaSpawns: Vec2[];
  hullPolygon?: Vec2[];
  thrusters?: ThrusterPoint[];
  cameras?: SecurityCameraPoint[];
  rooms: MapRoom[];
  walkable: Rect[];
  walls: Rect[];
  tasks: TaskPoint[];
  vents: VentPoint[];
}

export const STATION_MAP: GameMap = mapData;
export const pixelWidth = (map: GameMap) => map.width * map.tileSize;
export const pixelHeight = (map: GameMap) => map.height * map.tileSize;

export function isTileWalkable(map: GameMap, tileX: number, tileY: number): boolean {
  return map.walkable.some(
    (rect) => tileX >= rect.x && tileY >= rect.y && tileX < rect.x + rect.w && tileY < rect.y + rect.h,
  );
}

export function isWalkable(map: GameMap, x: number, y: number, radius = 12): boolean {
  const tileX = x / map.tileSize;
  const tileY = y / map.tileSize;
  if (radius <= 0) return isTileWalkable(map, tileX, tileY);
  const rx = radius / map.tileSize;
  const ryTop = (radius + 3) / map.tileSize;
  const ryBottom = radius / map.tileSize;
  return [
    [tileX - rx, tileY],
    [tileX + rx, tileY],
    [tileX, tileY - ryTop],
    [tileX, tileY + ryBottom],
    [tileX - rx * 0.72, tileY - ryTop * 0.72],
    [tileX + rx * 0.72, tileY - ryTop * 0.72],
    [tileX - rx * 0.72, tileY + ryBottom * 0.72],
    [tileX + rx * 0.72, tileY + ryBottom * 0.72],
  ].every(([px, py]) => isTileWalkable(map, px, py));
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
  const steps = Math.max(1, Math.ceil(distance / (map.tileSize / 4)));
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    if (!isTileWalkable(map, (from.x + dx * t) / map.tileSize, (from.y + dy * t) / map.tileSize))
      return false;
  }
  return true;
}

export function roomNameById(map: GameMap, roomId: string): string {
  return map.rooms.find((room) => room.id === roomId)?.name ?? roomId;
}
