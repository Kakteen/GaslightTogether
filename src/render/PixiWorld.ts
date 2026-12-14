import { Application, Container, Graphics, Text } from 'pixi.js';
import {
  DROPSHIP_MAP,
  getMapById,
  getSabotageStation,
  isTileWalkable,
  isWalkable,
  pixelHeight,
  pixelWidth,
  rayRectIntersectionDist,
  STATION_MAP,
  type GameMap,
  type MapObstacle,
} from '../game/map';
import type { CosmeticLoadout, MapId, SabotageKind, Vec2 } from '../game/types';
import { THEMES, type ThemeDefinition } from '../ui/themes';

export interface DrawPlayer extends Vec2 {
  id: string;
  name: string;
  color: string;
  cosmetics?: CosmeticLoadout;
  alive: boolean;
  facing: number;
}
export interface DrawBody extends Vec2 {
  id: string;
  color: string;
  cosmetics?: CosmeticLoadout;
}
export interface WorldSnapshot {
  players: DrawPlayer[];
  bodies: DrawBody[];
  selfId: string;
  mapId?: MapId;
  vision: number;
  visionScale: number;
  speed: number;
  input: Vec2;
  localInput?: Vec2;
  ackSeq?: number;
  phase: string;
  assignedTasks: string[];
  completedTasks: string[];
  allies: string[];
  sabotageActive: boolean;
  sabotageKind?: SabotageKind | null;
  isImpostor: boolean;
  ventId?: string | null;
  ventTimeLeftMs?: number;
  camsActive?: boolean;
  spectateId?: string | null;
  inputDisabled?: boolean;
  joystickActive?: boolean;
  theme?: ThemeDefinition;
  showRoomLabels?: boolean;
  reducedMotion?: boolean;
  highContrastOutlines?: boolean;
}

interface ActorNode {
  container: Container;
  petGfx: Graphics;
  gfx: Graphics;
  label: Text;
  walkPhase: number;
  lastPos: Vec2;
  petPos: Vec2;
  lastDrawKey: string;
  lastPetKey: string;
  lastLabelText: string;
  lastLabelFill: string;
}

