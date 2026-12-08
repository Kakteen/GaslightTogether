import { Application, Container, Graphics, Text } from 'pixi.js';
import {
  isTileWalkable,
  isWalkable,
  pixelHeight,
  pixelWidth,
  rayRectIntersectionDist,
  STATION_MAP,
} from '../game/map';
import type { Vec2 } from '../game/types';
import { THEMES, type ThemeDefinition } from '../ui/themes';

export interface DrawPlayer extends Vec2 {
  id: string;
  name: string;
  color: string;
  alive: boolean;
  facing: number;
}
export interface DrawBody extends Vec2 {
  id: string;
  color: string;
}
export interface WorldSnapshot {
  players: DrawPlayer[];
  bodies: DrawBody[];
  selfId: string;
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
  isImpostor: boolean;
  ventId?: string | null;
  ventTimeLeftMs?: number;
  camsActive?: boolean;
  inputDisabled?: boolean;
  joystickActive?: boolean;
  theme?: ThemeDefinition;
  showRoomLabels?: boolean;
  reducedMotion?: boolean;
  highContrastOutlines?: boolean;
}

interface ActorNode {
  container: Container;
  gfx: Graphics;
  label: Text;
  walkPhase: number;
  lastPos: Vec2;
  lastDrawKey: string;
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
  private snapshot: WorldSnapshot = {
    players: [],
    bodies: [],
    selfId: '',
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
  private readonly obsById = new Map((STATION_MAP.obstacles ?? []).map((o) => [o.id, o]));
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
      this.darkness,
      this.selfMask,
    );
    this.darkness.setMask({ mask: this.selfMask, inverse: true });
    this.drawMap();
    this.app.canvas.setAttribute('aria-label', 'Top down view of The Skeld spaceship');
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
    const nextThemeId = snapshot.theme?.id ?? 'aegis-orbital';
    if (this.mounted && nextThemeId !== prevTheme) {
      this.activeThemeId = nextThemeId;
      this.app.renderer.background.color = (snapshot.theme ?? THEMES['aegis-orbital']).world.spaceBg;
      this.drawMap();
    }
    this.labelsLayer.visible = snapshot.showRoomLabels !== false;
    if (snapshot.phase !== 'playing' || snapshot.ventId || snapshot.inputDisabled) {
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

  private drawMap(): void {
    const theme = (this.snapshot.theme ?? THEMES['aegis-orbital']).world;
    const tile = STATION_MAP.tileSize;
    const width = pixelWidth(STATION_MAP);
    const height = pixelHeight(STATION_MAP);

    this.floor.clear();
    this.propsLayer.clear();
    this.labelsLayer.removeChildren().forEach((child) => child.destroy());
    this.wallCorners = this.computeWallCorners(tile);
    this.visionObstacles = (STATION_MAP.obstacles ?? [])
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

    // 1. Deep space backdrop with parallax star clusters
    this.floor.rect(-320, -240, width + 640, height + 480).fill({ color: theme.spaceBg });
    for (let i = 0; i < 240; i += 1) {
      const sx = ((i * 419) % (width + 480)) - 240;
      const sy = ((i * 643) % (height + 360)) - 180;
      const sr = i % 9 === 0 ? 1.8 : i % 3 === 0 ? 1.2 : 0.75;
      const starCol = i % 11 === 0 ? '#a9d6ff' : i % 7 === 0 ? '#ffe7ba' : '#eaf2f7';
      this.floor.circle(sx, sy, sr).fill({ color: starCol, alpha: i % 4 === 0 ? 0.6 : 0.25 });
    }

    // 2. Sculpted Skeld spaceship hull, wing nacelles, nose viewport & armor plating
    if (STATION_MAP.hullPolygon && STATION_MAP.hullPolygon.length >= 3) {
      const pts = STATION_MAP.hullPolygon.flatMap((pt) => [pt.x * tile, pt.y * tile]);
      // Deep space drop shadow & thick outer hull silhouette
      this.floor
        .poly(pts)
        .fill({ color: '#070b0f' })
        .stroke({ color: '#030608', width: 20, join: 'round' });
      // Main armored Skeld fuselage plate
      this.floor
        .poly(pts)
        .fill({ color: theme.hullColor })
        .stroke({ color: '#0b1015', width: 7, join: 'round' });
      // Metallic chamfered rim highlight
      this.floor.poly(pts).stroke({ color: theme.wallTrim, width: 2.2, alpha: 0.52, join: 'round' });

      // Wing & fuselage structural armor seams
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
      // Diagonal wing fairing ribs on engine cowlings & bow
      this.floor
        .moveTo(4.2 * tile, 14.3 * tile)
        .lineTo(17.8 * tile, 14.3 * tile)
        .moveTo(4.2 * tile, 28.7 * tile)
        .lineTo(17.8 * tile, 28.7 * tile)
        .stroke({ color: theme.wallTrim, width: 1.5, alpha: 0.24 });

      // Exterior bow cockpit panoramic canopy glass & nose cannon cowlings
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
      // Weapons exterior twin laser barrels protruding from nose shoulder
      for (const barrelOff of [5.8, 7.6]) {
        const bx = (62.8 + (barrelOff - 5.8) * 1.1) * tile;
        const by = barrelOff * tile;
        this.floor
          .roundRect(bx, by, 26, 8, 3)
          .fill({ color: '#42525e' })
          .stroke({ color: '#090d11', width: 2 });
        this.floor.circle(bx + 25, by + 4, 2.8).fill({ color: '#f87171', alpha: 0.85 });
      }

      // Navigation running beacons (port red on top wing/comms, starboard green on bottom/bow)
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

    // Sculpted rear thruster nacelles & nozzle bells mounted on outer stern
    for (const thr of STATION_MAP.thrusters ?? []) {
      const tx = thr.x * tile;
      const ty = thr.y * tile;
      const th = thr.h * tile;
      // Inner cowling shoulder
      this.floor
        .roundRect(tx - 24, ty - th / 2 - 4, 28, th + 8, 7)
        .fill({ color: '#27313b' })
        .stroke({ color: '#090d11', width: 3.5 });
      // Flared thruster exhaust bell
      this.floor
        .poly([
          tx - 20,
          ty - th * 0.42,
          tx - 44,
          ty - th * 0.54,
          tx - 44,
          ty + th * 0.54,
          tx - 20,
          ty + th * 0.42,
        ])
        .fill({ color: '#1b232b' })
        .stroke({ color: '#090d11', width: 3.5, join: 'round' });
      // Heat-sink collar ribs
      this.floor
        .roundRect(tx - 28, ty - th * 0.36, 12, th * 0.72, 3)
        .fill({ color: '#475569' })
        .stroke({ color: theme.wallTrim, width: 1.5, alpha: 0.6 });
    }

    // 3. Bright Skeld-style steel deck plating across rooms & corridors
    for (let ty = 0; ty < STATION_MAP.height; ty += 1) {
      for (let tx = 0; tx < STATION_MAP.width; tx += 1) {
        if (!isTileWalkable(STATION_MAP, tx + 0.5, ty + 0.5)) continue;
        const x = tx * tile;
        const y = ty * tile;
        const checker = (tx + ty) % 2 === 0;
        this.floor.rect(x, y, tile, tile).fill({ color: checker ? theme.floorA : theme.floorB });
        this.floor
          .rect(x, y, tile, tile)
          .stroke({ color: theme.floorGrid, width: 1, alpha: 0.55 });
      }
    }

    // 4. Per-room Skeld floor textures, markings & room labels
    for (const room of STATION_MAP.rooms) {
      const rx = room.x * tile;
      const ry = room.y * tile;
      const rw = room.w * tile;
      const rh = room.h * tile;
      const style = room.floorStyle ?? 'metal';

      if (room.id === 'medbay') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#4a8a92', alpha: 0.38 });
        // Clinical floor cross & sterile border
        this.floor
          .rect(rx + rw / 2 - 14, ry + rh / 2 - 36, 28, 72)
          .fill({ color: '#bae6fd', alpha: 0.14 });
        this.floor
          .rect(rx + rw / 2 - 36, ry + rh / 2 - 14, 72, 28)
          .fill({ color: '#bae6fd', alpha: 0.14 });
      } else if (room.id === 'o2') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#3b8274', alpha: 0.32 });
      } else if (room.id === 'storage') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#7d634a', alpha: 0.28 });
        // Cargo loading lane markings
        this.floor
          .roundRect(rx + 24, ry + 24, rw - 48, rh - 48, 8)
          .stroke({ color: '#eab308', width: 2, alpha: 0.24 });
      } else if (room.id === 'admin') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#4f7352', alpha: 0.3 });
        this.floor
          .roundRect(rx + 14, ry + 14, rw - 28, rh - 28, 6)
          .stroke({ color: '#a3e635', width: 1.5, alpha: 0.26 });
      } else if (room.id === 'communications') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#584c6e', alpha: 0.28 });
      } else if (style === 'hazard') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#37414a', alpha: 0.32 });
        // Hazard chevrons along top/machine bay edge
        for (let sx = rx + 10; sx < rx + rw - 16; sx += 18) {
          this.floor
            .moveTo(sx, ry + 6)
            .lineTo(sx + 8, ry + 14)
            .stroke({ color: '#eab308', width: 3, alpha: 0.45 });
        }
        if (room.id === 'electrical') {
          this.floor
            .rect(rx + 18, ry + 18, rw - 36, rh - 36)
            .fill({ color: '#1b2228', alpha: 0.36 });
        }
      } else if (room.id === 'cafeteria') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#8ea1b0', alpha: 0.2 });
        // Recessed octagonal floor ring around emergency table
        this.floor
          .circle(rx + rw / 2, ry + rh / 2, 74)
          .fill({ color: '#6b7d8c', alpha: 0.22 })
          .stroke({ color: '#cbd5e1', width: 2, alpha: 0.25 });
      } else if (room.id === 'shields') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#394c70', alpha: 0.26 });
      } else if (room.id === 'navigation') {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#2b3e52', alpha: 0.3 });
        // Center aisle guide leading to cockpit prow
        this.floor
          .rect(rx + 10, ry + rh / 2 - 14, rw - 24, 28)
          .fill({ color: '#38bdf8', alpha: 0.1 });
      } else {
        this.floor.rect(rx + 2, ry + 2, rw - 4, rh - 4).fill({ color: '#45515c', alpha: 0.2 });
      }

      this.floor
        .roundRect(rx + 4, ry + 4, rw - 8, rh - 8, 6)
        .stroke({ color: room.accent ?? '#98aebf', width: 1.5, alpha: 0.3 });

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
        room.id === 'security' || room.id === 'o2'
          ? 36
          : room.id === 'cafeteria' || room.id === 'admin'
            ? 25
            : 12;
      label.position.set(rx + rw / 2, ry + labelYOffset);
      label.anchor.set(0.5, 0);
      label.alpha = 0.92;
      this.labelsLayer.addChild(label);
    }

    // 5. Thick extruded 3D top-down Among Us walls (bevel cap + extruded south face)
    for (let ty = 0; ty < STATION_MAP.height; ty += 1) {
      for (let tx = 0; tx < STATION_MAP.width; tx += 1) {
        if (!isTileWalkable(STATION_MAP, tx + 0.5, ty + 0.5)) continue;
        const x = tx * tile;
        const y = ty * tile;
        const topVoid = !isTileWalkable(STATION_MAP, tx + 0.5, ty - 0.5);
        const bottomVoid = !isTileWalkable(STATION_MAP, tx + 0.5, ty + 1.5);
        const leftVoid = !isTileWalkable(STATION_MAP, tx - 0.5, ty + 0.5);
        const rightVoid = !isTileWalkable(STATION_MAP, tx + 1.5, ty + 0.5);

        if (topVoid) {
          // Top wall bevel cap & south-facing facade aligned cleanly to walkable edge y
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

    this.drawRoomProps(tile);
  }

  private drawRoomProps(tile: number): void {
    const p = this.propsLayer;
    const obsById = new Map((STATION_MAP.obstacles ?? []).map((o) => [o.id, o]));
    const rectObs = (id: string) => {
      const o = obsById.get(id);
      return o ? { x: o.x * tile, y: o.y * tile, w: (o.w ?? 1) * tile, h: (o.h ?? 1) * tile } : null;
    };

    // 1. CAFETERIA: Central Emergency Table, 4 Corner Dining Tables, Vending & NE Trash Chute
    const btnX = STATION_MAP.emergencyButton.x * tile;
    const btnY = STATION_MAP.emergencyButton.y * tile;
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

    // 4 symmetric circular dining tables in Cafeteria corners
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

    // Cafeteria north wall beverage dispenser & NE Trash Chute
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

    // 2. MEDBAY: East Hospital Sick-Beds, SE Sample Analyzer & Walkable Bio-Scanner Floor Pad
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
    // Recessed walkable MedBay Bio-Scanner floor pad at (24.4, 15.6)
    const scanTask = STATION_MAP.tasks.find((t) => t.id === 'medbay-scan');
    if (scanTask) {
      const mx = scanTask.x * tile;
      const my = scanTask.y * tile;
      p.roundRect(mx - 26, my - 20, 52, 40, 8)
        .fill({ color: '#13272e' })
        .stroke({ color: '#2dd4bf', width: 1.8, alpha: 0.8 });
    }

    // 3. UPPER & 6. LOWER ENGINE: Heavy West-Bay Turbine Blocks, Wall Consoles & NE Fuel Drums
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

    // 4. REACTOR: West Containment Manifold Wall, Flush Floor Conduits & Simon Says Panel
    const rCore = rectObs('obs-reactor-core');
    const rPedestal = rectObs('obs-reactor-pedestal');
    if (rCore) {
      p.roundRect(rCore.x, rCore.y, rCore.w, rCore.h, 10)
        .fill({ color: '#232e38' })
        .stroke({ color: '#0b1014', width: 3 });
      // Flat floor conduits connecting reactor east face cleanly into pedestal
      p.rect(rCore.x + rCore.w - 4, rCore.y + rCore.h / 2 - 9, 26, 18)
        .fill({ color: '#1e293b' })
        .stroke({ color: '#38bdf8', width: 1.4, alpha: 0.45 });
    }
    if (rPedestal) {
      p.roundRect(rPedestal.x, rPedestal.y, rPedestal.w, rPedestal.h, 4)
        .fill({ color: '#334155' })
        .stroke({ color: '#0b1014', width: 2.2 });
    }

    // 5. SECURITY: North Wall 4-Monitor Desk, East Wall Server Rack & South Telemetry Panel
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

    // 7. ELECTRICAL: Central Tall Generator Island, West Breaker Panel & North Calibrate Rack
    const elec = STATION_MAP.rooms.find((r) => r.id === 'electrical');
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

    // 8. STORAGE: Tall Central Cargo Stack, Corner Crates, SW Fuel Drums & SE Trash Chute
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

    // 9. ADMIN: Center Holographic Map Table, North File Cabinets & East Card Swipe Desk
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

    // 10. WEAPONS: East Gunner Chair & Radar Console, SW Capacitor Bank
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

    // 11. O2: NW Scrubbers, NE Intake Fan & West Filter Chute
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

    // 12. NAVIGATION: East Prow Helm Console & Twin Pilot Seats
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

    // 13. SHIELDS: East-South Hexagonal Deflector Core & South Capacitor Banks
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

    // 14. COMMUNICATIONS: South Wall Radio Telemetry Rack & SW Stool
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

    // Vents (walkable stainless steel floor grates)
    for (const vent of STATION_MAP.vents) {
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

    // Wall-mounted hallway Security CCTV Cameras anchored onto bulkhead walls/corners
    for (const cam of STATION_MAP.cameras ?? []) {
      const mx = cam.mountX * tile;
      const my = cam.mountY * tile;
      const rad = (cam.angle * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const tx = (lx: number, ly: number) => mx + lx * cos - ly * sin;
      const ty = (lx: number, ly: number) => my + lx * sin + ly * cos;

      // Wall anchor socket
      p.circle(mx, my, 5.5).fill({ color: '#334155' }).stroke({ color: '#0b1014', width: 1.8 });
      // Angled white camera barrel pointing into corridor
      p.poly([
        tx(1, -5),
        ty(1, -5),
        tx(17, -6),
        ty(17, -6),
        tx(17, 6),
        ty(17, 6),
        tx(1, 5),
        ty(1, 5),
      ])
        .fill({ color: '#cbd5e1' })
        .stroke({ color: '#0b1014', width: 2, join: 'round' });
      // Dark lens aperture on front face
      p.circle(tx(15, 0), ty(15, 0), 3.4)
        .fill({ color: '#0f172a' })
        .stroke({ color: '#475569', width: 1.1 });
    }
  }

  private drawAnimatedMachines(tile: number): void {
    const a = this.animatedProps;
    a.clear();

    const reduced = Boolean(this.snapshot.reducedMotion);
    const t = reduced ? 0 : this.animTime * 0.001;
    const pulse = reduced ? 0.75 : 0.65 + 0.35 * Math.sin(t * 4);
    const spin = reduced ? 0.4 : t * 2.8;
    const obsById = this.obsById;

    // 1. External Thruster Plasma Exhausts
    for (let i = 0; i < (STATION_MAP.thrusters?.length ?? 0); i += 1) {
      const thr = STATION_MAP.thrusters![i]!;
      const tx = thr.x * tile - 44;
      const ty = thr.y * tile;
      const th = thr.h * tile;
      const flicker = reduced ? 1 : 0.84 + 0.16 * Math.sin(t * 22 + i * 1.9);
      const flameLen = (i === 1 ? 48 : 74) * flicker;
      a.poly([tx, ty - th * 0.44, tx - flameLen, ty, tx, ty + th * 0.44]).fill({
        color: '#38bdf8',
        alpha: 0.72,
      });
      a.poly([tx, ty - th * 0.24, tx - flameLen * 0.65, ty, tx, ty + th * 0.24]).fill({
        color: '#e0f2fe',
        alpha: 0.92,
      });
    }

    // 2. Reactor: Dual Pulsing Blue Manifold Cores inside obs-reactor-core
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

    // 3. Upper & Lower Engines: Spinning Turbine Rotors centered inside obs engine cores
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

    // 4. MedBay: Sweeping Laser Scan Pad at medbay-scan & Bedside Vital Sign Monitor Blips
    const scanTask = STATION_MAP.tasks.find((task) => task.id === 'medbay-scan');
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

    // 5. Weapons: Rotating Targeting Radar Sweep & Moving Asteroid Blip inside obs-weapons-gunner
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

    // 6. Admin: Blinking Holographic Skeld Map Table centered inside obs-admin-table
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

    // 7. O2: Bubbling Green Oxygen Scrubbers & Spinning Intake Fan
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

    // 8. Shields: Pulsing Hexagonal Deflector Array inside obs-shields-core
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

    // 9. Security: 4 Live CCTV Screens inside obs-security-desk & Server Rack LEDs on obs-security-rack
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

    // 10. Communications: Oscillating Radio Sine Wave & EQ Bars inside obs-comms-rack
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

    // 11. Navigation: Cockpit Telemetry Stars inside obs-nav-helm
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

    // 12. Electrical: Calibrate Distributor Timing Arc on north-right rack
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
    const tile = STATION_MAP.tileSize;
    const g = this.taskOverlay;
    g.clear();

    const themeUi = (this.snapshot.theme ?? THEMES['aegis-orbital']).ui;
    const pulse = this.snapshot.reducedMotion ? 0.85 : 0.6 + 0.4 * Math.sin(this.animTime * 0.005);

    // Tasks
    for (const task of STATION_MAP.tasks) {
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

    // Electrical Power Breaker status indicator mounted on west breaker rack
    const breakerObs = (STATION_MAP.obstacles ?? []).find((o) => o.id === 'obs-elec-breaker');
    const sx = breakerObs
      ? (breakerObs.x + (breakerObs.w ?? 0.55) / 2) * tile
      : STATION_MAP.powerSwitch.x * tile;
    const sy = breakerObs
      ? (breakerObs.y + (breakerObs.h ?? 1.5) / 2) * tile
      : STATION_MAP.powerSwitch.y * tile;
    const alertColor = this.snapshot.sabotageActive ? themeUi.danger : themeUi.mint;
    g.roundRect(sx - 7, sy - 10, 14, 20, 3)
      .fill({ color: '#182224' })
      .stroke({ color: alertColor, width: 2 });
    g.circle(sx, sy, 3.8).fill({ color: alertColor, alpha: this.snapshot.sabotageActive ? pulse : 0.9 });

    // Security Cams desk & Admin Table console markers
    const secDeskObs = (STATION_MAP.obstacles ?? []).find((o) => o.id === 'obs-security-desk');
    if (STATION_MAP.securityTerminal) {
      const stx = secDeskObs
        ? (secDeskObs.x + (secDeskObs.w ?? 3.6) / 2) * tile
        : STATION_MAP.securityTerminal.x * tile;
      const sty = secDeskObs
        ? (secDeskObs.y + (secDeskObs.h ?? 0.95) - 0.18) * tile
        : STATION_MAP.securityTerminal.y * tile;
      g.roundRect(stx - 14, sty - 5, 28, 9, 3)
        .fill({ color: '#132a36', alpha: 0.92 })
        .stroke({ color: '#38bdf8', width: 1.5, alpha: 0.9 });
    }
    if (STATION_MAP.adminTable) {
      const atx = STATION_MAP.adminTable.x * tile;
      const aty = STATION_MAP.adminTable.y * tile;
      g.roundRect(atx - 24, aty - 14, 48, 28, 5).stroke({
        color: '#4ade80',
        width: 1.5,
        alpha: 0.72,
      });
    }

    // Hallway CCTV Camera blinking red REC lights anchored on wall-mounted barrels
    const camsOn = Boolean(this.snapshot.camsActive);
    for (const cam of STATION_MAP.cameras ?? []) {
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

    // Highlight vents for impostors (and active vent hatch highlight when inside!)
    if (this.snapshot.isImpostor) {
      for (const vent of STATION_MAP.vents) {
        const isCurrent = this.snapshot.ventId === vent.id;
        g.roundRect(vent.x * tile - 17, vent.y * tile - 13, 34, 26, 5).stroke({
          color: isCurrent ? '#facc15' : '#a38ef8',
          width: isCurrent ? 2.8 : 1.6,
          alpha: isCurrent ? 0.95 : 0.75,
        });
      }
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
      gfx
        .roundRect(visorX, -11 + bob, 11, 6.5, 3.5)
        .fill({ color: '#bce8ee', alpha: 0.7 });
      return;
    }

    if (inVent) {
      // Peeking top-of-visor silhouette inside vent grate
      gfx.circle(0, 0, 18).fill({ color: '#a38ef8', alpha: 0.2 }).stroke({ color: '#facc15', width: 2 });
      gfx
        .roundRect(-10, -10, 20, 16, 8)
        .fill({ color, alpha: 0.55 })
        .stroke({ color: '#ffffff', width: 1.6, alpha: 0.75 });
      const visorX = facing >= 0 ? -2 : -10;
      gfx.roundRect(visorX, -7, 12, 6, 3).fill({ color: '#9ed7e0', alpha: 0.85 });
      return;
    }

    // Ground shadow
    gfx.ellipse(0, 15, 13, 5).fill({ color: '#000000', alpha: 0.38 });

    const stride = this.snapshot.reducedMotion ? 0 : Math.sin(walkPhase) * 3.5;
    const bounce = this.snapshot.reducedMotion
      ? 0
      : Math.abs(Math.cos(walkPhase)) * (Math.abs(stride) > 0.2 ? -1.5 : 0);

    // Backpack pod on trailing side
    const packX = facing >= 0 ? -15 : 8;
    gfx
      .roundRect(packX, -5 + bounce, 7, 15, 3.5)
      .fill({ color: darkSuit })
      .stroke({ color: '#0b1012', width: 1.8 });

    // Left and right legs
    gfx
      .roundRect(-8, 6 + stride * 0.6, 6.5, 9, 3)
      .fill({ color: darkSuit })
      .stroke({ color: '#0b1012', width: 1.8 });
    gfx
      .roundRect(1.5, 6 - stride * 0.6, 6.5, 9, 3)
      .fill({ color })
      .stroke({ color: '#0b1012', width: 1.8 });

    // Bean torso
    gfx
      .roundRect(-11, -15 + bounce, 22, 24, 10)
      .fill({ color })
      .stroke({ color: outline, width: outlineWidth });

    // Subtle lower torso shadow band
    gfx
      .roundRect(-9.5, 1 + bounce, 19, 6.5, 4)
      .fill({ color: darkSuit, alpha: 0.45 });

    // Glossy visor oriented to facing direction
    const visorX = facing >= 0 ? -2 : -11.5;
    gfx
      .roundRect(visorX, -10.5 + bounce, 13.5, 7.5, 4)
      .fill({ color: '#9ed7e0' })
      .stroke({ color: '#0b1012', width: 1.5 });
    gfx
      .roundRect(visorX + 2.2, -9 + bounce, 7.5, 2.5, 1.5)
      .fill({ color: '#ebfcff', alpha: 0.9 });
  }

  private computeWallCorners(tile: number): Vec2[] {
    const corners: Vec2[] = [];
    for (let vy = 0; vy <= STATION_MAP.height; vy += 1) {
      for (let vx = 0; vx <= STATION_MAP.width; vx += 1) {
        const w00 = isTileWalkable(STATION_MAP, vx - 0.5, vy - 0.5) ? 1 : 0;
        const w10 = isTileWalkable(STATION_MAP, vx + 0.5, vy - 0.5) ? 1 : 0;
        const w01 = isTileWalkable(STATION_MAP, vx - 0.5, vy + 0.5) ? 1 : 0;
        const w11 = isTileWalkable(STATION_MAP, vx + 0.5, vy + 0.5) ? 1 : 0;
        const count = w00 + w10 + w01 + w11;
        if (count === 1 || count === 3 || (count === 2 && w00 === w11)) {
          corners.push({ x: vx * tile, y: vy * tile });
        }
      }
    }
    for (const obs of STATION_MAP.obstacles ?? []) {
      if (!obs.blocksVision || obs.shape !== 'rect') continue;
      const x1 = obs.x * tile;
      const y1 = obs.y * tile;
      const x2 = x1 + (obs.w ?? 0) * tile;
      const y2 = y1 + (obs.h ?? 0) * tile;
      corners.push({ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x1, y: y2 }, { x: x2, y: y2 });
    }
    return corners;
  }

  private castVisibilityRay(origin: Vec2, angle: number, radius: number, tile: number): Vec2 {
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
      if (!isTileWalkable(STATION_MAP, mapX + 0.5, mapY + 0.5)) {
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

  private drawVisibilityPolygon(origin: Vec2, radius: number): void {
    const tile = STATION_MAP.tileSize;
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
      const hit = this.castVisibilityRay(origin, angle, radius, tile);
      points.push(hit.x, hit.y);
    }

    if (points.length >= 6) {
      this.selfMask.poly(points).fill({ color: '#ffffff' });
    }
  }

  private drawFrame(deltaMs = 16): void {
    if (!this.mounted) return;
    this.animTime += deltaMs;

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
    if (
      this.snapshot.phase === 'playing' &&
      !this.snapshot.ventId &&
      !this.snapshot.inputDisabled
    ) {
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
      this.drawAnimatedMachines(STATION_MAP.tileSize);
    }

    const overlayKey = `${this.activeThemeId}|${this.snapshot.assignedTasks.join(',')}|${this.snapshot.completedTasks.join(',')}|${this.snapshot.sabotageActive}|${this.snapshot.isImpostor}|${this.snapshot.ventId ?? ''}|${Boolean(this.snapshot.camsActive)}|${Boolean(this.snapshot.highContrastOutlines)}|${reduced}`;
    if (
      overlayKey !== this.lastOverlayKey ||
      (!reduced && this.animTime - this.lastOverlayDrawAt >= 50)
    ) {
      this.lastOverlayKey = overlayKey;
      this.lastOverlayDrawAt = this.animTime;
      this.drawDynamicMapOverlays();
    }

    // Draw dead bodies only when bodies list changes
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

    // Pool & animate player nodes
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
        label.position.set(0, -21);
        container.addChild(gfx, label);
        this.actors.addChild(container);
        node = {
          container,
          gfx,
          label,
          walkPhase: 0,
          lastPos: { x: player.x, y: player.y },
          lastDrawKey: '',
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
        if (isVentedSelf || this.snapshot.phase !== 'playing') {
          node.lastPos.x = player.x;
          node.lastPos.y = player.y;
          this.localTrail = [];
        } else {
          if (dirMag > 0) {
            this.lastLocalMoveAt = now;
            const stepX = ((desiredDir.x / dirMag) * this.snapshot.speed * deltaMs) / 1000;
            const stepY = ((desiredDir.y / dirMag) * this.snapshot.speed * deltaMs) / 1000;
            if (!player.alive) {
              node.lastPos.x = Math.max(
                0,
                Math.min(pixelWidth(STATION_MAP), node.lastPos.x + stepX),
              );
              node.lastPos.y = Math.max(
                0,
                Math.min(pixelHeight(STATION_MAP), node.lastPos.y + stepY),
              );
            } else if (isWalkable(STATION_MAP, node.lastPos.x + stepX, node.lastPos.y + stepY)) {
              node.lastPos.x += stepX;
              node.lastPos.y += stepY;
            } else if (
              Math.abs(stepX) > 0.01 &&
              isWalkable(STATION_MAP, node.lastPos.x + stepX, node.lastPos.y)
            ) {
              node.lastPos.x += stepX;
            } else if (
              Math.abs(stepY) > 0.01 &&
              isWalkable(STATION_MAP, node.lastPos.x, node.lastPos.y + stepY)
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
            if (!player.alive || isWalkable(STATION_MAP, nextX, nextY)) {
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
              if (!player.alive || isWalkable(STATION_MAP, nextX, nextY)) {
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
        if (!player.alive || isWalkable(STATION_MAP, candX, candY)) {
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

      const animBucket = player.alive ? Math.round(node.walkPhase * 4) : ghostBobStep;
      const drawKey = `${player.color}|${player.alive ? 1 : 0}|${localFacing >= 0 ? 1 : -1}|${animBucket}|${isSelf ? 1 : 0}|${isAlly ? 1 : 0}|${isVentedSelf ? 1 : 0}|${highContrast ? 1 : 0}|${reduced ? 1 : 0}`;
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
        );
      }
    }

    const self = this.snapshot.players.find((player) => player.id === this.snapshot.selfId);
    if (self) {
      const scale = Math.min(this.app.screen.width / 760, this.app.screen.height / 520, 1.3);
      this.world.scale.set(Math.max(scale, 0.55));
      const selfNode = this.actorNodes.get(self.id);
      const camX = selfNode ? selfNode.lastPos.x : self.x;
      const camY = selfNode ? selfNode.lastPos.y : self.y;
      this.world.position.set(
        this.app.screen.width / 2 - camX * this.world.scale.x,
        this.app.screen.height / 2 - camY * this.world.scale.y,
      );
    }

    // Cache darkness rect unless theme or sabotage changes
    const worldTheme = (this.snapshot.theme ?? THEMES['aegis-orbital']).world;
    const darknessKey = `${this.activeThemeId}|${this.snapshot.sabotageActive ? 1 : 0}`;
    if (darknessKey !== this.lastDarknessKey) {
      this.lastDarknessKey = darknessKey;
      this.darkness
        .clear()
        .rect(-320, -240, pixelWidth(STATION_MAP) + 640, pixelHeight(STATION_MAP) + 480)
        .fill({
          color: this.snapshot.sabotageActive ? worldTheme.sabotageDarkness : worldTheme.darknessColor,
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
            .rect(-320, -240, pixelWidth(STATION_MAP) + 640, pixelHeight(STATION_MAP) + 480)
            .fill({ color: '#ffffff' });
        } else {
          this.drawVisibilityPolygon(origin, radius);
        }
      }
    }
  }
}