function darkenHex(hex: string, factor = 0.72): number {
  const clean = hex.replace('#', '');
  const r = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return (r << 16) | (g << 8) | b;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function cosmeticsKey(cosmetics?: CosmeticLoadout): string {
  if (!cosmetics) return 'none';
  return `${cosmetics.hat}:${cosmetics.visor}:${cosmetics.skin}:${cosmetics.pet}`;
}

export class PixiWorld {
  private readonly app = new Application();
  private readonly world = new Container();
  private readonly floor = new Graphics();
  private readonly propsLayer = new Graphics();
  private readonly animatedProps = new Graphics();
  private readonly labelsLayer = new Container();
  private readonly taskOverlay = new Graphics();
  private readonly actors = new Container();
  private readonly darkness = new Graphics();
  private readonly selfMask = new Graphics();
  private mounted = false;
  private currentMap: GameMap = STATION_MAP;
  private activeMapKey = 'skeld';
  private snapshot: WorldSnapshot = {
    players: [],
    bodies: [],
    selfId: '',
    mapId: 'skeld',
    vision: 240,
    visionScale: 1,
    speed: 165,
    input: { x: 0, y: 0 },
    phase: 'playing',
    assignedTasks: [],
    completedTasks: [],
    allies: [],
    sabotageActive: false,
    isImpostor: false,
    ventId: null,
    ventTimeLeftMs: 0,
  };
  private readonly actorNodes = new Map<string, ActorNode>();
  private readonly bodyGraphics = new Graphics();
  private readonly fxLayer = new Graphics();
  private keys = new Set<string>();
  private lastInput = 0;
  private lastStopSync = 0;
  private lastSentX = 0;
  private lastSentY = 0;
  private moving = false;
  private animTime = 0;
  private activeThemeId = 'aegis-orbital';
  private wallCorners: Vec2[] = [];
  private visionObstacles: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  private obsById = new Map<string, MapObstacle>(
    (STATION_MAP.obstacles ?? []).map((o) => [o.id, o]),
  );
  private localTrail: Array<{ at: number; x: number; y: number }> = [];
  private lastLocalMoveAt = 0;
  private lastServerMoveAt = 0;
  private lastMachineDrawAt = -1;
  private lastOverlayDrawAt = -1;
  private lastOverlayKey = '';
  private lastBodiesKey = '';
  private lastDarknessKey = '';
  private lastMaskAlive: boolean | null = null;
  private lastMaskX = NaN;
  private lastMaskY = NaN;
  private lastMaskRadius = NaN;
  private prevCompletedCount = 0;
  private prevMapForTasks = 'skeld';
  private lastFootstepAt = 0;
  private fxParticles: Array<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
    maxLife: number;
    size: number;
    color: string;
  }> = [];
  private readonly remoteTrack = new Map<
    string,
    {
      targetX: number;
      targetY: number;
      lastSnapX: number;
      lastSnapY: number;
      vx: number;
      vy: number;
      at: number;
    }
  >();

  private static readonly MOVE_KEYS = new Set([
    'w',
    'a',
    's',
    'd',
    'arrowup',
    'arrowdown',
    'arrowleft',
    'arrowright',
  ]);

  private readonly keyDown = (event: KeyboardEvent) => {
    if (this.snapshot.inputDisabled || isTypingTarget(event.target)) {
      this.clearKeys();
      return;
    }
    const key = event.key.toLowerCase();
    if (!PixiWorld.MOVE_KEYS.has(key)) return;
    this.keys.add(key);
  };
  private readonly keyUp = (event: KeyboardEvent) => {
    const key = event.key.toLowerCase();
    if (!PixiWorld.MOVE_KEYS.has(key)) return;
    this.keys.delete(key);
  };
  private readonly onBlur = () => {
    this.clearKeys();
  };
  private readonly onVisibilityChange = () => {
    if (document.hidden) this.clearKeys();
  };

  constructor(
    private readonly target: HTMLElement,
    private readonly onMove: (dx: number, dy: number) => void,
  ) {}

  private clearKeys(): void {
    if (this.keys.size > 0) this.keys.clear();
    if (this.moving || this.lastSentX !== 0 || this.lastSentY !== 0) {
      this.moving = false;
      this.lastSentX = 0;
      this.lastSentY = 0;
      this.onMove(0, 0);
    }
  }

  private resolveTargetMap(snap: WorldSnapshot): GameMap {
    return snap.phase === 'lobby' ? DROPSHIP_MAP : getMapById(snap.mapId);
  }

  private envBackgroundHex(map: GameMap, theme: ThemeDefinition): string {
    switch (map.environment) {
      case 'sky':
        return '#0f2342';
      case 'snow':
        return '#0f1b2b';
      case 'clouds':
        return '#161e36';
      default:
        return theme.world.spaceBg;
    }
  }

  async mount(): Promise<void> {
    if (this.mounted) return;
    await this.app.init({
      background: '#070b10',
      antialias: true,
      resizeTo: this.target,
      resolution: Math.min(devicePixelRatio || 1, 1.5),
      autoDensity: true,
    });
    this.target.appendChild(this.app.canvas);
    this.app.stage.addChild(this.world);
    this.actors.sortableChildren = true;
    this.world.addChild(
      this.floor,
      this.propsLayer,
      this.animatedProps,
      this.taskOverlay,
      this.labelsLayer,
      this.bodyGraphics,
      this.actors,
      this.fxLayer,
      this.darkness,
      this.selfMask,
    );
    this.darkness.setMask({ mask: this.selfMask, inverse: true });
    this.currentMap = this.resolveTargetMap(this.snapshot);
    this.activeMapKey = this.currentMap.id;
    this.obsById = new Map((this.currentMap.obstacles ?? []).map((o) => [o.id, o]));
    this.drawMap();
    this.app.canvas.setAttribute('aria-label', `Top down view of ${this.currentMap.name}`);
    window.addEventListener('keydown', this.keyDown);
    window.addEventListener('keyup', this.keyUp, true);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('contextmenu', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.app.ticker.add((ticker) => this.drawFrame(ticker.deltaMS));
    this.mounted = true;
  }

  update(snapshot: WorldSnapshot): void {
    const prevTheme = this.activeThemeId;
    const prevSelf = this.snapshot.players.find((player) => player.id === this.snapshot.selfId);
    const nextSelf = snapshot.players.find((player) => player.id === snapshot.selfId);
    if (
      nextSelf &&
      (!prevSelf ||
        Math.abs(nextSelf.x - prevSelf.x) > 0.25 ||
        Math.abs(nextSelf.y - prevSelf.y) > 0.25)
    ) {
      this.lastServerMoveAt = performance.now();
    }
    this.snapshot = snapshot;
    const targetMap = this.resolveTargetMap(snapshot);
    const nextThemeId = snapshot.theme?.id ?? 'aegis-orbital';
    const mapChanged = targetMap.id !== this.activeMapKey;
    const prevCount = this.prevCompletedCount;
    const sameMap = this.prevMapForTasks === targetMap.id;
    this.prevMapForTasks = targetMap.id;
    this.prevCompletedCount = snapshot.completedTasks.length;
    if (
      sameMap &&
      snapshot.phase === 'playing' &&
      !snapshot.reducedMotion &&
      snapshot.completedTasks.length > prevCount &&
      nextSelf
    ) {
      const selfNode = this.actorNodes.get(nextSelf.id);
      const bx = selfNode ? selfNode.lastPos.x : nextSelf.x;
      const by = selfNode ? selfNode.lastPos.y : nextSelf.y;
      for (let i = 0; i < 16; i += 1) {
        const ang = (i / 16) * Math.PI * 2;
        const spd = 45 + (i % 4) * 28;
        this.fxParticles.push({
          x: bx,
          y: by - 8,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 12,
          life: 0,
          maxLife: 650,
          size: i % 2 === 0 ? 3.5 : 2.5,
          color: i % 3 === 0 ? '#4ade80' : i % 3 === 1 ? '#fde047' : '#38bdf8',
        });
      }
    }

    if (mapChanged) {
      this.activeMapKey = targetMap.id;
      this.currentMap = targetMap;
      this.obsById = new Map((targetMap.obstacles ?? []).map((o) => [o.id, o]));
      this.remoteTrack.clear();
      this.localTrail = [];
      this.fxParticles = [];
      for (const node of this.actorNodes.values()) {
        const latest = snapshot.players.find((p) => p.id === node.label.text) ?? null;
        if (latest) {
          node.lastPos = { x: latest.x, y: latest.y };
        }
        node.petPos = { x: 0, y: 0 };
      }
      for (const player of snapshot.players) {
        const node = this.actorNodes.get(player.id);
        if (node) {
          node.lastPos = { x: player.x, y: player.y };
        }
      }
    }
    if (this.mounted && (nextThemeId !== prevTheme || mapChanged)) {
      this.activeThemeId = nextThemeId;
      const theme = snapshot.theme ?? THEMES['aegis-orbital'];
      this.app.renderer.background.color = this.envBackgroundHex(targetMap, theme);
      this.app.canvas.setAttribute('aria-label', `Top down view of ${targetMap.name}`);
      this.drawMap();
    }
    this.labelsLayer.visible = snapshot.showRoomLabels !== false;
    this.darkness.visible = snapshot.phase !== 'lobby';
    if (
      (snapshot.phase !== 'playing' && snapshot.phase !== 'lobby') ||
      snapshot.ventId ||
      snapshot.inputDisabled
    ) {
      this.clearKeys();
    }
  }

  destroy(): void {
    window.removeEventListener('keydown', this.keyDown);
    window.removeEventListener('keyup', this.keyUp, true);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('contextmenu', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.actorNodes.clear();
    this.remoteTrack.clear();
    this.localTrail = [];
    this.app.destroy(true, { children: true });
    this.target.replaceChildren();
    this.mounted = false;
  }

  private drawBackdrop(map: GameMap, theme: ThemeDefinition['world'], width: number, height: number): void {
    const bg = this.envBackgroundHex(map, { ...(this.snapshot.theme ?? THEMES['aegis-orbital']), world: theme });
    this.floor.rect(-360, -280, width + 720, height + 560).fill({ color: bg });

    if (map.environment === 'sky' || map.environment === 'clouds') {
      const cloudColor = map.environment === 'clouds' ? '#dbeafe' : '#e0f2fe';
      const cloudAccent = map.environment === 'clouds' ? '#fca5a5' : '#93c5fd';
      for (let i = 0; i < 36; i += 1) {
        const cx = ((i * 389) % (width + 520)) - 260;
        const cy = ((i * 271) % (height + 420)) - 210;
        const rx = 70 + (i % 4) * 34;
        const ry = 26 + (i % 3) * 14;
        this.floor.ellipse(cx, cy, rx, ry).fill({ color: cloudColor, alpha: 0.08 + (i % 3) * 0.03 });
        this.floor.ellipse(cx + 28, cy + 8, rx * 0.65, ry * 0.7).fill({ color: cloudAccent, alpha: 0.06 });
      }
      return;
    }

    if (map.environment === 'snow') {
      for (let i = 0; i < 42; i += 1) {
        const sx = ((i * 337) % (width + 520)) - 260;
        const sy = ((i * 293) % (height + 400)) - 200;
        const rx = 44 + (i % 5) * 24;
        const ry = 20 + (i % 4) * 11;
        this.floor.ellipse(sx, sy, rx, ry).fill({ color: '#cbd5e1', alpha: 0.09 });
        if (i % 5 === 0) {
          this.floor.circle(sx - 12, sy + 6, 6 + (i % 3) * 4).fill({ color: '#64748b', alpha: 0.14 });
        }
      }
      return;
    }

    // Deep space starfield (The Skeld & Dropship)
    for (let i = 0; i < 240; i += 1) {
      const sx = ((i * 419) % (width + 480)) - 240;
      const sy = ((i * 643) % (height + 360)) - 180;
      const sr = i % 9 === 0 ? 1.8 : i % 3 === 0 ? 1.2 : 0.75;
      const starCol = i % 11 === 0 ? '#a9d6ff' : i % 7 === 0 ? '#ffe7ba' : '#eaf2f7';
      this.floor.circle(sx, sy, sr).fill({ color: starCol, alpha: i % 4 === 0 ? 0.6 : 0.25 });
    }
  }

  private drawMap(): void {
    const map = this.currentMap;
    const theme = (this.snapshot.theme ?? THEMES['aegis-orbital']).world;
    const tile = map.tileSize;
    const width = pixelWidth(map);
    const height = pixelHeight(map);

    this.floor.clear();
    this.propsLayer.clear();
    this.labelsLayer.removeChildren().forEach((child) => child.destroy());
    this.wallCorners = this.computeWallCorners(map, tile);
    this.visionObstacles = (map.obstacles ?? [])
      .filter((obs) => obs.blocksVision && obs.shape === 'rect')
      .map((obs) => ({
        x1: obs.x * tile,
        y1: obs.y * tile,
        x2: (obs.x + (obs.w ?? 0)) * tile,
        y2: (obs.y + (obs.h ?? 0)) * tile,
      }));
    this.lastMachineDrawAt = -1;
    this.lastOverlayDrawAt = -1;
    this.lastOverlayKey = '';
    this.lastBodiesKey = '';
    this.lastDarknessKey = '';
    this.lastMaskAlive = null;

    // 1. Environment backdrop
    this.drawBackdrop(map, theme, width, height);

    // 2. Sculpted exterior hull / outpost perimeter
    if (map.hullPolygon && map.hullPolygon.length >= 3) {
      const pts = map.hullPolygon.flatMap((pt) => [pt.x * tile, pt.y * tile]);
      const hullFill =
        map.environment === 'snow'
          ? '#1a2736'
          : map.environment === 'sky'
            ? '#223044'
            : map.environment === 'clouds'
              ? '#2e2736'
              : theme.hullColor;
      this.floor
        .poly(pts)
        .fill({ color: '#070b0f' })
        .stroke({ color: '#030608', width: 20, join: 'round' });
      this.floor
        .poly(pts)
        .fill({ color: hullFill })
        .stroke({ color: '#0b1015', width: 7, join: 'round' });
      this.floor.poly(pts).stroke({ color: theme.wallTrim, width: 2.2, alpha: 0.52, join: 'round' });

      if (map.id === 'skeld') {
        const seamColor = '#0b1015';
        this.floor
          .moveTo(17.8 * tile, 5.2 * tile)
          .lineTo(17.8 * tile, 40.5 * tile)
          .stroke({ color: seamColor, width: 2.2, alpha: 0.42 });
        this.floor
          .moveTo(28.4 * tile, 5.2 * tile)
          .lineTo(28.4 * tile, 40.5 * tile)
          .stroke({ color: seamColor, width: 1.8, alpha: 0.26 });
        this.floor
          .moveTo(43.6 * tile, 5.2 * tile)
          .lineTo(43.6 * tile, 40.5 * tile)
          .stroke({ color: seamColor, width: 1.8, alpha: 0.26 });
        this.floor
          .moveTo(51.4 * tile, 5.2 * tile)
          .lineTo(52.8 * tile, 38.4 * tile)
          .stroke({ color: seamColor, width: 2.2, alpha: 0.42 });
        this.floor
          .moveTo(62.4 * tile, 2.5 * tile)
          .lineTo(62.4 * tile, 38.3 * tile)
          .stroke({ color: seamColor, width: 2, alpha: 0.34 });
        this.floor
          .moveTo(4.2 * tile, 14.3 * tile)
          .lineTo(17.8 * tile, 14.3 * tile)
          .moveTo(4.2 * tile, 28.7 * tile)
          .lineTo(17.8 * tile, 28.7 * tile)
          .stroke({ color: theme.wallTrim, width: 1.5, alpha: 0.24 });

        this.floor
          .poly([
            67.2 * tile,
            17.0 * tile,
            69.1 * tile,
            17.6 * tile,
            69.1 * tile,
            22.4 * tile,
            67.2 * tile,
            23.0 * tile,
          ])
          .fill({ color: '#1b3d54' })
          .stroke({ color: '#7dd3fc', width: 2, alpha: 0.72, join: 'round' });

        for (const barrelOff of [5.8, 7.6]) {
          const bx = (62.8 + (barrelOff - 5.8) * 1.1) * tile;
          const by = barrelOff * tile;
          this.floor
            .roundRect(bx, by, 26, 8, 3)
            .fill({ color: '#42525e' })
            .stroke({ color: '#090d11', width: 2 });
          this.floor.circle(bx + 25, by + 4, 2.8).fill({ color: '#f87171', alpha: 0.85 });
        }

        for (const beacon of [
          { x: 6.2, y: 2.4, color: '#ef4444' },
          { x: 30.1, y: 2.2, color: '#ef4444' },
          { x: 62.3, y: 2.5, color: '#22c55e' },
          { x: 62.3, y: 38.3, color: '#ef4444' },
          { x: 6.2, y: 40.4, color: '#22c55e' },
          { x: 52.0, y: 45.0, color: '#22c55e' },
        ]) {
          this.floor
            .circle(beacon.x * tile, beacon.y * tile, 4.2)
            .fill({ color: beacon.color, alpha: 0.85 })
            .stroke({ color: '#070b0f', width: 1.5 });
        }
      }
    }

    // Thruster nacelles (Skeld, Dropship, Airship)
    for (const thr of map.thrusters ?? []) {
      const rightFacing = thr.x > map.width * 0.5;
      const tx = thr.x * tile;
      const ty = thr.y * tile;
      const th = thr.h * tile;
      const dir = rightFacing ? 1 : -1;
      this.floor
        .roundRect(rightFacing ? tx - 4 : tx - 24, ty - th / 2 - 4, 28, th + 8, 7)
        .fill({ color: '#27313b' })
        .stroke({ color: '#090d11', width: 3.5 });
      this.floor
        .poly([
          tx + dir * 20,
          ty - th * 0.42,
          tx + dir * 44,
          ty - th * 0.54,
          tx + dir * 44,
          ty + th * 0.54,
          tx + dir * 20,
          ty + th * 0.42,
        ])
        .fill({ color: '#1b232b' })
        .stroke({ color: '#090d11', width: 3.5, join: 'round' });
      this.floor
        .roundRect(rightFacing ? tx + 16 : tx - 28, ty - th * 0.36, 12, th * 0.72, 3)
        .fill({ color: '#475569' })
        .stroke({ color: theme.wallTrim, width: 1.5, alpha: 0.6 });
    }

    // 3. Walkable floor deck tiles
    const baseFloorA = map.environment === 'snow' ? '#495a6e' : theme.floorA;
    const baseFloorB = map.environment === 'snow' ? '#425264' : theme.floorB;
    for (let ty = 0; ty < map.height; ty += 1) {
      for (let tx = 0; tx < map.width; tx += 1) {
        if (!isTileWalkable(map, tx + 0.5, ty + 0.5)) continue;
        const x = tx * tile;
        const y = ty * tile;
        const checker = (tx + ty) % 2 === 0;
        this.floor.rect(x, y, tile, tile).fill({ color: checker ? baseFloorA : baseFloorB });
        this.floor
          .rect(x, y, tile, tile)
          .stroke({ color: theme.floorGrid, width: 1, alpha: 0.5 });
      }
    }

    // 4. Per-room floor treatments & room labels
    for (const room of map.rooms) {
      const rx = room.x * tile;
      const ry = room.y * tile;
      const rw = room.w * tile;
      const rh = room.h * tile;
      const style = room.floorStyle ?? 'metal';

      if (room.id === 'medbay' || room.id === 'medical' || style === 'medbay') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#4a8a92', alpha: 0.34 });
        if (room.id === 'decon') {
          for (let dx = rx + 18; dx < rx + rw - 18; dx += 22) {
            this.floor
              .roundRect(dx, ry + 10, 10, rh - 20, 3)
              .fill({ color: '#134e4a', alpha: 0.55 })
              .stroke({ color: '#2dd4bf', width: 1.4, alpha: 0.65 });
          }
        } else {
          this.floor
            .rect(rx + rw / 2 - 12, ry + rh / 2 - 30, 24, 60)
            .fill({ color: '#bae6fd', alpha: 0.14 });
          this.floor
            .rect(rx + rw / 2 - 30, ry + rh / 2 - 12, 60, 24)
            .fill({ color: '#bae6fd', alpha: 0.14 });
        }
      } else if (room.id === 'o2' || style === 'o2') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#3b8274', alpha: 0.32 });
        if (room.id === 'greenhouse') {
          for (let gx = rx + 16; gx < rx + rw - 16; gx += 44) {
            this.floor.moveTo(gx, ry + 6).lineTo(gx, ry + rh - 6).stroke({ color: '#86efac', width: 1.2, alpha: 0.22 });
          }
        }
      } else if (room.id === 'courtyard' || room.id === 'snowyard' || style === 'snow') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#cbd5e1', alpha: 0.36 });
        if (map.id === 'polus') {
          // Packed stone walkways connecting Polus compound buildings
          const pathCol = '#64748b';
          this.floor.roundRect(24.5 * tile, 16 * tile, 3 * tile, 16.5 * tile, 10).fill({ color: pathCol, alpha: 0.28 });
          this.floor.roundRect(16 * tile, 26.5 * tile, 31 * tile, 2.8 * tile, 10).fill({ color: pathCol, alpha: 0.25 });
          this.floor.roundRect(16 * tile, 18 * tile, 12 * tile, 2.2 * tile, 8).fill({ color: pathCol, alpha: 0.2 });
          // Snowdrifts
          for (const [sx, sy, sr] of [
            [18.5, 22.5, 22],
            [33.5, 19.5, 26],
            [27.5, 29.8, 24],
            [44.2, 28.8, 20],
          ] as const) {
            this.floor.ellipse(sx * tile, sy * tile, sr, sr * 0.55).fill({ color: '#f1f5f9', alpha: 0.24 });
          }
        }
      } else if (room.id === 'storage' || room.id === 'vault' || room.id === 'cargo' || style === 'storage') {
        const floorFill = room.id === 'vault' ? '#7c6228' : '#7d634a';
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: floorFill, alpha: 0.28 });
        this.floor
          .roundRect(rx + 20, ry + 20, rw - 40, rh - 40, 8)
          .stroke({ color: '#eab308', width: 2, alpha: 0.24 });
      } else if (room.id === 'admin' || room.id === 'records') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#4f7352', alpha: 0.3 });
        this.floor
          .roundRect(rx + 14, ry + 14, rw - 28, rh - 28, 6)
          .stroke({ color: '#a3e635', width: 1.5, alpha: 0.26 });
      } else if (room.id === 'communications') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#584c6e', alpha: 0.28 });
      } else if (style === 'hazard') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#37414a', alpha: 0.32 });
        for (let sx = rx + 10; sx < rx + rw - 16; sx += 18) {
          this.floor
            .moveTo(sx, ry + 6)
            .lineTo(sx + 8, ry + 14)
            .stroke({ color: '#eab308', width: 3, alpha: 0.45 });
        }
      } else if (room.id === 'cafeteria' || room.id === 'meeting' || room.id === 'office' || room.id === 'mainhall') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#8ea1b0', alpha: 0.2 });
        if (room.id === 'mainhall') {
          // Crimson Toppat carpet runner
          this.floor
            .roundRect(rx + 22, ry + rh * 0.34, rw - 44, rh * 0.32, 6)
            .fill({ color: '#991b1b', alpha: 0.42 })
            .stroke({ color: '#facc15', width: 1.5, alpha: 0.38 });
        } else if (room.id === 'meeting') {
          this.floor
            .roundRect(rx + rw * 0.2, ry + rh * 0.28, rw * 0.6, rh * 0.44, 12)
            .fill({ color: '#6b4226', alpha: 0.26 })
            .stroke({ color: '#fbbf24', width: 1.5, alpha: 0.3 });
        } else {
          this.floor
            .circle(rx + rw / 2, ry + rh / 2, Math.min(rw, rh) * 0.26)
            .fill({ color: '#6b7d8c', alpha: 0.2 })
            .stroke({ color: '#cbd5e1', width: 2, alpha: 0.24 });
        }
      } else if (room.id === 'gap') {
        // Airship Gap Room sky chasm with central steel platform bridge
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#2b3847', alpha: 0.32 });
        this.floor
          .roundRect(rx + rw * 0.28, ry + 18, rw * 0.44, rh - 36, 8)
          .fill({ color: '#102033', alpha: 0.78 })
          .stroke({ color: '#38bdf8', width: 1.8, alpha: 0.45 });
        this.floor
          .roundRect(rx + 18, ry + rh * 0.36, rw - 36, rh * 0.28, 4)
          .fill({ color: '#475569', alpha: 0.85 })
          .stroke({ color: '#eab308', width: 2, alpha: 0.7 });
      } else if (room.id === 'shields') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#394c70', alpha: 0.26 });
      } else if (room.id === 'navigation' || style === 'navigation') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#2b3e52', alpha: 0.3 });
      } else {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#45515c', alpha: 0.2 });
      }

      this.floor
        .roundRect(rx + 4, ry + 4, rw - 8, rh - 8, 6)
        .stroke({ color: room.accent ?? '#98aebf', width: 1.5, alpha: 0.32 });

      const label = new Text({
        text: room.name.toUpperCase(),
        style: {
          fontFamily: 'JetBrains Mono, monospace',
          fontSize: 10.5,
          fontWeight: '700',
          fill: theme.labelColor,
          letterSpacing: 1.5,
          stroke: { color: '#090e13', width: 3 },
        },
      });
      const labelYOffset =
        map.id === 'skeld' && (room.id === 'security' || room.id === 'o2')
          ? 36
          : map.id === 'skeld' && (room.id === 'cafeteria' || room.id === 'admin')
            ? 25
            : 12;
      label.position.set(rx + rw / 2, ry + labelYOffset);
      label.anchor.set(0.5, 0);
      label.alpha = 0.92;
      this.labelsLayer.addChild(label);
    }

    // 5. Extruded 3D walls around walkable edges
    for (let ty = 0; ty < map.height; ty += 1) {
      for (let tx = 0; tx < map.width; tx += 1) {
        if (!isTileWalkable(map, tx + 0.5, ty + 0.5)) continue;
        const x = tx * tile;
        const y = ty * tile;
        const topVoid = !isTileWalkable(map, tx + 0.5, ty - 0.5);
        const bottomVoid = !isTileWalkable(map, tx + 0.5, ty + 1.5);
        const leftVoid = !isTileWalkable(map, tx - 0.5, ty + 0.5);
        const rightVoid = !isTileWalkable(map, tx + 1.5, ty + 0.5);

        if (topVoid) {
          this.floor.rect(x - 3, y - 18, tile + 6, 12).fill({ color: theme.wallFill });
          this.floor.rect(x, y - 6, tile, 6).fill({ color: '#394552' });
          this.floor.moveTo(x, y).lineTo(x + tile, y).stroke({ color: '#0b1014', width: 2.2 });
          this.floor
            .moveTo(x - 1, y - 18)
            .lineTo(x + tile + 1, y - 18)
            .stroke({ color: theme.wallTrim, width: 2, alpha: 0.7 });
        }
        if (bottomVoid) {
          this.floor.rect(x - 4, y + tile - 2, tile + 8, 12).fill({ color: theme.wallFill });
          this.floor
            .moveTo(x, y + tile - 2)
            .lineTo(x + tile, y + tile - 2)
            .stroke({ color: theme.wallTrim, width: 2.2, alpha: 0.75 });
          this.floor
            .moveTo(x - 4, y + tile + 10)
            .lineTo(x + tile + 4, y + tile + 10)
            .stroke({ color: '#0b1014', width: 2.5 });
        }
        if (leftVoid) {
          this.floor.rect(x - 11, y - 4, 11, tile + 8).fill({ color: theme.wallFill });
          this.floor
            .moveTo(x, y)
            .lineTo(x, y + tile)
            .stroke({ color: theme.wallTrim, width: 2.2, alpha: 0.75 });
          this.floor
            .moveTo(x - 11, y - 4)
            .lineTo(x - 11, y + tile + 4)
            .stroke({ color: '#0b1014', width: 2.5 });
        }
        if (rightVoid) {
          this.floor.rect(x + tile, y - 4, 11, tile + 8).fill({ color: theme.wallFill });
          this.floor
            .moveTo(x + tile, y)
            .lineTo(x + tile, y + tile)
            .stroke({ color: theme.wallTrim, width: 2.2, alpha: 0.75 });
          this.floor
            .moveTo(x + tile + 11, y - 4)
            .lineTo(x + tile + 11, y + tile + 4)
            .stroke({ color: '#0b1014', width: 2.5 });
        }
      }
    }

    this.drawRoomProps(map, tile);
  }

  private drawRoomProps(map: GameMap, tile: number): void {
    if (map.id === 'skeld') {
      this.drawSkeldProps(map, tile);
      return;
    }

    const p = this.propsLayer;

    if (map.id === 'dropship') {
      // Launch hatch chevrons on east bulkhead & nose cockpit window
      for (let i = 0; i < 6; i += 1) {
        p.rect(19.2 * tile, (6.2 + i * 0.95) * tile, 1.5 * tile, 12).fill({
          color: i % 2 === 0 ? '#eab308' : '#1e293b',
          alpha: 0.72,
        });
      }
      p.circle(12 * tile, 9 * tile, 42)
        .fill({ color: '#1b2836', alpha: 0.55 })
        .stroke({ color: '#38bdf8', width: 2, alpha: 0.45 });
      p.circle(12 * tile, 9 * tile, 28).stroke({ color: '#94a3b8', width: 1.5, alpha: 0.35 });

      for (const obs of map.obstacles ?? []) {
        const ox = obs.x * tile;
        const oy = obs.y * tile;
        const ow = (obs.w ?? 1.5) * tile;
        const oh = (obs.h ?? 1.2) * tile;
        if (obs.id === 'obs-drop-laptop') {
          p.roundRect(ox, oy, ow, oh, 6)
            .fill({ color: '#273847' })
            .stroke({ color: '#0b1014', width: 2.5 });
          p.roundRect(ox + ow * 0.28, oy + 6, ow * 0.44, oh - 12, 4)
            .fill({ color: '#0f2738' })
            .stroke({ color: '#38bdf8', width: 2 });
        } else if (obs.kind === 'bench') {
          p.roundRect(ox, oy, ow, oh, 5)
            .fill({ color: '#263442' })
            .stroke({ color: '#0b1014', width: 2.2 });
          for (let s = 8; s < ow - 16; s += 28) {
            p.roundRect(ox + s, oy + 4, 20, oh - 8, 3)
              .fill({ color: '#475569' })
              .stroke({ color: '#0b1014', width: 1.5 });
          }
        } else {
          p.roundRect(ox, oy, ow, oh, 5)
            .fill({ color: '#7c5838' })
            .stroke({ color: '#0b1014', width: 2.4 });
          p.moveTo(ox + 6, oy + 6)
            .lineTo(ox + ow - 6, oy + oh - 6)
            .moveTo(ox + ow - 6, oy + 6)
            .lineTo(ox + 6, oy + oh - 6)
            .stroke({ color: '#0b1014', width: 1.8, alpha: 0.45 });
        }
      }

      if (map.customizeLaptop) {
        const lx = map.customizeLaptop.x * tile;
        const ly = map.customizeLaptop.y * tile;
        p.roundRect(lx - 26, ly - 16, 52, 32, 8)
          .fill({ color: '#0e2938', alpha: 0.72 })
          .stroke({ color: '#38bdf8', width: 2, alpha: 0.85 });
      }
      return;
    }

    // Authentic rich map props & machines for Polus, MIRA HQ, and The Airship
    if (map.id === 'polus') {
      // Polus Dropship exterior nose engines & struts at top-left
      for (const nx of [21.8, 30.2]) {
        p.roundRect(nx * tile - 14, 1.4 * tile, 28, 34, 6)
          .fill({ color: '#27313b' })
          .stroke({ color: '#0b1014', width: 2.8 });
        p.roundRect(nx * tile - 9, 1.15 * tile, 18, 14, 4)
          .fill({ color: '#475569' })
          .stroke({ color: '#38bdf8', width: 1.5, alpha: 0.65 });
      }
      // Outdoor snow-dusted pines & compound lamps in Snow Yard
      for (const [px, py] of [
        [17.6, 17.5],
        [45.4, 17.6],
        [17.8, 31.4],
        [45.2, 31.4],
      ] as const) {
        const tx = px * tile;
        const ty = py * tile;
        p.circle(tx, ty + 3, 13).fill({ color: '#0b1014', alpha: 0.25 });
        p.circle(tx, ty, 11).fill({ color: '#14532d' }).stroke({ color: '#0b1014', width: 2 });
        p.circle(tx - 2, ty - 2, 6).fill({ color: '#e2e8f0', alpha: 0.72 });
      }
      // Exterior Satellite Dish south of Comms
      p.circle(32 * tile, 44.3 * tile, 18)
        .fill({ color: '#334155' })
        .stroke({ color: '#0b1014', width: 2.4 });
      p.circle(32 * tile, 44.3 * tile, 11)
        .fill({ color: '#94a3b8' })
        .stroke({ color: '#475569', width: 1.5 });
    }

    if (map.id === 'mira') {
      // Sky Balcony brass safety railing along south edge
      p.rect(48.3 * tile, 42.65 * tile, 9.4 * tile, 5)
        .fill({ color: '#cbd5e1' })
        .stroke({ color: '#0b1014', width: 1.5 });
      // MIRA Launchpad yellow landing ring
      p.circle(9 * tile, 36 * tile, 36).stroke({ color: '#facc15', width: 2.5, alpha: 0.45 });
    }

    if (map.id === 'airship') {
      // Airship Meeting Room long mahogany conference table overlay
      const mx = map.emergencyButton.x * tile;
      const my = map.emergencyButton.y * tile;
      p.roundRect(mx - 88, my - 26, 176, 52, 16)
        .fill({ color: '#6b3e26' })
        .stroke({ color: '#0b1014', width: 2.8 });
      p.roundRect(mx - 80, my - 20, 160, 40, 12).stroke({ color: '#d97706', width: 1.5, alpha: 0.45 });
      for (let i = -3; i <= 3; i += 1) {
        if (i === 0) continue;
        p.circle(mx + i * 24, my - 33, 6.5).fill({ color: '#991b1b' }).stroke({ color: '#0b1014', width: 1.8 });
        p.circle(mx + i * 24, my + 33, 6.5).fill({ color: '#991b1b' }).stroke({ color: '#0b1014', width: 1.8 });
      }
    }

    for (const obs of map.obstacles ?? []) {
      this.drawRichObstacle(p, obs, tile, map);
    }

    // Emergency Meeting Button pedestal
    const btnX = map.emergencyButton.x * tile;
    const btnY = map.emergencyButton.y * tile;
    p.roundRect(btnX - 15, btnY - 15, 30, 30, 7)
      .fill({ color: '#1e293b' })
      .stroke({ color: '#0b1014', width: 2 });
    p.circle(btnX, btnY, 9.5).fill({ color: '#e63946' }).stroke({ color: '#ffd6d9', width: 2 });

    // Scan floor pads
    for (const task of map.tasks) {
      if (task.type === 'scan') {
        const mx = task.x * tile;
        const my = task.y * tile;
        p.roundRect(mx - 24, my - 18, 48, 36, 8)
          .fill({ color: '#13272e' })
          .stroke({ color: '#2dd4bf', width: 1.8, alpha: 0.85 });
      }
    }

    // Vents
    for (const vent of map.vents) {
      const vx = vent.x * tile;
      const vy = vent.y * tile;
      p.roundRect(vx - 16, vy - 12, 32, 24, 4)
        .fill({ color: '#45535e' })
        .stroke({ color: '#0b1014', width: 2.2 });
      p.roundRect(vx - 12, vy - 8, 24, 16, 2).fill({ color: '#1b242b' });
      for (let s = -8; s <= 8; s += 4) {
        p.moveTo(vx + s, vy - 7).lineTo(vx + s, vy + 7).stroke({ color: '#7d8e9c', width: 2 });
      }
    }

    // Cameras
    for (const cam of map.cameras ?? []) {
      const mx = cam.mountX * tile;
      const my = cam.mountY * tile;
      const rad = (cam.angle * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const tx = (lx: number, ly: number) => mx + lx * cos - ly * sin;
      const ty = (lx: number, ly: number) => my + lx * sin + ly * cos;
      p.circle(mx, my, 5.5).fill({ color: '#334155' }).stroke({ color: '#0b1014', width: 1.8 });
      p.poly([tx(1, -5), ty(1, -5), tx(17, -6), ty(17, -6), tx(17, 6), ty(17, 6), tx(1, 5), ty(1, 5)])
        .fill({ color: '#cbd5e1' })
        .stroke({ color: '#0b1014', width: 2, join: 'round' });
      p.circle(tx(15, 0), ty(15, 0), 3.4)
        .fill({ color: '#0f172a' })
        .stroke({ color: '#475569', width: 1.1 });
    }
  }

  private drawRichObstacle(p: Graphics, obs: MapObstacle, tile: number, map: GameMap): void {
    if (obs.shape === 'circle') {
      const cx = obs.x * tile;
      const cy = obs.y * tile;
      const cr = (obs.r ?? 0.8) * tile;
      p.ellipse(cx, cy + 5, cr + 6, cr + 1).fill({ color: '#000000', alpha: 0.25 });

      if (obs.kind === 'emergency-table') {
        for (let i = 0; i < 6; i += 1) {
          const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
          p.circle(cx + Math.cos(ang) * (cr - 1), cy + Math.sin(ang) * (cr - 1), 7.5)
            .fill({ color: '#394c57' })
            .stroke({ color: '#0b1014', width: 2 });
        }
        p.circle(cx, cy, cr - 2).fill({ color: '#94a3b8' }).stroke({ color: '#0b1014', width: 2.8 });
        p.circle(cx, cy, cr - 9).stroke({ color: '#cbd5e1', width: 1.8, alpha: 0.7 });
      } else if (obs.kind === 'dining-table') {
        for (let s = 0; s < 4; s += 1) {
          const ang = (s * Math.PI) / 2 + Math.PI / 4;
          p.circle(cx + Math.cos(ang) * (cr - 1), cy + Math.sin(ang) * (cr - 1), 5)
            .fill({ color: '#475569' })
            .stroke({ color: '#0b1014', width: 1.5 });
        }
        p.circle(cx, cy, cr - 2).fill({ color: '#9fb0bd' }).stroke({ color: '#0b1014', width: 2.2 });
        p.roundRect(cx - 7, cy - 4, 7, 5, 1.5).fill({ color: '#cbd5e1' });
        p.circle(cx + 5, cy + 3, 2.8).fill({ color: '#f97316' });
      } else if (obs.kind === 'o2-tree') {
        p.circle(cx, cy, cr).fill({ color: '#1b3a34' }).stroke({ color: '#0b1014', width: 2.8 });
        p.circle(cx, cy, cr - 7).fill({ color: '#0e2923' }).stroke({ color: '#34d399', width: 2 });
        for (let b = 0; b < 5; b += 1) {
          const ang = (b * Math.PI * 2) / 5;
          p.circle(cx + Math.cos(ang) * 11, cy + Math.sin(ang) * 11, 9)
            .fill({ color: '#16a34a' })
            .stroke({ color: '#0b1014', width: 1.6 });
        }
        p.circle(cx, cy, 8).fill({ color: '#4ade80' });
      } else if (obs.kind === 'gunner-station') {
        p.rect(cx + cr - 4, cy - 6, 36, 12).fill({ color: '#334155' }).stroke({ color: '#0b1014', width: 2 });
        p.circle(cx, cy, cr).fill({ color: '#1b272c' }).stroke({ color: '#0b1014', width: 2.5 });
        p.circle(cx, cy, 11).fill({ color: '#475569' }).stroke({ color: '#0b1014', width: 2 });
      } else if (obs.kind === 'telescope') {
        p.circle(cx, cy, cr).fill({ color: '#1e293b' }).stroke({ color: '#0b1014', width: 2.5 });
        p.circle(cx, cy, cr - 7).fill({ color: '#e2e8f0' }).stroke({ color: '#38bdf8', width: 2 });
        p.roundRect(cx - 4, cy - cr - 6, 8, cr + 10, 3)
          .fill({ color: '#f59e0b' })
          .stroke({ color: '#0b1014', width: 1.8 });
      } else if (obs.kind === 'shields-core') {
        const isRuby = map.id === 'airship';
        p.circle(cx, cy, cr)
          .fill({ color: isRuby ? '#2c1220' : '#1b2840' })
          .stroke({ color: '#0b1014', width: 2.6 });
        p.circle(cx, cy, cr * 0.55)
          .fill({ color: isRuby ? '#e11d48' : '#38bdf8' })
          .stroke({ color: isRuby ? '#fda4af' : '#bae6fd', width: 2 });
      } else {
        p.circle(cx, cy, cr).fill({ color: '#475569' }).stroke({ color: '#0b1014', width: 2.2 });
      }
      return;
    }

    const ox = obs.x * tile;
    const oy = obs.y * tile;
    const ow = (obs.w ?? 1.5) * tile;
    const oh = (obs.h ?? 1.2) * tile;

    if (obs.kind === 'lava-pit') {
      p.roundRect(ox - 4, oy - 4, ow + 8, oh + 8, 18)
        .fill({ color: '#1e1b24' })
        .stroke({ color: '#0b1014', width: 3 });
      p.roundRect(ox + 6, oy + 6, ow - 12, oh - 12, 14)
        .fill({ color: '#7c2d12' })
        .stroke({ color: '#ea580c', width: 2.5 });
      p.roundRect(ox + 14, oy + 14, ow - 28, oh - 28, 10).fill({ color: '#f97316' });
      return;
    }

    if (obs.kind === 'snow-rock') {
      p.ellipse(ox + ow / 2, oy + oh + 2, ow * 0.46, 8).fill({ color: '#000000', alpha: 0.25 });
      p.roundRect(ox, oy, ow, oh, 14)
        .fill({ color: '#475569' })
        .stroke({ color: '#0b1014', width: 2.8 });
      p.roundRect(ox + 6, oy + 4, ow - 12, oh * 0.45, 9).fill({ color: '#cbd5e1', alpha: 0.85 });
      return;
    }

    if (obs.kind === 'boiler-tank') {
      p.ellipse(ox + ow / 2, oy + oh + 3, ow * 0.46, 7).fill({ color: '#000000', alpha: 0.26 });
      p.roundRect(ox, oy, ow, oh, 14)
        .fill({ color: '#7c2d12' })
        .stroke({ color: '#0b1014', width: 2.8 });
      p.roundRect(ox + 7, oy + 8, ow - 14, oh - 16, 10)
        .fill({ color: '#c2410c' })
        .stroke({ color: '#fdba74', width: 1.6, alpha: 0.72 });
      p.circle(ox + ow / 2, oy + oh / 2, 9)
        .fill({ color: '#e2e8f0' })
        .stroke({ color: '#0b1014', width: 2 });
      p.moveTo(ox + ow / 2, oy + oh / 2)
        .lineTo(ox + ow / 2 + 5, oy + oh / 2 - 4)
        .stroke({ color: '#dc2626', width: 2 });
      return;
    }

    if (obs.kind === 'specimen-tanks') {
      p.roundRect(ox, oy, ow, oh, 6)
        .fill({ color: '#1e293b' })
        .stroke({ color: '#0b1014', width: 2.5 });
      const count = 4;
      const step = (ow - 16) / count;
      for (let i = 0; i < count; i += 1) {
        const tx = ox + 10 + i * step;
        p.roundRect(tx, oy + 6, step - 6, oh - 12, 5)
          .fill({ color: i % 2 === 0 ? '#0f4c5c' : '#3b1d5e' })
          .stroke({ color: i % 2 === 0 ? '#2dd4bf' : '#c084fc', width: 1.8 });
      }
      return;
    }

    if (obs.kind === 'vitals-panel') {
      p.roundRect(ox, oy, ow, oh, 5)
        .fill({ color: '#18242c' })
        .stroke({ color: '#0b1014', width: 2.4 });
      p.roundRect(ox + 6, oy + 5, ow - 12, oh - 10, 3)
        .fill({ color: '#081818' })
        .stroke({ color: '#2dd4bf', width: 1.4 });
      return;
    }

    if (obs.kind === 'bed') {
      const horiz = ow > oh;
      const count = 3;
      for (let i = 0; i < count; i += 1) {
        if (horiz) {
          const bw = (ow - 8) / count;
          const bx = ox + 4 + i * bw;
          p.roundRect(bx, oy + 2, bw - 4, oh - 4, 5).fill({ color: '#e2edf2' }).stroke({ color: '#0b1014', width: 2 });
          p.roundRect(bx + 4, oy + 4, bw - 12, 9, 3).fill({ color: '#7dd3fc', alpha: 0.85 });
        } else {
          const bh = (oh - 8) / count;
          const by = oy + 4 + i * bh;
          p.roundRect(ox + 2, by, ow - 4, bh - 4, 5).fill({ color: '#e2edf2' }).stroke({ color: '#0b1014', width: 2 });
          p.roundRect(ox + ow - 14, by + 4, 9, bh - 12, 3).fill({ color: '#7dd3fc', alpha: 0.85 });
        }
      }
      return;
    }

    if (obs.kind === 'analyzer') {
      p.roundRect(ox, oy, ow, oh, 5).fill({ color: '#29434d' }).stroke({ color: '#0b1014', width: 2.4 });
      const vials = Math.max(3, Math.floor(ow / 20));
      for (let v = 0; v < vials; v += 1) {
        p.circle(ox + 12 + v * 16, oy + oh / 2, 3.6).fill({
          color: ['#ef4444', '#38bdf8', '#22c55e', '#facc15', '#c084fc'][v % 5]!,
        });
      }
      return;
    }

    if (obs.kind === 'planter') {
      p.roundRect(ox, oy, ow, oh, 6).fill({ color: '#5c4033' }).stroke({ color: '#0b1014', width: 2.4 });
      p.roundRect(ox + 5, oy + 5, ow - 10, oh - 10, 4).fill({ color: '#14532d' });
      for (let i = 0; i < 4; i += 1) {
        p.circle(ox + 16 + (i % 2) * (ow - 32), oy + 16 + Math.floor(i / 2) * (oh - 32), 9).fill({
          color: i % 2 === 0 ? '#22c55e' : '#4ade80',
        });
      }
      return;
    }

    if (obs.kind === 'scrubber') {
      p.roundRect(ox, oy, ow, oh, 6).fill({ color: '#1b352f' }).stroke({ color: '#0b1014', width: 2.4 });
      p.roundRect(ox + 6, oy + 6, ow - 12, oh - 12, 4).stroke({ color: '#34d399', width: 1.6, alpha: 0.8 });
      return;
    }

    if (obs.kind === 'engine-core') {
      p.roundRect(ox, oy, ow, oh, 10).fill({ color: '#2b3640' }).stroke({ color: '#0b1014', width: 2.8 });
      p.roundRect(ox + 7, oy + 7, ow - 14, oh - 14, 7)
        .fill({ color: '#182028' })
        .stroke({ color: '#f59e0b', width: 1.8, alpha: 0.78 });
      return;
    }

    if (obs.kind === 'reactor-core') {
      p.roundRect(ox, oy, ow, oh, 10).fill({ color: '#232e38' }).stroke({ color: '#0b1014', width: 2.8 });
      p.roundRect(ox + 7, oy + 7, ow - 14, oh - 14, 6)
        .fill({ color: '#0f2233' })
        .stroke({ color: '#38bdf8', width: 1.8, alpha: 0.8 });
      return;
    }

    if (obs.kind === 'generator') {
      p.ellipse(ox + ow / 2, oy + oh + 3, ow * 0.46, 7).fill({ color: '#000000', alpha: 0.25 });
      p.roundRect(ox, oy, ow, oh, 7).fill({ color: '#27323d' }).stroke({ color: '#0b1014', width: 2.8 });
      p.roundRect(ox + 7, oy + 7, ow - 14, oh - 14, 4)
        .fill({ color: '#182128' })
        .stroke({ color: '#eab308', width: 1.8, alpha: 0.8 });
      return;
    }

    if (obs.kind === 'admin-table') {
      p.ellipse(ox + ow / 2, oy + oh + 3, ow * 0.46, 7).fill({ color: '#000000', alpha: 0.25 });
      p.roundRect(ox, oy, ow, oh, 7).fill({ color: '#273830' }).stroke({ color: '#0b1014', width: 2.5 });
      p.roundRect(ox + 8, oy + 6, ow - 16, oh - 12, 4).fill({ color: '#0f2920' });
      return;
    }

    if (obs.kind === 'helm') {
      p.roundRect(ox, oy, ow, oh, 8).fill({ color: '#16242f' }).stroke({ color: '#0b1014', width: 2.6 });
      p.roundRect(ox + 6, oy + 8, ow - 12, oh - 16, 4)
        .fill({ color: '#0c273b' })
        .stroke({ color: '#38bdf8', width: 1.6, alpha: 0.8 });
      return;
    }

    if (obs.kind === 'brig-cells') {
      p.roundRect(ox, oy, ow, oh, 4).fill({ color: '#1e293b' }).stroke({ color: '#0b1014', width: 2.4 });
      if (ow > oh) {
        for (let bx = ox + 12; bx < ox + ow - 8; bx += 14) {
          p.moveTo(bx, oy + 3).lineTo(bx, oy + oh - 3).stroke({ color: '#94a3b8', width: 2.6 });
        }
      } else {
        for (let by = oy + 12; by < oy + oh - 8; by += 14) {
          p.moveTo(ox + 3, by).lineTo(ox + ow - 3, by).stroke({ color: '#94a3b8', width: 2.6 });
        }
      }
      return;
    }

    if (obs.kind === 'weapons-rack') {
      p.roundRect(ox, oy, ow, oh, 5).fill({ color: '#3f2e26' }).stroke({ color: '#0b1014', width: 2.4 });
      for (let gx = ox + 12; gx < ox + ow - 12; gx += 18) {
        p.roundRect(gx, oy + 6, 7, oh - 12, 2).fill({ color: '#94a3b8' }).stroke({ color: '#0b1014', width: 1.2 });
      }
      return;
    }

    if (obs.kind === 'couch') {
      p.roundRect(ox, oy, ow, oh, 8).fill({ color: '#7f1d1d' }).stroke({ color: '#0b1014', width: 2.5 });
      p.roundRect(ox + 8, oy + 5, ow - 16, oh - 10, 5)
        .fill({ color: '#b91c1c' })
        .stroke({ color: '#fca5a5', width: 1, alpha: 0.45 });
      return;
    }

    if (obs.kind === 'gold-crate') {
      p.roundRect(ox, oy, ow, oh, 5).fill({ color: '#78350f' }).stroke({ color: '#0b1014', width: 2.5 });
      for (let gx = ox + 8; gx < ox + ow - 16; gx += 18) {
        p.roundRect(gx, oy + 8, 13, oh - 16, 2)
          .fill({ color: '#facc15' })
          .stroke({ color: '#a16207', width: 1.4 });
      }
      return;
    }

    if (obs.kind === 'drum') {
      const count = Math.max(2, Math.floor(ow / 22));
      for (let i = 0; i < count; i += 1) {
        const dx = ox + 13 + i * 20;
        const dy = oy + oh / 2;
        p.circle(dx, dy, 9.5).fill({ color: '#dc2626' }).stroke({ color: '#0b1014', width: 2 });
        p.circle(dx, dy, 3.5).fill({ color: '#7f1d1d' });
      }
      return;
    }

    if (obs.kind === 'crate') {
      p.roundRect(ox, oy, ow, oh, 5).fill({ color: '#8b6340' }).stroke({ color: '#0b1014', width: 2.5 });
      p.moveTo(ox + 5, oy + 5)
        .lineTo(ox + ow - 5, oy + oh - 5)
        .moveTo(ox + ow - 5, oy + 5)
        .lineTo(ox + 5, oy + oh - 5)
        .stroke({ color: '#0b1014', width: 1.6, alpha: 0.45 });
      return;
    }

    if (obs.kind === 'desk') {
      p.roundRect(ox, oy, ow, oh, 5).fill({ color: '#2b3742' }).stroke({ color: '#0b1014', width: 2.4 });
      const screens = Math.max(2, Math.floor(ow / 34));
      for (let s = 0; s < screens; s += 1) {
        p.roundRect(ox + 10 + s * 30, oy + 6, 22, oh - 12, 3)
          .fill({ color: '#0c273b' })
          .stroke({ color: '#38bdf8', width: 1.4, alpha: 0.78 });
      }
      return;
    }

    if (obs.kind === 'server-rack') {
      p.roundRect(ox, oy, ow, oh, 5).fill({ color: '#1e293b' }).stroke({ color: '#0b1014', width: 2.4 });
      p.roundRect(ox + 5, oy + 5, Math.max(6, ow - 10), Math.max(6, oh - 10), 3).stroke({
        color: '#64748b',
        width: 1.4,
      });
      return;
    }

    // Default console / counter / weather-node
    p.roundRect(ox, oy, ow, oh, 5).fill({ color: '#334155' }).stroke({ color: '#0b1014', width: 2.2 });
    if (obs.kind === 'weather-node') {
      p.circle(ox + ow / 2, oy + oh / 2, 12).fill({ color: '#1e293b' }).stroke({ color: '#38bdf8', width: 1.8 });
    } else if (obs.kind === 'capacitor') {
      p.roundRect(ox + 5, oy + 5, Math.max(6, ow - 10), Math.max(6, oh - 10), 3).stroke({
        color: '#facc15',
        width: 1.6,
        alpha: 0.78,
      });
    }
  }

  private drawSkeldProps(map: GameMap, tile: number): void {
    const p = this.propsLayer;
    const obsById = this.obsById;
    const rectObs = (id: string) => {
      const o = obsById.get(id);
      return o ? { x: o.x * tile, y: o.y * tile, w: (o.w ?? 1) * tile, h: (o.h ?? 1) * tile } : null;
    };

    const btnX = map.emergencyButton.x * tile;
    const btnY = map.emergencyButton.y * tile;
    const cafeCenterR = (obsById.get('obs-cafe-emergency')?.r ?? 1.38) * tile;
    p.ellipse(btnX, btnY + 6, cafeCenterR + 8, cafeCenterR + 2).fill({ color: '#000000', alpha: 0.28 });
    for (let i = 0; i < 6; i += 1) {
      const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
      p.circle(btnX + Math.cos(ang) * (cafeCenterR - 1), btnY + Math.sin(ang) * (cafeCenterR - 1), 8)
        .fill({ color: '#394c57' })
        .stroke({ color: '#0b1014', width: 2 });
    }
    p.circle(btnX, btnY, cafeCenterR - 2)
      .fill({ color: '#94a3b8' })
      .stroke({ color: '#0b1014', width: 3 });
    p.circle(btnX, btnY, cafeCenterR - 9).stroke({ color: '#cbd5e1', width: 2, alpha: 0.7 });
    p.roundRect(btnX - 16, btnY - 16, 32, 32, 7)
      .fill({ color: '#1e293b' })
      .stroke({ color: '#0b1014', width: 2 });
    p.circle(btnX, btnY, 10).fill({ color: '#e63946' }).stroke({ color: '#ffd6d9', width: 2 });

    for (const id of [
      'obs-cafe-table-nw',
      'obs-cafe-table-ne',
      'obs-cafe-table-sw',
      'obs-cafe-table-se',
    ]) {
      const tbl = obsById.get(id);
      if (!tbl) continue;
      const tx = tbl.x * tile;
      const ty = tbl.y * tile;
      const tr = (tbl.r ?? 0.62) * tile;
      p.ellipse(tx, ty + 4, tr + 4, tr).fill({ color: '#000000', alpha: 0.22 });
      for (let s = 0; s < 4; s += 1) {
        const ang = (s * Math.PI) / 2 + Math.PI / 4;
        p.circle(tx + Math.cos(ang) * (tr - 1), ty + Math.sin(ang) * (tr - 1), 5.5)
          .fill({ color: '#475569' })
          .stroke({ color: '#0b1014', width: 1.5 });
      }
      p.circle(tx, ty, tr - 2).fill({ color: '#9fb0bd' }).stroke({ color: '#0b1014', width: 2.2 });
      p.roundRect(tx - 8, ty - 5, 7, 5, 1.5).fill({ color: '#cbd5e1' });
      p.circle(tx + 5, ty + 3, 3).fill({ color: '#f97316' });
    }

    const cafeVend = rectObs('obs-cafe-vending');
    if (cafeVend) {
      p.roundRect(cafeVend.x, cafeVend.y, cafeVend.w, cafeVend.h, 4)
        .fill({ color: '#273847' })
        .stroke({ color: '#0b1014', width: 2 });
      p.rect(cafeVend.x + 8, cafeVend.y + 4, 16, 8).fill({ color: '#38bdf8', alpha: 0.78 });
      p.rect(cafeVend.x + 28, cafeVend.y + 4, 16, 8).fill({ color: '#f43f5e', alpha: 0.78 });
      p.rect(cafeVend.x + 48, cafeVend.y + 4, 16, 8).fill({ color: '#4ade80', alpha: 0.72 });
    }
    const cafeChute = rectObs('obs-cafe-chute');
    if (cafeChute) {
      p.roundRect(cafeChute.x, cafeChute.y, cafeChute.w, cafeChute.h, 4)
        .fill({ color: '#475569' })
        .stroke({ color: '#0b1014', width: 2 });
      p.roundRect(cafeChute.x + 5, cafeChute.y + 5, cafeChute.w - 10, cafeChute.h - 8, 2).fill({
        color: '#1e293b',
      });
    }

    const medBeds = rectObs('obs-medbay-beds');
    if (medBeds) {
      for (let i = 0; i < 3; i += 1) {
        const bx = medBeds.x + 2;
        const by = medBeds.y + 4 + i * 35;
        p.roundRect(bx, by, medBeds.w - 4, 28, 5)
          .fill({ color: '#e2edf2' })
          .stroke({ color: '#0b1014', width: 2 });
        p.roundRect(bx + medBeds.w - 15, by + 4, 9, 20, 3).fill({ color: '#7dd3fc', alpha: 0.8 });
      }
    }
    const analyzer = rectObs('obs-medbay-analyzer');
    if (analyzer) {
      p.roundRect(analyzer.x, analyzer.y, analyzer.w, analyzer.h, 5)
        .fill({ color: '#29434d' })
        .stroke({ color: '#0b1014', width: 2.2 });
      for (let v = 0; v < 4; v += 1) {
        p.circle(analyzer.x + 11 + v * 11, analyzer.y + analyzer.h / 2, 3.2).fill({
          color: ['#ef4444', '#38bdf8', '#22c55e', '#facc15'][v]!,
        });
      }
    }
    const scanTask = map.tasks.find((t) => t.id === 'medbay-scan');
    if (scanTask) {
      const mx = scanTask.x * tile;
      const my = scanTask.y * tile;
      p.roundRect(mx - 26, my - 20, 52, 40, 8)
        .fill({ color: '#13272e' })
        .stroke({ color: '#2dd4bf', width: 1.8, alpha: 0.8 });
    }

    for (const prefix of ['upper-engine', 'lower-engine'] as const) {
      const core = rectObs(`obs-${prefix}-core`);
      if (core) {
        p.roundRect(core.x, core.y, core.w, core.h, 12)
          .fill({ color: '#2b3640' })
          .stroke({ color: '#0b1014', width: 3 });
        p.roundRect(core.x + 8, core.y + 8, core.w - 16, core.h - 16, 8)
          .fill({ color: '#182028' })
          .stroke({ color: '#f59e0b', width: 1.8, alpha: 0.72 });
      }
      const consoleBox = rectObs(`obs-${prefix}-console`);
      if (consoleBox) {
        p.roundRect(consoleBox.x, consoleBox.y, consoleBox.w, consoleBox.h, 4)
          .fill({ color: '#334155' })
          .stroke({ color: '#0b1014', width: 2 });
      }
      const drums = rectObs(`obs-${prefix}-drums`);
      if (drums) {
        p.circle(drums.x + 12, drums.y + 13, 10)
          .fill({ color: '#b45309' })
          .stroke({ color: '#0b1014', width: 2 });
        p.circle(drums.x + 26, drums.y + 18, 9)
          .fill({ color: '#d97706' })
          .stroke({ color: '#0b1014', width: 2 });
      }
    }

    const rCore = rectObs('obs-reactor-core');
    const rPedestal = rectObs('obs-reactor-pedestal');
    if (rCore) {
      p.roundRect(rCore.x, rCore.y, rCore.w, rCore.h, 10)
        .fill({ color: '#232e38' })
        .stroke({ color: '#0b1014', width: 3 });
      p.rect(rCore.x + rCore.w - 4, rCore.y + rCore.h / 2 - 9, 26, 18)
        .fill({ color: '#1e293b' })
        .stroke({ color: '#38bdf8', width: 1.4, alpha: 0.45 });
    }
    if (rPedestal) {
      p.roundRect(rPedestal.x, rPedestal.y, rPedestal.w, rPedestal.h, 4)
        .fill({ color: '#334155' })
        .stroke({ color: '#0b1014', width: 2.2 });
    }

    const secDesk = rectObs('obs-security-desk');
    if (secDesk) {
      p.roundRect(secDesk.x, secDesk.y, secDesk.w, secDesk.h, 5)
        .fill({ color: '#2b3742' })
        .stroke({ color: '#0b1014', width: 2.4 });
    }
    const secRack = rectObs('obs-security-rack');
    if (secRack) {
      p.roundRect(secRack.x, secRack.y, secRack.w, secRack.h, 5)
        .fill({ color: '#1e293b' })
        .stroke({ color: '#0b1014', width: 2.4 });
    }
    const secPanel = rectObs('obs-security-panel');
    if (secPanel) {
      p.roundRect(secPanel.x, secPanel.y, secPanel.w, secPanel.h, 4)
        .fill({ color: '#334155' })
        .stroke({ color: '#0b1014', width: 2 });
    }

    const elec = map.rooms.find((r) => r.id === 'electrical');
    if (elec) {
      const ex = elec.x * tile;
      const ey = elec.y * tile;
      p.moveTo(ex + 18, ey + 7)
        .lineTo(ex + elec.w * tile - 18, ey + 7)
        .stroke({ color: '#ef4444', width: 2.2, alpha: 0.85 });
      p.moveTo(ex + 18, ey + 12)
        .lineTo(ex + elec.w * tile - 18, ey + 12)
        .stroke({ color: '#38bdf8', width: 2.2, alpha: 0.85 });
    }
    const elecGen = rectObs('obs-elec-generator');
    if (elecGen) {
      p.ellipse(elecGen.x + elecGen.w / 2, elecGen.y + elecGen.h + 4, elecGen.w * 0.48, 8).fill({
        color: '#000000',
        alpha: 0.25,
      });
      p.roundRect(elecGen.x, elecGen.y, elecGen.w, elecGen.h, 7)
        .fill({ color: '#27323d' })
        .stroke({ color: '#0b1014', width: 3 });
      p.roundRect(elecGen.x + 8, elecGen.y + 8, elecGen.w - 16, elecGen.h - 16, 4)
        .fill({ color: '#182128' })
        .stroke({ color: '#eab308', width: 1.8, alpha: 0.75 });
    }
    const elecBreaker = rectObs('obs-elec-breaker');
    if (elecBreaker) {
      p.roundRect(elecBreaker.x, elecBreaker.y, elecBreaker.w, elecBreaker.h, 4)
        .fill({ color: '#334155' })
        .stroke({ color: '#0b1014', width: 2.2 });
    }
    const elecDist = rectObs('obs-elec-distributor');
    if (elecDist) {
      p.roundRect(elecDist.x, elecDist.y, elecDist.w, elecDist.h, 4)
        .fill({ color: '#1f2d38' })
        .stroke({ color: '#0b1014', width: 2 });
    }

    for (const [id, fillCol] of [
      ['obs-storage-center-crates', '#8b6340'],
      ['obs-storage-nw-crates', '#7c5838'],
      ['obs-storage-ne-pallet', '#5b6c7d'],
    ] as const) {
      const box = rectObs(id);
      if (!box) continue;
      p.roundRect(box.x, box.y, box.w, box.h, 5)
        .fill({ color: fillCol })
        .stroke({ color: '#0b1014', width: 2.5 });
      p.moveTo(box.x + 5, box.y + 5)
        .lineTo(box.x + box.w - 5, box.y + box.h - 5)
        .moveTo(box.x + box.w - 5, box.y + 5)
        .lineTo(box.x + 5, box.y + box.h - 5)
        .stroke({ color: '#0b1014', width: 1.6, alpha: 0.45 });
    }
    const fuelDrums = rectObs('obs-storage-fuel-drums');
    if (fuelDrums) {
      for (let i = 0; i < 3; i += 1) {
        const dx = fuelDrums.x + 14 + i * 21;
        const dy = fuelDrums.y + fuelDrums.h / 2;
        p.circle(dx, dy, 10).fill({ color: '#dc2626' }).stroke({ color: '#0b1014', width: 2 });
        p.circle(dx, dy, 3.5).fill({ color: '#7f1d1d' });
      }
    }
    const storageChute = rectObs('obs-storage-chute');
    if (storageChute) {
      p.roundRect(storageChute.x, storageChute.y, storageChute.w, storageChute.h, 4)
        .fill({ color: '#334155' })
        .stroke({ color: '#eab308', width: 2 });
    }

    const adminTbl = rectObs('obs-admin-table');
    if (adminTbl) {
      p.ellipse(adminTbl.x + adminTbl.w / 2, adminTbl.y + adminTbl.h + 3, adminTbl.w * 0.48, 8).fill({
        color: '#000000',
        alpha: 0.25,
      });
      p.roundRect(adminTbl.x, adminTbl.y, adminTbl.w, adminTbl.h, 7)
        .fill({ color: '#273830' })
        .stroke({ color: '#0b1014', width: 2.5 });
    }
    const adminFiles = rectObs('obs-admin-files');
    if (adminFiles) {
      p.roundRect(adminFiles.x, adminFiles.y, adminFiles.w, adminFiles.h, 3)
        .fill({ color: '#64748b' })
        .stroke({ color: '#0b1014', width: 2 });
    }
    const adminCardDesk = rectObs('obs-admin-card-desk');
    if (adminCardDesk) {
      p.roundRect(adminCardDesk.x, adminCardDesk.y, adminCardDesk.w, adminCardDesk.h, 4)
        .fill({ color: '#334155' })
        .stroke({ color: '#0b1014', width: 2 });
    }

    const gunner = obsById.get('obs-weapons-gunner');
    if (gunner) {
      const gx = gunner.x * tile;
      const gy = gunner.y * tile;
      const gr = (gunner.r ?? 0.85) * tile;
      p.rect(gx + gr - 4, gy - 7, 50, 14)
        .fill({ color: '#334155' })
        .stroke({ color: '#0b1014', width: 2 });
      p.circle(gx, gy, gr).fill({ color: '#1b272c' }).stroke({ color: '#0b1014', width: 2.5 });
      p.circle(gx, gy, 11).fill({ color: '#475569' }).stroke({ color: '#0b1014', width: 2 });
    }
    const weapCap = rectObs('obs-weapons-capacitor');
    if (weapCap) {
      p.roundRect(weapCap.x, weapCap.y, weapCap.w, weapCap.h, 5)
        .fill({ color: '#3b4252' })
        .stroke({ color: '#0b1014', width: 2.2 });
    }

    const o2Scrub = rectObs('obs-o2-scrubbers');
    if (o2Scrub) {
      p.roundRect(o2Scrub.x, o2Scrub.y, o2Scrub.w, o2Scrub.h, 6)
        .fill({ color: '#1b352f' })
        .stroke({ color: '#0b1014', width: 2.2 });
    }
    const o2Fan = obsById.get('obs-o2-fan');
    if (o2Fan) {
      p.circle(o2Fan.x * tile, o2Fan.y * tile, (o2Fan.r ?? 0.55) * tile)
        .fill({ color: '#27363b' })
        .stroke({ color: '#0b1014', width: 2 });
    }
    const o2Filter = rectObs('obs-o2-filter');
    if (o2Filter) {
      p.roundRect(o2Filter.x, o2Filter.y, o2Filter.w, o2Filter.h, 4)
        .fill({ color: '#334155' })
        .stroke({ color: '#0b1014', width: 2 });
    }

    const navHelm = rectObs('obs-nav-helm');
    if (navHelm) {
      p.roundRect(navHelm.x, navHelm.y, navHelm.w, navHelm.h, 9)
        .fill({ color: '#16242f' })
        .stroke({ color: '#0b1014', width: 2.6 });
      p.roundRect(navHelm.x + navHelm.w - 16, navHelm.y + 14, 12, navHelm.h - 28, 5)
        .fill({ color: '#0c273b' })
        .stroke({ color: '#38bdf8', width: 1.5, alpha: 0.72 });
    }
    for (const id of ['obs-nav-seat-n', 'obs-nav-seat-s']) {
      const seat = obsById.get(id);
      if (!seat) continue;
      p.circle(seat.x * tile, seat.y * tile, (seat.r ?? 0.38) * tile)
        .fill({ color: '#475569' })
        .stroke({ color: '#0b1014', width: 2 });
    }

    const shieldsCore = obsById.get('obs-shields-core');
    if (shieldsCore) {
      p.circle(shieldsCore.x * tile, shieldsCore.y * tile, (shieldsCore.r ?? 0.95) * tile)
        .fill({ color: '#1b2840' })
        .stroke({ color: '#0b1014', width: 2.6 });
    }
    const shieldsCaps = rectObs('obs-shields-caps');
    if (shieldsCaps) {
      p.roundRect(shieldsCaps.x, shieldsCaps.y, shieldsCaps.w, shieldsCaps.h, 5)
        .fill({ color: '#283652' })
        .stroke({ color: '#0b1014', width: 2.2 });
    }

    const commsRack = rectObs('obs-comms-rack');
    if (commsRack) {
      p.roundRect(commsRack.x, commsRack.y, commsRack.w, commsRack.h, 5)
        .fill({ color: '#272436' })
        .stroke({ color: '#0b1014', width: 2.2 });
    }
    const commsStool = obsById.get('obs-comms-stool');
    if (commsStool) {
      p.circle(commsStool.x * tile, commsStool.y * tile, (commsStool.r ?? 0.4) * tile)
        .fill({ color: '#3b3352' })
        .stroke({ color: '#0b1014', width: 2 });
    }

    for (const vent of map.vents) {
      const vx = vent.x * tile;
      const vy = vent.y * tile;
      p.roundRect(vx - 16, vy - 12, 32, 24, 4)
        .fill({ color: '#45535e' })
        .stroke({ color: '#0b1014', width: 2.2 });
      p.roundRect(vx - 12, vy - 8, 24, 16, 2).fill({ color: '#1b242b' });
      for (let s = -8; s <= 8; s += 4) {
        p.moveTo(vx + s, vy - 7).lineTo(vx + s, vy + 7).stroke({ color: '#7d8e9c', width: 2 });
      }
    }

    for (const cam of map.cameras ?? []) {
      const mx = cam.mountX * tile;
      const my = cam.mountY * tile;
      const rad = (cam.angle * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const tx = (lx: number, ly: number) => mx + lx * cos - ly * sin;
      const ty = (lx: number, ly: number) => my + lx * sin + ly * cos;
      p.circle(mx, my, 5.5).fill({ color: '#334155' }).stroke({ color: '#0b1014', width: 1.8 });
      p.poly([tx(1, -5), ty(1, -5), tx(17, -6), ty(17, -6), tx(17, 6), ty(17, 6), tx(1, 5), ty(1, 5)])
        .fill({ color: '#cbd5e1' })
        .stroke({ color: '#0b1014', width: 2, join: 'round' });
      p.circle(tx(15, 0), ty(15, 0), 3.4)
        .fill({ color: '#0f172a' })
        .stroke({ color: '#475569', width: 1.1 });
    }
  }

  private drawAnimatedMachines(tile: number): void {
    const map = this.currentMap;
    const a = this.animatedProps;
    a.clear();

    const reduced = Boolean(this.snapshot.reducedMotion);
    const t = reduced ? 0 : this.animTime * 0.001;
    const pulse = reduced ? 0.75 : 0.65 + 0.35 * Math.sin(t * 4);
    const spin = reduced ? 0.4 : t * 2.8;

    // 1. External Thruster Plasma Exhausts
    for (let i = 0; i < (map.thrusters?.length ?? 0); i += 1) {
      const thr = map.thrusters![i]!;
      const rightFacing = thr.x > map.width * 0.5;
      const dir = rightFacing ? 1 : -1;
      const tx = thr.x * tile + dir * 44;
      const ty = thr.y * tile;
      const th = thr.h * tile;
      const flicker = reduced ? 1 : 0.84 + 0.16 * Math.sin(t * 22 + i * 1.9);
      const flameLen = (i === 1 ? 48 : 70) * flicker;
      a.poly([tx, ty - th * 0.44, tx + dir * flameLen, ty, tx, ty + th * 0.44]).fill({
        color: '#38bdf8',
        alpha: 0.72,
      });
      a.poly([tx, ty - th * 0.24, tx + dir * flameLen * 0.65, ty, tx, ty + th * 0.24]).fill({
        color: '#e0f2fe',
        alpha: 0.92,
      });
    }

    if (map.id === 'dropship') {
      if (map.customizeLaptop) {
        const lx = map.customizeLaptop.x * tile;
        const ly = map.customizeLaptop.y * tile;
        a.roundRect(lx - 29, ly - 19, 58, 38, 10).stroke({
          color: '#38bdf8',
          width: 2.2,
          alpha: 0.45 * pulse + 0.25,
        });
        a.circle(lx, ly - 32, 3.5).fill({ color: '#4ade80', alpha: pulse });
      }
      return;
    }

    const obsById = this.obsById;

    if (map.id !== 'skeld') {
      // Animate Polus, MIRA HQ, and Airship machines & landmarks
      if (map.id === 'polus') {
        for (const nx of [21.8, 30.2]) {
          const fl = reduced ? 1 : 0.8 + 0.2 * Math.sin(t * 20 + nx);
          a.poly([nx * tile - 9, 1.15 * tile, nx * tile, (0.35 - 0.15 * fl) * tile, nx * tile + 9, 1.15 * tile]).fill({
            color: '#38bdf8',
            alpha: 0.72,
          });
        }
      }

      for (const task of map.tasks) {
        if (task.type === 'scan') {
          const mx = task.x * tile;
          const my = task.y * tile;
          const scanOffset = reduced ? 0 : Math.sin(t * 2.8) * 9;
          a.circle(mx, my, 10).fill({ color: '#10b981', alpha: 0.25 * pulse });
          a.moveTo(mx - 16, my + scanOffset)
            .lineTo(mx + 16, my + scanOffset)
            .stroke({ color: '#34d399', width: 2.5, alpha: 0.9 });
        }
      }

      if (map.adminTable) {
        const ax = map.adminTable.x * tile;
        const ay = map.adminTable.y * tile;
        for (let d = 0; d < 4; d += 1) {
          if (reduced || Math.floor(t * 2 + d) % 3 !== 0) {
            a.circle(ax - 15 + d * 10, ay + (d % 2 === 0 ? -4 : 4), 2.3).fill({
              color: '#4ade80',
            });
          }
        }
      }

      for (const obs of map.obstacles ?? []) {
        if (obs.shape === 'circle') {
          const cx = obs.x * tile;
          const cy = obs.y * tile;
          if (obs.kind === 'gunner-station') {
            a.circle(cx, cy, 18).stroke({ color: '#34d399', width: 1.5, alpha: 0.55 });
            a.moveTo(cx, cy)
              .lineTo(cx + Math.cos(spin * 0.7) * 18, cy + Math.sin(spin * 0.7) * 18)
              .stroke({ color: '#4ade80', width: 2.4, alpha: 0.9 });
          } else if (obs.kind === 'shields-core') {
            const glowCol = map.id === 'airship' ? '#fb7185' : '#60a5fa';
            a.circle(cx, cy, 10 * pulse + 3).fill({ color: glowCol, alpha: 0.4 });
          } else if (obs.kind === 'o2-tree') {
            a.circle(cx, cy, 14).stroke({ color: '#4ade80', width: 1.4, alpha: 0.35 * pulse });
          }
          continue;
        }

        const ox = obs.x * tile;
        const oy = obs.y * tile;
        const ow = (obs.w ?? 2) * tile;
        const oh = (obs.h ?? 2) * tile;
        const cx = ox + ow / 2;
        const cy = oy + oh / 2;

        if (obs.kind === 'reactor-core') {
          a.circle(cx, cy, 14 + pulse * 4).fill({ color: '#38bdf8', alpha: 0.35 * pulse });
          a.circle(cx, cy, 8).fill({ color: '#7dd3fc' });
          for (let b = 0; b < 3; b += 1) {
            const ang = spin + (b * Math.PI * 2) / 3;
            a.circle(cx + Math.cos(ang) * 15, cy + Math.sin(ang) * 15, 2.3).fill({ color: '#e0f2fe' });
          }
        } else if (obs.kind === 'engine-core') {
          a.circle(cx, cy, 20).fill({ color: '#141d24' }).stroke({ color: '#f59e0b', width: 1.8 });
          for (let b = 0; b < 4; b += 1) {
            const ang = spin + (b * Math.PI) / 2;
            a.moveTo(cx, cy).lineTo(cx + Math.cos(ang) * 17, cy + Math.sin(ang) * 17).stroke({ color: '#94a3b8', width: 3.4 });
          }
          a.circle(cx, cy, 7).fill({ color: '#fbbf24', alpha: 0.85 * pulse });
        } else if (obs.kind === 'generator') {
          a.rect(ox + 10, cy - 3, (ow - 20) * (0.4 + 0.55 * pulse), 6).fill({ color: '#facc15', alpha: 0.85 });
        } else if (obs.kind === 'lava-pit') {
          for (let b = 0; b < 5; b += 1) {
            const bx = ox + 24 + ((b * 37) % Math.max(24, ow - 48));
            const by = oy + 22 + ((b * 29) % Math.max(20, oh - 44));
            const br = 4 + ((t * 4 + b) % 5);
            a.circle(bx, by, br).fill({ color: '#fde047', alpha: 0.72 * pulse });
          }
        } else if (obs.kind === 'specimen-tanks') {
          const step = (ow - 16) / 4;
          for (let i = 0; i < 4; i += 1) {
            const tx = ox + 10 + i * step + (step - 6) / 2;
            const by = oy + oh - 10 - ((t * 14 + i * 9) % Math.max(10, oh - 20));
            a.circle(tx, by, 2.4).fill({ color: '#a5f3fc', alpha: 0.85 });
          }
        } else if (obs.kind === 'vitals-panel') {
          const cols = ['#ef4444', '#38bdf8', '#22c55e', '#facc15'];
          for (let i = 0; i < 4; i += 1) {
            const vx = ox + 12 + i * 13;
            const beat = reduced || Math.floor(t * 3 + i) % 2 === 0;
            a.circle(vx, cy, 3.2).fill({ color: cols[i]!, alpha: beat ? 0.95 : 0.35 });
          }
        } else if (obs.kind === 'weather-node') {
          for (let b = 0; b < 3; b += 1) {
            const ang = spin * 1.4 + (b * Math.PI * 2) / 3;
            a.moveTo(cx, cy).lineTo(cx + Math.cos(ang) * 14, cy + Math.sin(ang) * 14).stroke({ color: '#38bdf8', width: 2 });
            a.circle(cx + Math.cos(ang) * 14, cy + Math.sin(ang) * 14, 2.8).fill({ color: '#e2e8f0' });
          }
        } else if (obs.kind === 'scrubber') {
          const bubbleY = cy + 6 - ((t * 15) % 14);
          a.circle(cx - 8, bubbleY, 2.4).fill({ color: '#6ee7b7', alpha: 0.85 });
          a.circle(cx + 8, bubbleY + 3, 2.0).fill({ color: '#6ee7b7', alpha: 0.75 });
        } else if (obs.kind === 'desk') {
          const screens = Math.max(2, Math.floor(ow / 34));
          for (let s = 0; s < screens; s += 1) {
            const sx = ox + 15 + s * 30;
            if (reduced || Math.floor(t * 2 + s) % 3 !== 0) {
              a.circle(sx, cy, 2.2).fill({ color: '#4ade80' });
            }
          }
        }
      }
      return;
    }

    // Skeld animated details
    const rCore = obsById.get('obs-reactor-core');
    if (rCore) {
      const rx = (rCore.x + (rCore.w ?? 1.95) / 2) * tile;
      const cy = (rCore.y + (rCore.h ?? 5.8) / 2) * tile;
      for (const dy of [-46, 46]) {
        a.circle(rx, cy + dy, 21).fill({ color: '#0f2738' }).stroke({ color: '#38bdf8', width: 2 });
        a.circle(rx, cy + dy, 11 + pulse * 4).fill({ color: '#38bdf8', alpha: 0.35 * pulse });
        a.circle(rx, cy + dy, 8.5).fill({ color: '#7dd3fc' });
        for (let b = 0; b < 3; b += 1) {
          const ang = spin + (b * Math.PI * 2) / 3;
          a.circle(rx + Math.cos(ang) * 15, cy + dy + Math.sin(ang) * 15, 2.5).fill({
            color: '#e0f2fe',
          });
        }
      }
      a.moveTo(rx, cy - 25).lineTo(rx + Math.sin(t * 14) * 3, cy).lineTo(rx, cy + 25).stroke({
        color: '#7dd3fc',
        width: 3,
        alpha: 0.85,
      });
    }

    for (const prefix of ['upper-engine', 'lower-engine'] as const) {
      const core = obsById.get(`obs-${prefix}-core`);
      if (core) {
        const ex = (core.x + (core.w ?? 2.55) / 2) * tile;
        const ey = (core.y + (core.h ?? 4.5) / 2) * tile;
        a.circle(ex, ey, 25).fill({ color: '#141d24' }).stroke({ color: '#f59e0b', width: 2 });
        for (let b = 0; b < 4; b += 1) {
          const ang = spin * (prefix === 'upper-engine' ? 1 : -1) + (b * Math.PI) / 2;
          a.moveTo(ex, ey)
            .lineTo(ex + Math.cos(ang) * 21, ey + Math.sin(ang) * 21)
            .stroke({ color: '#94a3b8', width: 4 });
        }
        a.circle(ex, ey, 8.5).fill({ color: '#fbbf24', alpha: 0.85 * pulse });
        a.rect(ex - 24, ey + 36, 48 * (0.5 + 0.45 * pulse), 5).fill({ color: '#38bdf8' });
      }
    }

    const scanTask = map.tasks.find((task) => task.id === 'medbay-scan');
    if (scanTask) {
      const mx = scanTask.x * tile;
      const my = scanTask.y * tile;
      const scanOffset = reduced ? 0 : Math.sin(t * 2.8) * 11;
      a.circle(mx, my, 12).fill({ color: '#10b981', alpha: 0.25 * pulse });
      a.moveTo(mx - 19, my + scanOffset)
        .lineTo(mx + 19, my + scanOffset)
        .stroke({ color: '#34d399', width: 3, alpha: 0.9 });
    }
    const medBeds = obsById.get('obs-medbay-beds');
    if (medBeds) {
      for (let i = 0; i < 3; i += 1) {
        const bx = (medBeds.x + (medBeds.w ?? 1.25)) * tile - 6;
        const by = medBeds.y * tile + 10 + i * 35;
        a.circle(bx, by, 2.2).fill({ color: pulse > 0.72 ? '#4ade80' : '#166534' });
      }
    }

    const gunner = obsById.get('obs-weapons-gunner');
    if (gunner) {
      const wx = gunner.x * tile;
      const wy = gunner.y * tile;
      a.circle(wx, wy, 19).stroke({ color: '#34d399', width: 1.5, alpha: 0.55 });
      a.moveTo(wx, wy)
        .lineTo(wx + Math.cos(spin * 0.7) * 19, wy + Math.sin(spin * 0.7) * 19)
        .stroke({ color: '#4ade80', width: 2.5, alpha: 0.9 });
      a.circle(wx + Math.cos(t * 0.9) * 10, wy + Math.sin(t * 1.3) * 10, 2.2).fill({
        color: '#f87171',
      });
    }

    const adminTbl = obsById.get('obs-admin-table');
    if (adminTbl) {
      const ax = (adminTbl.x + (adminTbl.w ?? 2.1) / 2) * tile;
      const ay = (adminTbl.y + (adminTbl.h ?? 1.5) / 2) * tile;
      a.roundRect(ax - 24, ay - 14, 48, 28, 4).fill({ color: '#0f2920' });
      for (let d = 0; d < 4; d += 1) {
        const blink = reduced || Math.floor(t * 2 + d) % 3 !== 0;
        if (blink) {
          a.circle(ax - 15 + d * 10, ay + (d % 2 === 0 ? -4 : 5), 2.3).fill({
            color: '#4ade80',
          });
        }
      }
    }

    const o2Scrub = obsById.get('obs-o2-scrubbers');
    if (o2Scrub) {
      const ox = o2Scrub.x * tile + 19;
      const oy = (o2Scrub.y + (o2Scrub.h ?? 0.95) / 2) * tile;
      for (let c = 0; c < 2; c += 1) {
        const cx = ox + c * 30;
        a.roundRect(cx - 9, oy - 11, 18, 22, 5)
          .fill({ color: '#10382e' })
          .stroke({ color: '#34d399', width: 1.6 });
        const bubbleY = oy + 6 - ((t * 16 + c * 12) % 14);
        a.circle(cx, bubbleY, 2.3).fill({ color: '#6ee7b7', alpha: 0.85 });
      }
    }
    const o2Fan = obsById.get('obs-o2-fan');
    if (o2Fan) {
      const fx = o2Fan.x * tile;
      const fy = o2Fan.y * tile;
      for (let b = 0; b < 3; b += 1) {
        const ang = spin * 1.6 + (b * Math.PI * 2) / 3;
        a.moveTo(fx, fy)
          .lineTo(fx + Math.cos(ang) * 11, fy + Math.sin(ang) * 11)
          .stroke({ color: '#94a3b8', width: 2.5 });
      }
    }

    const shieldsCore = obsById.get('obs-shields-core');
    if (shieldsCore) {
      const shx = shieldsCore.x * tile;
      const shy = shieldsCore.y * tile;
      a.circle(shx, shy, 20).fill({ color: '#1e2f4f' }).stroke({ color: '#60a5fa', width: 2 });
      a.circle(shx, shy, 11 * pulse + 3).fill({ color: '#60a5fa', alpha: 0.45 });
      for (let h = 0; h < 6; h += 1) {
        const ang = (h * Math.PI) / 3 + spin * 0.25;
        a.circle(shx + Math.cos(ang) * 14, shy + Math.sin(ang) * 14, 2.8).fill({
          color: '#93c5fd',
        });
      }
    }

    const secDesk = obsById.get('obs-security-desk');
    if (secDesk) {
      const sx = secDesk.x * tile + 7;
      const sy = secDesk.y * tile + 6;
      for (let m = 0; m < 4; m += 1) {
        const blink = reduced || Math.floor(t * 3 + m) % 4 !== 0;
        a.roundRect(sx + m * 26, sy, 21, 16, 2)
          .fill({ color: blink ? '#1e3a44' : '#122229' })
          .stroke({ color: '#0b1014', width: 1.5 });
        a.circle(sx + m * 26 + 17, sy + 4, 1.5).fill({ color: '#ef4444', alpha: pulse });
      }
    }
    const secRack = obsById.get('obs-security-rack');
    if (secRack) {
      for (let r = 0; r < 6; r += 1) {
        const on = Math.floor(t * 4 + r) % 2 === 0;
        a.circle((secRack.x + 0.45) * tile, (secRack.y + 0.35 + r * 0.38) * tile, 2.2).fill({
          color: on ? '#4ade80' : '#38bdf8',
        });
      }
    }

    const commsRack = obsById.get('obs-comms-rack');
    if (commsRack) {
      const cx = commsRack.x * tile + 42;
      const cy = (commsRack.y + (commsRack.h ?? 0.9) / 2) * tile;
      a.roundRect(cx - 28, cy - 9, 56, 18, 3)
        .fill({ color: '#152128' })
        .stroke({ color: '#e879f9', width: 1.5 });
      for (let x = -20; x <= 20; x += 6) {
        const yOff = Math.sin(t * 7 + x * 0.35) * 4.5;
        a.circle(cx + x, cy + yOff, 1.7).fill({ color: '#f0abfc' });
      }
      for (let b = 0; b < 5; b += 1) {
        const barH = 4 + Math.abs(Math.sin(t * 5 + b * 1.3)) * 10;
        a.rect(cx + 42 + b * 7, cy + 7 - barH, 4.5, barH).fill({
          color: '#38bdf8',
        });
      }
    }

    const navHelm = obsById.get('obs-nav-helm');
    if (navHelm) {
      const nx = (navHelm.x + (navHelm.w ?? 1.15) - 0.3) * tile;
      const ny = (navHelm.y + (navHelm.h ?? 5.0) / 2) * tile;
      for (let s = 0; s < 5; s += 1) {
        const sy = ny - 48 + s * 24;
        const sx = nx - 3 + ((t * 14 + s * 7) % 8);
        a.circle(sx, sy, 1.4).fill({ color: '#bae6fd', alpha: 0.85 });
      }
    }

    const elecDist = obsById.get('obs-elec-distributor');
    if (elecDist) {
      a.circle(
        (elecDist.x + (elecDist.w ?? 1.5) / 2) * tile,
        (elecDist.y + (elecDist.h ?? 0.6) / 2) * tile,
        5.5,
      ).stroke({ color: '#facc15', width: 1.6, alpha: pulse });
    }
  }

  private drawDynamicMapOverlays(): void {
    const map = this.currentMap;
    const tile = map.tileSize;
    const g = this.taskOverlay;
    g.clear();
    if (map.id === 'dropship') return;

    const themeUi = (this.snapshot.theme ?? THEMES['aegis-orbital']).ui;
    const pulse = this.snapshot.reducedMotion ? 0.85 : 0.6 + 0.4 * Math.sin(this.animTime * 0.005);

    for (const task of map.tasks) {
      const tx = task.x * tile;
      const ty = task.y * tile;
      const isAssigned = this.snapshot.assignedTasks.includes(task.id);
      const isDone = this.snapshot.completedTasks.includes(task.id);

      if (isAssigned && !isDone) {
        g.circle(tx, ty, 13 + pulse * 4).stroke({
          color: themeUi.accent,
          width: this.snapshot.highContrastOutlines ? 2.6 : 2,
          alpha: 0.85 * pulse,
        });
        g.roundRect(tx - 7, ty - 7, 14, 14, 3)
          .fill({ color: themeUi.accent })
          .stroke({ color: '#15201a', width: 1.5 });
      } else {
        g.roundRect(tx - 5, ty - 5, 10, 10, 2)
          .fill({ color: isDone ? themeUi.mint : '#4a5a58', alpha: isDone ? 0.78 : 0.45 })
          .stroke({ color: '#83948c', width: 1, alpha: 0.5 });
      }
    }

    const breakerObs = map.id === 'skeld' ? this.obsById.get('obs-elec-breaker') : undefined;
    const sx = breakerObs
      ? (breakerObs.x + (breakerObs.w ?? 0.55) / 2) * tile
      : map.powerSwitch.x * tile;
    const sy = breakerObs
      ? (breakerObs.y + (breakerObs.h ?? 1.5) / 2) * tile
      : map.powerSwitch.y * tile;
    const alertColor = this.snapshot.sabotageActive ? themeUi.danger : themeUi.mint;
    g.roundRect(sx - 7, sy - 10, 14, 20, 3)
      .fill({ color: '#182224' })
      .stroke({ color: alertColor, width: 2 });
    g.circle(sx, sy, 3.8).fill({ color: alertColor, alpha: this.snapshot.sabotageActive ? pulse : 0.9 });

    const secDeskObs = map.id === 'skeld' ? this.obsById.get('obs-security-desk') : undefined;
    if (map.securityTerminal) {
      const stx = secDeskObs
        ? (secDeskObs.x + (secDeskObs.w ?? 3.6) / 2) * tile
        : map.securityTerminal.x * tile;
      const sty = secDeskObs
        ? (secDeskObs.y + (secDeskObs.h ?? 0.95) - 0.18) * tile
        : map.securityTerminal.y * tile;
      g.roundRect(stx - 14, sty - 5, 28, 9, 3)
        .fill({ color: '#132a36', alpha: 0.92 })
        .stroke({ color: '#38bdf8', width: 1.5, alpha: 0.9 });
    }
    if (map.adminTable) {
      const atx = map.adminTable.x * tile;
      const aty = map.adminTable.y * tile;
      g.roundRect(atx - 24, aty - 14, 48, 28, 5).stroke({
        color: '#4ade80',
        width: 1.5,
        alpha: 0.72,
      });
    }

    const camsOn = Boolean(this.snapshot.camsActive);
    for (const cam of map.cameras ?? []) {
      const rad = (cam.angle * Math.PI) / 180;
      const lx = cam.mountX * tile + Math.cos(rad) * 10;
      const ly = cam.mountY * tile + Math.sin(rad) * 10;
      if (camsOn) {
        g.circle(lx, ly, 5.5).fill({ color: '#ef4444', alpha: 0.35 * pulse });
        g.circle(lx, ly, 2.6).fill({ color: '#f87171', alpha: 0.95 });
      } else {
        g.circle(lx, ly, 2.0).fill({ color: '#475569', alpha: 0.8 });
      }
    }

    if (this.snapshot.isImpostor) {
      for (const vent of map.vents) {
        const isCurrent = this.snapshot.ventId === vent.id;
        g.roundRect(vent.x * tile - 17, vent.y * tile - 13, 34, 26, 5).stroke({
          color: isCurrent ? '#facc15' : '#a38ef8',
          width: isCurrent ? 2.8 : 1.6,
          alpha: isCurrent ? 0.95 : 0.75,
        });
      }
    }

    // Active sabotage station highlight + directional objective chevrons around self
    const selfPlayer = this.snapshot.players.find((p) => p.id === this.snapshot.selfId);
    const selfNode = selfPlayer ? this.actorNodes.get(selfPlayer.id) : undefined;
    const originX = selfNode ? selfNode.lastPos.x : selfPlayer?.x;
    const originY = selfNode ? selfNode.lastPos.y : selfPlayer?.y;

    const drawChevronToward = (tx: number, ty: number, distFromSelf: number, color: string, alpha: number) => {
      if (originX === undefined || originY === undefined) return;
      const dx = tx - originX;
      const dy = ty - originY;
      const dist = Math.hypot(dx, dy);
      if (dist < 76) return;
      const ang = Math.atan2(dy, dx);
      const ax = originX + Math.cos(ang) * distFromSelf;
      const ay = originY + Math.sin(ang) * distFromSelf;
      const tipX = ax + Math.cos(ang) * 9;
      const tipY = ay + Math.sin(ang) * 9;
      const leftX = ax + Math.cos(ang + 2.45) * 7.5;
      const leftY = ay + Math.sin(ang + 2.45) * 7.5;
      const rightX = ax + Math.cos(ang - 2.45) * 7.5;
      const rightY = ay + Math.sin(ang - 2.45) * 7.5;
      g.poly([tipX, tipY, leftX, leftY, ax, ay, rightX, rightY])
        .fill({ color, alpha })
        .stroke({ color: '#090d10', width: 1.4, alpha: alpha * 0.9 });
    };

    if (this.snapshot.sabotageActive) {
      const station = getSabotageStation(map, this.snapshot.sabotageKind ?? 'lights');
      const stx = station.x * tile;
      const sty = station.y * tile;
      g.circle(stx, sty, 17 + pulse * 7).stroke({
        color: '#ef4444',
        width: 2.6,
        alpha: 0.9 * pulse,
      });
      g.circle(stx, sty, 6.5).fill({ color: '#ef4444', alpha: 0.85 * pulse });
      drawChevronToward(stx, sty, 48, '#ef4444', 0.92 * pulse);
    }

    if (!this.snapshot.isImpostor && originX !== undefined && originY !== undefined) {
      const remaining = map.tasks.filter(
        (t) =>
          this.snapshot.assignedTasks.includes(t.id) &&
          !this.snapshot.completedTasks.includes(t.id),
      );
      let nearestTask: (typeof remaining)[number] | null = null;
      let nearestDist = Infinity;
      for (const t of remaining) {
        const d = Math.hypot(t.x * tile - originX, t.y * tile - originY);
        if (d < nearestDist) {
          nearestDist = d;
          nearestTask = t;
        }
      }
      if (nearestTask) {
        drawChevronToward(nearestTask.x * tile, nearestTask.y * tile, 40, themeUi.accent, 0.88);
      }
    }
  }

  private drawSkinOverlay(gfx: Graphics, skin: string, bounce: number): void {
    switch (skin) {
      case 'mechanic':
        gfx.roundRect(-10, -2 + bounce, 20, 10, 4).fill({ color: '#2563eb', alpha: 0.92 });
        gfx.rect(-4, -3 + bounce, 8, 5).fill({ color: '#60a5fa' });
        break;
      case 'security':
        gfx.roundRect(-10, -3 + bounce, 20, 11, 4).fill({ color: '#1e293b', alpha: 0.95 });
        gfx.circle(5, 1 + bounce, 2.2).fill({ color: '#facc15' });
        break;
      case 'med-coat':
        gfx.roundRect(-10.5, -3 + bounce, 21, 11.5, 4).fill({ color: '#f1f5f9', alpha: 0.95 });
        gfx.rect(-1.5, -3 + bounce, 3, 11).fill({ color: '#38bdf8', alpha: 0.6 });
        break;
      case 'hazmat':
        gfx.roundRect(-10.5, -2 + bounce, 21, 10.5, 4).fill({ color: '#eab308', alpha: 0.92 });
        gfx.rect(-9.5, 2 + bounce, 19, 3).fill({ color: '#1f2937' });
        break;
      case 'explorer-vest':
        gfx.roundRect(-10, -2 + bounce, 20, 10, 4).fill({ color: '#785a3a', alpha: 0.94 });
        gfx.rect(-7, 1 + bounce, 5, 4).fill({ color: '#b48a5a' });
        gfx.rect(2, 1 + bounce, 5, 4).fill({ color: '#b48a5a' });
        break;
      case 'suit-tux':
        gfx.roundRect(-10.5, -3 + bounce, 21, 11.5, 4).fill({ color: '#111827', alpha: 0.96 });
        gfx.poly([-3, -3 + bounce, 3, -3 + bounce, 0, 5 + bounce]).fill({ color: '#f8fafc' });
        gfx.circle(0, -1 + bounce, 1.8).fill({ color: '#ef4444' });
        break;
      case 'captain':
        gfx.roundRect(-10.5, -3 + bounce, 21, 11.5, 4).fill({ color: '#1e3a8a', alpha: 0.96 });
        gfx.rect(-10, -3 + bounce, 5, 2.5).fill({ color: '#facc15' });
        gfx.rect(5, -3 + bounce, 5, 2.5).fill({ color: '#facc15' });
        break;
      case 'cyber-armor':
        gfx.roundRect(-10.5, -3 + bounce, 21, 11.5, 4).fill({ color: '#0f172a', alpha: 0.96 });
        gfx.roundRect(-6, 0 + bounce, 12, 4, 2).fill({ color: '#38bdf8' });
        break;
    }
  }

  private drawVisorAccessory(gfx: Graphics, visor: string, visorX: number, bounce: number): void {
    const cy = -7 + bounce;
    const cx = visorX + 6.8;
    switch (visor) {
      case 'shades':
        gfx.roundRect(visorX + 0.5, cy - 3, 12.5, 5.5, 2).fill({ color: '#090d12' }).stroke({ color: '#334155', width: 1 });
        break;
      case 'bandage':
        gfx.roundRect(visorX - 4, cy + 2, 8, 3.2, 1).fill({ color: '#fde68a' }).stroke({ color: '#92400e', width: 0.8 });
        break;
      case 'blush':
        gfx.ellipse(visorX + 1.5, cy + 5, 2.6, 1.4).fill({ color: '#fb7185', alpha: 0.85 });
        gfx.ellipse(visorX + 11.5, cy + 5, 2.6, 1.4).fill({ color: '#fb7185', alpha: 0.85 });
        break;
      case 'mask':
        gfx.roundRect(visorX + 1, cy + 1.5, 11.5, 5.5, 2).fill({ color: '#2dd4bf' }).stroke({ color: '#0f172a', width: 1 });
        break;
      case 'cyber-visor':
        gfx.roundRect(visorX - 0.5, cy - 2.5, 14.5, 5.5, 2.5).fill({ color: '#0284c7' }).stroke({ color: '#7dd3fc', width: 1.2 });
        gfx.rect(visorX + 2, cy - 0.5, 9, 1.5).fill({ color: '#e0f2fe' });
        break;
      case 'scanner-hud':
        gfx.roundRect(visorX + 6, cy - 3.5, 8, 6, 1.5).fill({ color: '#ef4444', alpha: 0.8 }).stroke({ color: '#fca5a5', width: 1 });
        break;
      case 'monocle':
        gfx.circle(cx + 2, cy, 4).stroke({ color: '#facc15', width: 1.5 });
        break;
      case 'star-glasses':
        gfx.circle(visorX + 3.5, cy, 3.4).fill({ color: '#facc15' }).stroke({ color: '#0b1012', width: 1 });
        gfx.circle(visorX + 10, cy, 3.4).fill({ color: '#facc15' }).stroke({ color: '#0b1012', width: 1 });
        break;
    }
  }

  private drawHat(gfx: Graphics, hat: string, bounce: number, color: string): void {
    const topY = -15 + bounce;
    switch (hat) {
      case 'astronaut-cap':
        gfx.roundRect(-8, topY - 4, 16, 6, 3).fill({ color: '#e2e8f0' }).stroke({ color: '#0b1012', width: 1.4 });
        break;
      case 'leaf':
        gfx.moveTo(0, topY + 1).lineTo(0, topY - 7).stroke({ color: '#15803d', width: 2 });
        gfx.ellipse(4, topY - 8, 5, 2.6).fill({ color: '#4ade80' }).stroke({ color: '#0b1012', width: 1.2 });
        break;
      case 'chef':
        gfx.roundRect(-7, topY - 5, 14, 6, 2).fill({ color: '#f8fafc' }).stroke({ color: '#0b1012', width: 1.4 });
        gfx.circle(-4, topY - 7, 4.5).fill({ color: '#f8fafc' }).stroke({ color: '#0b1012', width: 1.3 });
        gfx.circle(4, topY - 7, 4.5).fill({ color: '#f8fafc' }).stroke({ color: '#0b1012', width: 1.3 });
        gfx.circle(0, topY - 9, 5).fill({ color: '#ffffff' }).stroke({ color: '#0b1012', width: 1.3 });
        break;
      case 'antenna':
        gfx.moveTo(0, topY + 1).lineTo(0, topY - 9).stroke({ color: '#94a3b8', width: 2 });
        gfx.circle(0, topY - 10, 3).fill({ color: '#38bdf8' }).stroke({ color: '#0b1012', width: 1.2 });
        break;
      case 'mini-crew':
        gfx.roundRect(-5, topY - 10, 10, 11, 5).fill({ color }).stroke({ color: '#0b1012', width: 1.4 });
        gfx.roundRect(-1, topY - 8, 6, 3.5, 1.5).fill({ color: '#9ed7e0' });
        break;
      case 'cherry':
        gfx.moveTo(0, topY + 1).lineTo(-3, topY - 8).lineTo(4, topY - 6).stroke({ color: '#15803d', width: 1.6 });
        gfx.circle(-3.5, topY - 8, 3.2).fill({ color: '#ef4444' }).stroke({ color: '#0b1012', width: 1.1 });
        gfx.circle(4, topY - 6, 3.2).fill({ color: '#dc2626' }).stroke({ color: '#0b1012', width: 1.1 });
        break;
      case 'explorer':
        gfx.ellipse(0, topY - 1, 13, 3.2).fill({ color: '#a16207' }).stroke({ color: '#0b1012', width: 1.4 });
        gfx.roundRect(-7, topY - 7, 14, 6.5, 3).fill({ color: '#ca8a04' }).stroke({ color: '#0b1012', width: 1.4 });
        break;
      case 'halo':
        gfx.ellipse(0, topY - 7, 9, 3).stroke({ color: '#fde047', width: 2.5 });
        break;
      case 'plasma-crest':
        gfx.poly([-6, topY + 1, -2, topY - 9, 2, topY - 5, 6, topY - 10, 7, topY + 1])
          .fill({ color: '#38bdf8' })
          .stroke({ color: '#0b1012', width: 1.4 });
        break;
      case 'visor-horn':
        gfx.poly([-8, topY + 1, -11, topY - 9, -3, topY - 2]).fill({ color: '#f8fafc' }).stroke({ color: '#0b1012', width: 1.2 });
        gfx.poly([8, topY + 1, 11, topY - 9, 3, topY - 2]).fill({ color: '#f8fafc' }).stroke({ color: '#0b1012', width: 1.2 });
        break;
      case 'viking':
        gfx.roundRect(-9, topY - 6, 18, 7, 4).fill({ color: '#64748b' }).stroke({ color: '#0b1012', width: 1.5 });
        gfx.poly([-8, topY - 3, -14, topY - 10, -7, topY - 6]).fill({ color: '#f8fafc' }).stroke({ color: '#0b1012', width: 1.2 });
        gfx.poly([8, topY - 3, 14, topY - 10, 7, topY - 6]).fill({ color: '#f8fafc' }).stroke({ color: '#0b1012', width: 1.2 });
        break;
      case 'top-hat':
        gfx.rect(-11, topY - 2, 22, 3).fill({ color: '#111827' }).stroke({ color: '#0b1012', width: 1.2 });
        gfx.roundRect(-7, topY - 12, 14, 10, 2).fill({ color: '#1f2937' }).stroke({ color: '#0b1012', width: 1.4 });
        gfx.rect(-7, topY - 4, 14, 2).fill({ color: '#ef4444' });
        break;
      case 'captain-cap':
        gfx.roundRect(-10, topY - 6, 20, 7, 3).fill({ color: '#1e3a8a' }).stroke({ color: '#0b1012', width: 1.5 });
        gfx.rect(-10, topY - 1, 20, 2.5).fill({ color: '#0f172a' });
        gfx.circle(0, topY - 3.5, 2.2).fill({ color: '#facc15' });
        break;
      case 'crown':
        gfx.poly([-9, topY + 1, -9, topY - 8, -4, topY - 4, 0, topY - 10, 4, topY - 4, 9, topY - 8, 9, topY + 1])
          .fill({ color: '#facc15' })
          .stroke({ color: '#0b1012', width: 1.5, join: 'round' });
        gfx.circle(0, topY - 3, 1.8).fill({ color: '#ef4444' });
        break;
    }
  }

  private drawPet(gfx: Graphics, pet: string, bob: number): void {
    gfx.clear();
    if (!pet || pet === 'none') return;
    gfx.ellipse(0, 8, 7, 2.6).fill({ color: '#000000', alpha: 0.25 });
    switch (pet) {
      case 'mini-bot':
        gfx.roundRect(-6, -4 + bob, 12, 10, 2.5).fill({ color: '#64748b' }).stroke({ color: '#0b1012', width: 1.5 });
        gfx.rect(-4, -1 + bob, 8, 3).fill({ color: '#38bdf8' });
        gfx.moveTo(0, -4 + bob).lineTo(0, -8 + bob).stroke({ color: '#94a3b8', width: 1.5 });
        gfx.circle(0, -8 + bob, 1.8).fill({ color: '#facc15' });
        break;
      case 'slime-blob':
        gfx.roundRect(-7, -2 + bob, 14, 9, 5).fill({ color: '#4ade80' }).stroke({ color: '#0b1012', width: 1.5 });
        gfx.circle(-2.5, 1.5 + bob, 1.4).fill({ color: '#0f172a' });
        gfx.circle(2.5, 1.5 + bob, 1.4).fill({ color: '#0f172a' });
        break;
      case 'squig-alien':
        gfx.circle(0, 1 + bob, 6.5).fill({ color: '#a855f7' }).stroke({ color: '#0b1012', width: 1.5 });
        gfx.circle(0, 0 + bob, 2.6).fill({ color: '#f8fafc' });
        gfx.circle(0, 0 + bob, 1.2).fill({ color: '#0f172a' });
        break;
      case 'astro-pup':
        gfx.roundRect(-6.5, -2 + bob, 13, 8.5, 4).fill({ color: '#f59e0b' }).stroke({ color: '#0b1012', width: 1.5 });
        gfx.circle(-5, -2 + bob, 2.5).fill({ color: '#b45309' });
        gfx.circle(5, -2 + bob, 2.5).fill({ color: '#b45309' });
        gfx.circle(-2, 1 + bob, 1.2).fill({ color: '#0f172a' });
        gfx.circle(2, 1 + bob, 1.2).fill({ color: '#0f172a' });
        break;
      case 'ufo-drone':
        gfx.ellipse(0, 1 + bob, 8.5, 3.5).fill({ color: '#94a3b8' }).stroke({ color: '#0b1012', width: 1.4 });
        gfx.circle(0, -1 + bob, 4).fill({ color: '#38bdf8' }).stroke({ color: '#0b1012', width: 1.2 });
        break;
    }
  }

  private drawActorShape(
    gfx: Graphics,
    color: string,
    alive: boolean,
    facing: number,
    walkPhase: number,
    isSelf: boolean,
    isAlly: boolean,
    inVent: boolean,
    cosmetics?: CosmeticLoadout,
  ): void {
    gfx.clear();
    const darkSuit = darkenHex(color, 0.7);
    const highContrast = Boolean(this.snapshot.highContrastOutlines);
    const outline = isAlly ? '#f06b55' : isSelf ? '#ffffff' : '#0b1012';
    const outlineWidth = (isSelf || isAlly ? 2.3 : 1.9) + (highContrast ? 1.1 : 0);

    if (!alive) {
      const bob = this.snapshot.reducedMotion ? 0 : Math.sin(this.animTime * 0.005 + walkPhase) * 3;
      gfx.ellipse(0, 18, 10, 4).fill({ color: '#000000', alpha: 0.22 });
      const bpX = facing >= 0 ? -13 : 6;
      gfx.roundRect(bpX, -4 + bob, 7, 13, 3).fill({ color: darkSuit, alpha: 0.55 });
      gfx
        .moveTo(-11, -4 + bob)
        .quadraticCurveTo(-11, -18 + bob, 0, -18 + bob)
        .quadraticCurveTo(11, -18 + bob, 11, -4 + bob)
        .lineTo(11, 12 + bob)
        .lineTo(6, 8 + bob)
        .lineTo(0, 13 + bob)
        .lineTo(-6, 8 + bob)
        .lineTo(-11, 12 + bob)
        .closePath()
        .fill({ color, alpha: 0.55 })
        .stroke({ color: outline, width: 1.4, alpha: 0.65 });
      const visorX = facing >= 0 ? -1 : -10;
      gfx.roundRect(visorX, -11 + bob, 11, 6.5, 3.5).fill({ color: '#bce8ee', alpha: 0.7 });
      if (cosmetics?.hat && cosmetics.hat !== 'none') {
        this.drawHat(gfx, cosmetics.hat, bob - 2, color);
      }
      return;
    }

    if (inVent) {
      gfx.circle(0, 0, 18).fill({ color: '#a38ef8', alpha: 0.2 }).stroke({ color: '#facc15', width: 2 });
      gfx
        .roundRect(-10, -10, 20, 16, 8)
        .fill({ color, alpha: 0.55 })
        .stroke({ color: '#ffffff', width: 1.6, alpha: 0.75 });
      const visorX = facing >= 0 ? -2 : -10;
      gfx.roundRect(visorX, -7, 12, 6, 3).fill({ color: '#9ed7e0', alpha: 0.85 });
      return;
    }

    gfx.ellipse(0, 15, 13, 5).fill({ color: '#000000', alpha: 0.38 });

    const stride = this.snapshot.reducedMotion ? 0 : Math.sin(walkPhase) * 3.5;
    const bounce = this.snapshot.reducedMotion
      ? 0
      : Math.abs(Math.cos(walkPhase)) * (Math.abs(stride) > 0.2 ? -1.5 : 0);

    const packX = facing >= 0 ? -15 : 8;
    gfx
      .roundRect(packX, -5 + bounce, 7, 15, 3.5)
      .fill({ color: darkSuit })
      .stroke({ color: '#0b1012', width: 1.8 });

    gfx
      .roundRect(-8, 6 + stride * 0.6, 6.5, 9, 3)
      .fill({ color: darkSuit })
      .stroke({ color: '#0b1012', width: 1.8 });
    gfx
      .roundRect(1.5, 6 - stride * 0.6, 6.5, 9, 3)
      .fill({ color })
      .stroke({ color: '#0b1012', width: 1.8 });

    gfx
      .roundRect(-11, -15 + bounce, 22, 24, 10)
      .fill({ color })
      .stroke({ color: outline, width: outlineWidth });

    gfx.roundRect(-9.5, 1 + bounce, 19, 6.5, 4).fill({ color: darkSuit, alpha: 0.45 });

    if (cosmetics?.skin && cosmetics.skin !== 'none') {
      this.drawSkinOverlay(gfx, cosmetics.skin, bounce);
    }

    const visorX = facing >= 0 ? -2 : -11.5;
    gfx
      .roundRect(visorX, -10.5 + bounce, 13.5, 7.5, 4)
      .fill({ color: '#9ed7e0' })
      .stroke({ color: '#0b1012', width: 1.5 });
    gfx
      .roundRect(visorX + 2.2, -9 + bounce, 7.5, 2.5, 1.5)
      .fill({ color: '#ebfcff', alpha: 0.9 });

    if (cosmetics?.visor && cosmetics.visor !== 'none') {
      this.drawVisorAccessory(gfx, cosmetics.visor, visorX, bounce);
    }
    if (cosmetics?.hat && cosmetics.hat !== 'none') {
      this.drawHat(gfx, cosmetics.hat, bounce, color);
    }
  }

  private computeWallCorners(map: GameMap, tile: number): Vec2[] {
    const corners: Vec2[] = [];
    for (let vy = 0; vy <= map.height; vy += 1) {
      for (let vx = 0; vx <= map.width; vx += 1) {
        const w00 = isTileWalkable(map, vx - 0.5, vy - 0.5) ? 1 : 0;
        const w10 = isTileWalkable(map, vx + 0.5, vy - 0.5) ? 1 : 0;
        const w01 = isTileWalkable(map, vx - 0.5, vy + 0.5) ? 1 : 0;
        const w11 = isTileWalkable(map, vx + 0.5, vy + 0.5) ? 1 : 0;
        const count = w00 + w10 + w01 + w11;
        if (count === 1 || count === 3 || (count === 2 && w00 === w11)) {
          corners.push({ x: vx * tile, y: vy * tile });
        }
      }
    }
    for (const obs of map.obstacles ?? []) {
      if (!obs.blocksVision || obs.shape !== 'rect') continue;
      const x1 = obs.x * tile;
      const y1 = obs.y * tile;
      const x2 = x1 + (obs.w ?? 0) * tile;
      const y2 = y1 + (obs.h ?? 0) * tile;
      corners.push({ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x1, y: y2 }, { x: x2, y: y2 });
    }
    return corners;
  }

  private castVisibilityRay(
    map: GameMap,
    origin: Vec2,
    angle: number,
    radius: number,
    tile: number,
  ): Vec2 {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const ox = origin.x / tile;
    const oy = origin.y / tile;
    const maxT = radius / tile;

    let mapX = Math.floor(ox);
    let mapY = Math.floor(oy);
    const deltaDistX = Math.abs(cos) < 1e-8 ? 1e30 : Math.abs(1 / cos);
    const deltaDistY = Math.abs(sin) < 1e-8 ? 1e30 : Math.abs(1 / sin);

    const stepX = cos < 0 ? -1 : 1;
    const stepY = sin < 0 ? -1 : 1;
    let sideDistX =
      Math.abs(cos) < 1e-8
        ? 1e30
        : cos < 0
          ? (ox - mapX) * deltaDistX
          : (mapX + 1 - ox) * deltaDistX;
    let sideDistY =
      Math.abs(sin) < 1e-8
        ? 1e30
        : sin < 0
          ? (oy - mapY) * deltaDistY
          : (mapY + 1 - oy) * deltaDistY;

    let distTiles = maxT;
    for (let i = 0; i < 64; i += 1) {
      let nextT: number;
      if (sideDistX < sideDistY) {
        nextT = sideDistX;
        sideDistX += deltaDistX;
        mapX += stepX;
      } else {
        nextT = sideDistY;
        sideDistY += deltaDistY;
        mapY += stepY;
      }
      if (nextT >= maxT) {
        distTiles = maxT;
        break;
      }
      if (!isTileWalkable(map, mapX + 0.5, mapY + 0.5)) {
        distTiles = nextT;
        break;
      }
    }

    let distPx = Math.min(radius, distTiles * tile + 2);
    for (const obs of this.visionObstacles) {
      const hit = rayRectIntersectionDist(
        origin.x,
        origin.y,
        cos,
        sin,
        distPx,
        obs.x1,
        obs.y1,
        obs.x2,
        obs.y2,
      );
      if (hit !== null && hit + 2 < distPx) {
        distPx = hit + 2;
      }
    }

    return {
      x: origin.x + cos * distPx,
      y: origin.y + sin * distPx,
    };
  }

  private drawVisibilityPolygon(map: GameMap, origin: Vec2, radius: number): void {
    const tile = map.tileSize;
    this.selfMask.clear();

    const rawAngles: number[] = [];
    const baseRays = 72;
    for (let i = 0; i < baseRays; i += 1) {
      rawAngles.push((i / baseRays) * Math.PI * 2 - Math.PI);
    }

    const reachSq = (radius + 24) * (radius + 24);
    for (const corner of this.wallCorners) {
      const dx = corner.x - origin.x;
      const dy = corner.y - origin.y;
      if (dx * dx + dy * dy > reachSq) continue;
      const a = Math.atan2(dy, dx);
      rawAngles.push(a - 0.0008, a, a + 0.0008);
    }

    const normalized = rawAngles
      .map((a) => {
        let wrapped = a;
        while (wrapped <= -Math.PI) wrapped += Math.PI * 2;
        while (wrapped > Math.PI) wrapped -= Math.PI * 2;
        return wrapped;
      })
      .sort((a, b) => a - b);

    const points: number[] = [];
    let prevAngle = -Infinity;
    for (const angle of normalized) {
      if (angle - prevAngle < 1e-5) continue;
      prevAngle = angle;
      const hit = this.castVisibilityRay(map, origin, angle, radius, tile);
      points.push(hit.x, hit.y);
    }

    if (points.length >= 6) {
      this.selfMask.poly(points).fill({ color: '#ffffff' });
    }
  }

  private drawFrame(deltaMs = 16): void {
    if (!this.mounted) return;
    this.animTime += deltaMs;
    const map = this.currentMap;

    const axes = {
      x:
        Number(this.keys.has('d') || this.keys.has('arrowright')) -
        Number(this.keys.has('a') || this.keys.has('arrowleft')),
      y:
        Number(this.keys.has('s') || this.keys.has('arrowdown')) -
        Number(this.keys.has('w') || this.keys.has('arrowup')),
    };
    const magnitude = Math.hypot(axes.x, axes.y);
    const now = performance.now();
    let desiredDir: Vec2 = { x: 0, y: 0 };
    const canMoveLocally =
      (this.snapshot.phase === 'playing' || this.snapshot.phase === 'lobby') &&
      !this.snapshot.ventId &&
      !this.snapshot.inputDisabled;

    if (canMoveLocally) {
      if (magnitude > 0) {
        const nx = axes.x / magnitude;
        const ny = axes.y / magnitude;
        desiredDir = { x: nx, y: ny };
        const dirChanged =
          Math.abs(nx - this.lastSentX) > 0.01 || Math.abs(ny - this.lastSentY) > 0.01;
        if (!this.moving || dirChanged || now - this.lastInput > 220) {
          this.onMove(nx, ny);
          this.lastInput = now;
          this.lastSentX = nx;
          this.lastSentY = ny;
          this.moving = true;
        }
      } else {
        if (this.moving) {
          this.onMove(0, 0);
          this.moving = false;
          this.lastSentX = 0;
          this.lastSentY = 0;
          this.lastStopSync = now;
        } else if (
          !this.snapshot.joystickActive &&
          Math.hypot(this.snapshot.input.x, this.snapshot.input.y) > 0.01 &&
          now - this.lastStopSync > 140
        ) {
          this.onMove(0, 0);
          this.lastStopSync = now;
        }
        const joyInput = this.snapshot.joystickActive ? this.snapshot.localInput : undefined;
        if (joyInput && Math.hypot(joyInput.x, joyInput.y) > 0.01) {
          desiredDir = joyInput;
        }
      }
    } else {
      this.localTrail = [];
    }

    const reduced = Boolean(this.snapshot.reducedMotion);
    if (this.lastMachineDrawAt < 0 || (!reduced && this.animTime - this.lastMachineDrawAt >= 33)) {
      this.lastMachineDrawAt = this.animTime;
      this.drawAnimatedMachines(map.tileSize);
    }

    const overlayKey = `${this.activeMapKey}|${this.activeThemeId}|${this.snapshot.assignedTasks.join(',')}|${this.snapshot.completedTasks.join(',')}|${this.snapshot.sabotageActive}|${this.snapshot.sabotageKind ?? ''}|${this.snapshot.isImpostor}|${this.snapshot.ventId ?? ''}|${Boolean(this.snapshot.camsActive)}|${Boolean(this.snapshot.highContrastOutlines)}|${reduced}`;
    if (
      overlayKey !== this.lastOverlayKey ||
      (!reduced && this.animTime - this.lastOverlayDrawAt >= 50)
    ) {
      this.lastOverlayKey = overlayKey;
      this.lastOverlayDrawAt = this.animTime;
      this.drawDynamicMapOverlays();
    }

    const bodiesKey = this.snapshot.bodies
      .map((b) => `${b.id}:${Math.round(b.x)},${Math.round(b.y)},${b.color}`)
      .join('|');
    if (bodiesKey !== this.lastBodiesKey) {
      this.lastBodiesKey = bodiesKey;
      this.bodyGraphics.clear();
      for (const body of this.snapshot.bodies) {
        const dark = darkenHex(body.color, 0.7);
        this.bodyGraphics.ellipse(body.x, body.y + 8, 15, 6).fill({ color: '#000000', alpha: 0.35 });
        this.bodyGraphics
          .roundRect(body.x - 13, body.y - 3, 22, 13, 6)
          .fill({ color: body.color })
          .stroke({ color: '#0b1012', width: 1.8 });
        this.bodyGraphics
          .roundRect(body.x - 10, body.y + 3, 16, 6, 3)
          .fill({ color: dark, alpha: 0.55 });
        this.bodyGraphics
          .rect(body.x + 6, body.y - 1, 9, 4)
          .fill({ color: '#f3f2ea' })
          .stroke({ color: '#0b1012', width: 1.2 });
        this.bodyGraphics.circle(body.x + 15, body.y - 1.5, 3).fill({ color: '#f3f2ea' });
        this.bodyGraphics.circle(body.x + 15, body.y + 3.5, 3).fill({ color: '#f3f2ea' });
      }
    }

    const activeIds = new Set(this.snapshot.players.map((player) => player.id));
    for (const [id, node] of this.actorNodes) {
      if (!activeIds.has(id)) {
        this.actors.removeChild(node.container);
        node.container.destroy({ children: true });
        this.actorNodes.delete(id);
        this.remoteTrack.delete(id);
      }
    }

    const highContrast = Boolean(this.snapshot.highContrastOutlines);
    const ghostBobStep = reduced ? 0 : Math.round(this.animTime * 0.012);

    for (const player of this.snapshot.players) {
      let node = this.actorNodes.get(player.id);
      if (!node) {
        const container = new Container();
        const petGfx = new Graphics();
        const gfx = new Graphics();
        const label = new Text({
          text: player.name,
          style: {
            fontFamily: 'Plus Jakarta Sans, sans-serif',
            fontSize: 11,
            fontWeight: '600',
            fill: '#eff4ee',
            stroke: { color: '#080c0e', width: 3 },
          },
        });
        label.anchor.set(0.5, 1);
        label.position.set(0, -26);
        container.addChild(petGfx, gfx, label);
        this.actors.addChild(container);
        node = {
          container,
          petGfx,
          gfx,
          label,
          walkPhase: 0,
          lastPos: { x: player.x, y: player.y },
          petPos: { x: player.facing >= 0 ? -20 : 20, y: 10 },
          lastDrawKey: '',
          lastPetKey: '',
          lastLabelText: player.name,
          lastLabelFill: '#eff4ee',
        };
        this.actorNodes.set(player.id, node);
      }

      const isSelf = player.id === this.snapshot.selfId;
      const isAlly = this.snapshot.isImpostor && this.snapshot.allies.includes(player.id);
      const isVentedSelf = isSelf && Boolean(this.snapshot.ventId);
      const prevX = node.lastPos.x;
      const prevY = node.lastPos.y;

      if (isSelf) {
        const dirMag = Math.hypot(desiredDir.x, desiredDir.y);
        if (isVentedSelf || (this.snapshot.phase !== 'playing' && this.snapshot.phase !== 'lobby')) {
          node.lastPos.x = player.x;
          node.lastPos.y = player.y;
          this.localTrail = [];
        } else {
          if (dirMag > 0) {
            this.lastLocalMoveAt = now;
            const stepX = ((desiredDir.x / dirMag) * this.snapshot.speed * deltaMs) / 1000;
            const stepY = ((desiredDir.y / dirMag) * this.snapshot.speed * deltaMs) / 1000;
            if (!player.alive) {
              node.lastPos.x = Math.max(0, Math.min(pixelWidth(map), node.lastPos.x + stepX));
              node.lastPos.y = Math.max(0, Math.min(pixelHeight(map), node.lastPos.y + stepY));
            } else if (isWalkable(map, node.lastPos.x + stepX, node.lastPos.y + stepY)) {
              node.lastPos.x += stepX;
              node.lastPos.y += stepY;
            } else if (
              Math.abs(stepX) > 0.01 &&
              isWalkable(map, node.lastPos.x + stepX, node.lastPos.y)
            ) {
              node.lastPos.x += stepX;
            } else if (
              Math.abs(stepY) > 0.01 &&
              isWalkable(map, node.lastPos.x, node.lastPos.y + stepY)
            ) {
              node.lastPos.y += stepY;
            }
          }

          this.localTrail.push({ at: now, x: node.lastPos.x, y: node.lastPos.y });
          const trailCutoff = now - 1_600;
          while (this.localTrail.length > 1 && this.localTrail[0]!.at < trailCutoff) {
            this.localTrail.shift();
          }

          let minTrailDist = Math.hypot(player.x - node.lastPos.x, player.y - node.lastPos.y);
          for (const pt of this.localTrail) {
            const d = Math.hypot(player.x - pt.x, player.y - pt.y);
            if (d < minTrailDist) minTrailDist = d;
          }

          const serverStopped =
            dirMag === 0 &&
            Math.hypot(this.snapshot.input.x, this.snapshot.input.y) < 0.01 &&
            now - this.lastLocalMoveAt > 420 &&
            now - this.lastServerMoveAt > 180;

          if (minTrailDist > 128) {
            node.lastPos.x = player.x;
            node.lastPos.y = player.y;
            this.localTrail = [{ at: now, x: player.x, y: player.y }];
          } else if (minTrailDist > 36) {
            const reconcile = 1 - Math.exp(-deltaMs / 170);
            const nextX = node.lastPos.x + (player.x - node.lastPos.x) * reconcile;
            const nextY = node.lastPos.y + (player.y - node.lastPos.y) * reconcile;
            if (!player.alive || isWalkable(map, nextX, nextY)) {
              node.lastPos.x = nextX;
              node.lastPos.y = nextY;
            } else {
              node.lastPos.x = player.x;
              node.lastPos.y = player.y;
            }
          } else if (serverStopped) {
            const distToServer = Math.hypot(player.x - node.lastPos.x, player.y - node.lastPos.y);
            if (distToServer > 4) {
              const settle = 1 - Math.exp(-deltaMs / 110);
              const nextX = node.lastPos.x + (player.x - node.lastPos.x) * settle;
              const nextY = node.lastPos.y + (player.y - node.lastPos.y) * settle;
              if (!player.alive || isWalkable(map, nextX, nextY)) {
                node.lastPos.x = nextX;
                node.lastPos.y = nextY;
              } else {
                node.lastPos.x = player.x;
                node.lastPos.y = player.y;
              }
            }
          }
        }
      } else {
        let track = this.remoteTrack.get(player.id);
        if (!track) {
          track = {
            targetX: player.x,
            targetY: player.y,
            lastSnapX: player.x,
            lastSnapY: player.y,
            vx: 0,
            vy: 0,
            at: now,
          };
          this.remoteTrack.set(player.id, track);
        } else if (
          Math.abs(player.x - track.lastSnapX) > 0.05 ||
          Math.abs(player.y - track.lastSnapY) > 0.05
        ) {
          const dtSec = Math.max(0.02, Math.min(0.35, (now - track.at) / 1000));
          const jump = Math.hypot(player.x - track.lastSnapX, player.y - track.lastSnapY);
          if (jump > 110) {
            node.lastPos.x = player.x;
            node.lastPos.y = player.y;
            track.vx = 0;
            track.vy = 0;
          } else {
            const maxV = this.snapshot.speed * 1.15;
            let rawVx = (player.x - track.lastSnapX) / dtSec;
            let rawVy = (player.y - track.lastSnapY) / dtSec;
            const vMag = Math.hypot(rawVx, rawVy);
            if (vMag > maxV) {
              rawVx = (rawVx / vMag) * maxV;
              rawVy = (rawVy / vMag) * maxV;
            }
            track.vx = track.vx * 0.35 + rawVx * 0.65;
            track.vy = track.vy * 0.35 + rawVy * 0.65;
          }
          track.lastSnapX = player.x;
          track.lastSnapY = player.y;
          track.targetX = player.x;
          track.targetY = player.y;
          track.at = now;
        } else if (now - track.at > 220) {
          track.vx *= 0.65;
          track.vy *= 0.65;
          if (Math.hypot(track.vx, track.vy) < 4) {
            track.vx = 0;
            track.vy = 0;
          }
        }

        const sinceSnapshotSec = Math.min(0.085, Math.max(0, (now - track.at) / 1000));
        const aimX = track.targetX + track.vx * sinceSnapshotSec;
        const aimY = track.targetY + track.vy * sinceSnapshotSec;
        const stepDx = (track.vx * deltaMs) / 1000;
        const stepDy = (track.vy * deltaMs) / 1000;
        const blend = 1 - Math.exp(-deltaMs / 55);
        const candX = node.lastPos.x + stepDx + (aimX - (node.lastPos.x + stepDx)) * blend;
        const candY = node.lastPos.y + stepDy + (aimY - (node.lastPos.y + stepDy)) * blend;
        if (!player.alive || isWalkable(map, candX, candY)) {
          node.lastPos.x = candX;
          node.lastPos.y = candY;
        } else {
          node.lastPos.x += (track.targetX - node.lastPos.x) * blend;
          node.lastPos.y += (track.targetY - node.lastPos.y) * blend;
        }
      }

      const movedDist = Math.hypot(node.lastPos.x - prevX, node.lastPos.y - prevY);
      if (movedDist > 0.35 && !isVentedSelf) {
        node.walkPhase += movedDist * 0.16;
        if (isSelf && player.alive && !reduced && now - this.lastFootstepAt > 140) {
          this.lastFootstepAt = now;
          this.fxParticles.push({
            x: node.lastPos.x + (Math.random() - 0.5) * 8,
            y: node.lastPos.y + 13,
            vx: (Math.random() - 0.5) * 14,
            vy: -8 - Math.random() * 10,
            life: 0,
            maxLife: 340,
            size: 2.8,
            color: map.environment === 'snow' ? '#e2e8f0' : '#94a3b8',
          });
        }
      } else {
        node.walkPhase = 0;
      }

      const localFacing =
        isSelf && Math.abs(desiredDir.x) > 0.1 ? (desiredDir.x < 0 ? -1 : 1) : player.facing;
      node.container.position.set(node.lastPos.x, node.lastPos.y);
      node.container.zIndex = node.lastPos.y;

      const labelText = isVentedSelf ? `${player.name} (VENT)` : player.name;
      if (labelText !== node.lastLabelText) {
        node.lastLabelText = labelText;
        node.label.text = labelText;
      }
      const labelFill = isAlly ? '#ff9885' : player.alive ? '#eff4ee' : '#96a8a3';
      if (labelFill !== node.lastLabelFill) {
        node.lastLabelFill = labelFill;
        node.label.style.fill = labelFill;
      }

      const cKey = cosmeticsKey(player.cosmetics);
      const animBucket = player.alive ? Math.round(node.walkPhase * 4) : ghostBobStep;
      const drawKey = `${player.color}|${player.alive ? 1 : 0}|${localFacing >= 0 ? 1 : -1}|${animBucket}|${isSelf ? 1 : 0}|${isAlly ? 1 : 0}|${isVentedSelf ? 1 : 0}|${highContrast ? 1 : 0}|${reduced ? 1 : 0}|${cKey}`;
      if (drawKey !== node.lastDrawKey) {
        node.lastDrawKey = drawKey;
        this.drawActorShape(
          node.gfx,
          player.color,
          player.alive,
          localFacing,
          node.walkPhase,
          isSelf,
          isAlly,
          isVentedSelf,
          player.cosmetics,
        );
      }

      // Smoothly trail equipped pet behind player
      const petId = player.cosmetics?.pet ?? 'none';
      if (player.alive && !isVentedSelf && petId !== 'none') {
        const targetPetX = localFacing >= 0 ? -21 : 21;
        const targetPetY = 10;
        const petBlend = 1 - Math.exp(-deltaMs / 130);
        node.petPos.x += (targetPetX - node.petPos.x) * petBlend;
        node.petPos.y += (targetPetY - node.petPos.y) * petBlend;
        node.petGfx.position.set(node.petPos.x, node.petPos.y);
        const petBobStep = reduced ? 0 : Math.round(this.animTime * 0.015);
        const petKey = `${petId}|${petBobStep}`;
        if (petKey !== node.lastPetKey) {
          node.lastPetKey = petKey;
          const bob = reduced ? 0 : Math.sin(this.animTime * 0.008) * 2.2;
          this.drawPet(node.petGfx, petId, bob);
        }
        node.petGfx.visible = true;
      } else {
        node.petGfx.visible = false;
      }
    }

    // Update atmospheric particles, footsteps & task bursts
    this.fxLayer.clear();
    if (!reduced) {
      if (this.fxParticles.length < 36 && map.environment === 'snow' && Math.random() < 0.35) {
        this.fxParticles.push({
          x: Math.random() * pixelWidth(map),
          y: -16,
          vx: -14 + Math.random() * 10,
          vy: 34 + Math.random() * 24,
          life: 0,
          maxLife: 4500,
          size: 1.8 + Math.random() * 1.4,
          color: '#f1f5f9',
        });
      }
      const nextParticles: typeof this.fxParticles = [];
      for (const pt of this.fxParticles) {
        pt.life += deltaMs;
        if (pt.life >= pt.maxLife) continue;
        pt.x += (pt.vx * deltaMs) / 1000;
        pt.y += (pt.vy * deltaMs) / 1000;
        const alpha = (1 - pt.life / pt.maxLife) * 0.62;
        this.fxLayer.circle(pt.x, pt.y, pt.size).fill({ color: pt.color, alpha });
        nextParticles.push(pt);
      }
      this.fxParticles = nextParticles;
    } else if (this.fxParticles.length > 0) {
      this.fxParticles = [];
    }

    const self = this.snapshot.players.find((player) => player.id === this.snapshot.selfId);
    const spectated =
      self && !self.alive && this.snapshot.spectateId
        ? this.snapshot.players.find((player) => player.id === this.snapshot.spectateId && player.alive)
        : undefined;
    const camTarget = spectated ?? self;
    if (camTarget) {
      const baseScale = this.snapshot.phase === 'lobby'
        ? Math.min(this.app.screen.width / 640, this.app.screen.height / 460, 1.45)
        : Math.min(this.app.screen.width / 760, this.app.screen.height / 520, 1.3);
      this.world.scale.set(Math.max(baseScale, 0.58));
      const targetNode = this.actorNodes.get(camTarget.id);
      const camX = targetNode ? targetNode.lastPos.x : camTarget.x;
      const camY = targetNode ? targetNode.lastPos.y : camTarget.y;
      this.world.position.set(
        this.app.screen.width / 2 - camX * this.world.scale.x,
        this.app.screen.height / 2 - camY * this.world.scale.y,
      );
    }

    if (this.snapshot.phase === 'lobby') {
      this.darkness.visible = false;
      return;
    }

    this.darkness.visible = true;
    const worldTheme = (this.snapshot.theme ?? THEMES['aegis-orbital']).world;
    const isLightsDark =
      this.snapshot.sabotageActive &&
      (!this.snapshot.sabotageKind || this.snapshot.sabotageKind === 'lights');
    const darknessKey = `${this.activeMapKey}|${this.activeThemeId}|${isLightsDark ? 1 : 0}`;
    if (darknessKey !== this.lastDarknessKey) {
      this.lastDarknessKey = darknessKey;
      this.darkness
        .clear()
        .rect(-360, -280, pixelWidth(map) + 720, pixelHeight(map) + 560)
        .fill({
          color: isLightsDark ? worldTheme.sabotageDarkness : worldTheme.darknessColor,
          alpha: 0.78,
        });
    }

    if (self) {
      const selfNode = this.actorNodes.get(self.id);
      const origin = selfNode ? selfNode.lastPos : self;
      const radius = this.snapshot.vision * this.snapshot.visionScale;
      const movedSinceMask =
        !Number.isFinite(this.lastMaskX) ||
        Math.hypot(origin.x - this.lastMaskX, origin.y - this.lastMaskY) > 0.65;
      const radiusChanged =
        !Number.isFinite(this.lastMaskRadius) || Math.abs(radius - this.lastMaskRadius) > 0.5;
      const aliveChanged = this.lastMaskAlive !== self.alive;

      if (aliveChanged || (!self.alive ? false : movedSinceMask || radiusChanged)) {
        this.lastMaskAlive = self.alive;
        this.lastMaskX = origin.x;
        this.lastMaskY = origin.y;
        this.lastMaskRadius = radius;
        if (!self.alive) {
          this.selfMask
            .clear()
            .rect(-360, -280, pixelWidth(map) + 720, pixelHeight(map) + 560)
            .fill({ color: '#ffffff' });
        } else {
          this.drawVisibilityPolygon(map, origin, radius);
        }
      }
    }
  }
}
