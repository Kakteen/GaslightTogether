import { Application, Container, Graphics, Text } from 'pixi.js';
import { isTileWalkable, pixelHeight, pixelWidth, STATION_MAP } from '../game/map';
import type { Vec2 } from '../game/types';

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
  phase: string;
  assignedTasks: string[];
  completedTasks: string[];
  allies: string[];
  sabotageActive: boolean;
  isImpostor: boolean;
}

interface ActorNode {
  container: Container;
  gfx: Graphics;
  label: Text;
  walkPhase: number;
  lastPos: Vec2;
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
  };
  private readonly actorNodes = new Map<string, ActorNode>();
  private readonly bodyGraphics = new Graphics();
  private keys = new Set<string>();
  private lastInput = 0;
  private moving = false;
  private tapStop: number | undefined;
  private animTime = 0;

  private readonly keyDown = (event: KeyboardEvent) => {
    if (isTypingTarget(event.target)) {
      this.clearKeys();
      return;
    }
    this.keys.add(event.key.toLowerCase());
  };
  private readonly keyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.key.toLowerCase());
  };
  private readonly onBlur = () => {
    this.clearKeys();
  };

  constructor(
    private readonly target: HTMLElement,
    private readonly onMove: (dx: number, dy: number) => void,
  ) {}

  private clearKeys(): void {
    if (this.keys.size > 0) this.keys.clear();
    if (this.moving) {
      this.moving = false;
      this.onMove(0, 0);
    }
  }

  async mount(): Promise<void> {
    if (this.mounted) return;
    await this.app.init({
      background: '#090e11',
      antialias: true,
      resizeTo: this.target,
      resolution: Math.min(devicePixelRatio, 2),
      autoDensity: true,
    });
    this.target.appendChild(this.app.canvas);
    this.app.stage.addChild(this.world);
    this.world.addChild(
      this.floor,
      this.propsLayer,
      this.taskOverlay,
      this.labelsLayer,
      this.bodyGraphics,
      this.actors,
      this.darkness,
      this.selfMask,
    );
    this.darkness.setMask({ mask: this.selfMask, inverse: true });
    this.drawMap();
    this.app.canvas.setAttribute('aria-label', 'Top down view of Aegis Station');
    window.addEventListener('keydown', this.keyDown);
    window.addEventListener('keyup', this.keyUp);
    window.addEventListener('blur', this.onBlur);
    this.app.ticker.add((ticker) => this.drawFrame(ticker.deltaMS));
    this.mounted = true;
  }

  update(snapshot: WorldSnapshot): void {
    this.snapshot = snapshot;
    if (snapshot.phase !== 'playing') {
      this.clearKeys();
    }
  }

  destroy(): void {
    window.removeEventListener('keydown', this.keyDown);
    window.removeEventListener('keyup', this.keyUp);
    window.removeEventListener('blur', this.onBlur);
    if (this.tapStop !== undefined) window.clearTimeout(this.tapStop);
    this.actorNodes.clear();
    this.app.destroy(true, { children: true });
    this.target.replaceChildren();
    this.mounted = false;
  }

  private drawMap(): void {
    const tile = STATION_MAP.tileSize;
    const width = pixelWidth(STATION_MAP);
    const height = pixelHeight(STATION_MAP);

    // Deep space background with subtle stars
    this.floor.rect(0, 0, width, height).fill({ color: '#090e11' });
    for (let i = 0; i < 160; i += 1) {
      const sx = ((i * 397) % (width - 20)) + 10;
      const sy = ((i * 613) % (height - 20)) + 10;
      const sr = i % 7 === 0 ? 1.6 : 0.9;
      this.floor.circle(sx, sy, sr).fill({ color: '#dcebd5', alpha: i % 3 === 0 ? 0.45 : 0.2 });
    }

    // Outer hull silhouette backing every walkable tile
    for (let ty = 0; ty < STATION_MAP.height; ty += 1) {
      for (let tx = 0; tx < STATION_MAP.width; tx += 1) {
        if (!isTileWalkable(STATION_MAP, tx + 0.5, ty + 0.5)) continue;
        this.floor
          .roundRect(tx * tile - 10, ty * tile - 10, tile + 20, tile + 20, 8)
          .fill({ color: '#141e22' });
      }
    }

    // Unified seamless steel deck plating across rooms & corridors
    for (let ty = 0; ty < STATION_MAP.height; ty += 1) {
      for (let tx = 0; tx < STATION_MAP.width; tx += 1) {
        if (!isTileWalkable(STATION_MAP, tx + 0.5, ty + 0.5)) continue;
        const x = tx * tile;
        const y = ty * tile;
        const checker = (tx + ty) % 2 === 0;
        this.floor.rect(x, y, tile, tile).fill({ color: checker ? '#253236' : '#28363a' });
        this.floor
          .rect(x, y, tile, tile)
          .stroke({ color: '#314146', width: 1, alpha: 0.45 });
      }
    }

    // Subtle room floor zone tint & header stripe
    for (const room of STATION_MAP.rooms) {
      const rx = room.x * tile;
      const ry = room.y * tile;
      const rw = room.w * tile;
      const rh = room.h * tile;
      const accent = room.accent ?? '#c3ef79';
      this.floor
        .roundRect(rx + 6, ry + 6, rw - 12, rh - 12, 8)
        .fill({ color: accent, alpha: 0.045 })
        .stroke({ color: accent, width: 1, alpha: 0.16 });

      const label = new Text({
        text: room.name.toUpperCase(),
        style: {
          fontFamily: 'JetBrains Mono, monospace',
          fontSize: 10,
          fontWeight: '600',
          fill: '#b7c7bf',
          letterSpacing: 1.4,
        },
      });
      label.position.set(rx + rw / 2, ry + 11);
      label.anchor.set(0.5, 0);
      label.alpha = 0.82;
      this.labelsLayer.addChild(label);
    }

    // Edge-only perimeter walls (never drawn across open doorways!)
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
          this.floor.rect(x - 2, y - 6, tile + 4, 7).fill({ color: '#4c5d59' });
          this.floor.moveTo(x, y).lineTo(x + tile, y).stroke({ color: '#869a94', width: 2 });
        }
        if (bottomVoid) {
          this.floor.rect(x - 2, y + tile - 1, tile + 4, 7).fill({ color: '#4c5d59' });
          this.floor
            .moveTo(x, y + tile)
            .lineTo(x + tile, y + tile)
            .stroke({ color: '#869a94', width: 2 });
        }
        if (leftVoid) {
          this.floor.rect(x - 6, y - 2, 7, tile + 4).fill({ color: '#4c5d59' });
          this.floor.moveTo(x, y).lineTo(x, y + tile).stroke({ color: '#869a94', width: 2 });
        }
        if (rightVoid) {
          this.floor.rect(x + tile - 1, y - 2, 7, tile + 4).fill({ color: '#4c5d59' });
          this.floor
            .moveTo(x + tile, y)
            .lineTo(x + tile, y + tile)
            .stroke({ color: '#869a94', width: 2 });
        }
      }
    }

    this.drawRoomProps(tile);

    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;
    this.app.stage.on('pointerdown', (event) => {
      if (this.snapshot.phase !== 'playing') return;
      const self = this.snapshot.players.find((player) => player.id === this.snapshot.selfId);
      if (!self) return;
      const point = this.world.toLocal(event.global);
      const dx = point.x - self.x;
      const dy = point.y - self.y;
      const magnitude = Math.hypot(dx, dy) || 1;
      this.onMove(dx / magnitude, dy / magnitude);
      this.moving = true;
      if (this.tapStop !== undefined) window.clearTimeout(this.tapStop);
      this.tapStop = window.setTimeout(() => {
        this.onMove(0, 0);
        this.moving = false;
        this.tapStop = undefined;
      }, 340);
    });
  }

  private drawRoomProps(tile: number): void {
    const p = this.propsLayer;

    // Cafeteria Emergency Table & Button
    const btnX = STATION_MAP.emergencyButton.x * tile;
    const btnY = STATION_MAP.emergencyButton.y * tile;
    p.circle(btnX, btnY, 44).fill({ color: '#39484b' }).stroke({ color: '#6b7e79', width: 2 });
    p.circle(btnX, btnY, 22).fill({ color: '#1d2729' }).stroke({ color: '#4a5a57', width: 1.5 });
    p.circle(btnX, btnY, 11).fill({ color: '#d9534f' }).stroke({ color: '#ffd0cc', width: 1.5 });
    // Seat pads around table
    for (let i = 0; i < 6; i += 1) {
      const ang = (i / 6) * Math.PI * 2;
      p.circle(btnX + Math.cos(ang) * 56, btnY + Math.sin(ang) * 56, 8)
        .fill({ color: '#2b393d' })
        .stroke({ color: '#4d605b', width: 1 });
    }

    // Medbay Scan Pad
    const med = STATION_MAP.rooms.find((r) => r.id === 'medbay');
    if (med) {
      const mx = (med.x + med.w / 2) * tile;
      const my = (med.y + med.h / 2 + 0.5) * tile;
      p.roundRect(mx - 26, my - 18, 52, 36, 8)
        .fill({ color: '#1b2c32' })
        .stroke({ color: '#55b9e8', width: 1.5 });
      p.circle(mx, my, 10).fill({ color: '#55b9e8', alpha: 0.25 });
    }

    // Reactor Core
    const reactor = STATION_MAP.rooms.find((r) => r.id === 'reactor');
    if (reactor) {
      const rx = (reactor.x + 2.5) * tile;
      const ry = (reactor.y + reactor.h / 2) * tile;
      p.circle(rx, ry, 28).fill({ color: '#1c2429' }).stroke({ color: '#f06b55', width: 2 });
      p.circle(rx, ry, 14).fill({ color: '#f06b55', alpha: 0.32 });
    }

    // Upper & Lower Engine Turbines
    for (const id of ['upper-engine', 'lower-engine']) {
      const eng = STATION_MAP.rooms.find((r) => r.id === id);
      if (eng) {
        const ex = (eng.x + 2.4) * tile;
        const ey = (eng.y + eng.h / 2) * tile;
        p.roundRect(ex - 22, ey - 28, 44, 56, 10)
          .fill({ color: '#1c2629' })
          .stroke({ color: '#f3bd55', width: 1.5 });
        p.circle(ex, ey, 10).fill({ color: '#f3bd55', alpha: 0.28 });
      }
    }

    // Storage Crates
    const storage = STATION_MAP.rooms.find((r) => r.id === 'storage');
    if (storage) {
      const sx = (storage.x + 3) * tile;
      const sy = (storage.y + 3) * tile;
      p.roundRect(sx, sy, 34, 34, 4).fill({ color: '#3b332d' }).stroke({ color: '#c5885c', width: 1.5 });
      p.roundRect(sx + 44, sy + 14, 28, 28, 4)
        .fill({ color: '#3b332d' })
        .stroke({ color: '#c5885c', width: 1.5 });
    }

    // Admin Map Console
    const admin = STATION_MAP.rooms.find((r) => r.id === 'admin');
    if (admin) {
      const ax = (admin.x + admin.w / 2) * tile;
      const ay = (admin.y + admin.h / 2) * tile;
      p.roundRect(ax - 30, ay - 16, 60, 32, 6)
        .fill({ color: '#1b2b25' })
        .stroke({ color: '#9cce69', width: 1.5 });
    }

    // Navigation Helm
    const nav = STATION_MAP.rooms.find((r) => r.id === 'navigation');
    if (nav) {
      const nx = (nav.x + nav.w - 2) * tile;
      const ny = (nav.y + nav.h / 2) * tile;
      p.circle(nx, ny, 20).fill({ color: '#192a31' }).stroke({ color: '#55b9e8', width: 1.5 });
    }

    // Vents (slatted grates)
    for (const vent of STATION_MAP.vents) {
      const vx = vent.x * tile;
      const vy = vent.y * tile;
      p.roundRect(vx - 13, vy - 10, 26, 20, 4)
        .fill({ color: '#1a2326' })
        .stroke({ color: '#6b7e79', width: 1.5 });
      for (let s = -7; s <= 7; s += 5) {
        p.moveTo(vx + s, vy - 6).lineTo(vx + s, vy + 6).stroke({ color: '#455553', width: 2 });
      }
    }
  }

  private drawDynamicMapOverlays(): void {
    const tile = STATION_MAP.tileSize;
    const g = this.taskOverlay;
    g.clear();

    const pulse = 0.6 + 0.4 * Math.sin(this.animTime * 0.005);

    // Tasks
    for (const task of STATION_MAP.tasks) {
      const tx = task.x * tile;
      const ty = task.y * tile;
      const isAssigned = this.snapshot.assignedTasks.includes(task.id);
      const isDone = this.snapshot.completedTasks.includes(task.id);

      if (isAssigned && !isDone) {
        g.circle(tx, ty, 13 + pulse * 4).stroke({ color: '#c3ef79', width: 2, alpha: 0.7 * pulse });
        g.roundRect(tx - 7, ty - 7, 14, 14, 3)
          .fill({ color: '#c3ef79' })
          .stroke({ color: '#15201a', width: 1.5 });
      } else {
        g.roundRect(tx - 5, ty - 5, 10, 10, 2)
          .fill({ color: isDone ? '#4cc9a5' : '#4a5a58', alpha: isDone ? 0.75 : 0.45 })
          .stroke({ color: '#83948c', width: 1, alpha: 0.5 });
      }
    }

    // Electrical Power Breaker
    const sw = STATION_MAP.powerSwitch;
    const sx = sw.x * tile;
    const sy = sw.y * tile;
    const alertColor = this.snapshot.sabotageActive ? '#f06b55' : '#4cc9a5';
    g.roundRect(sx - 12, sy - 9, 24, 18, 4)
      .fill({ color: '#182224' })
      .stroke({ color: alertColor, width: 2 });
    g.circle(sx, sy, 4).fill({ color: alertColor, alpha: this.snapshot.sabotageActive ? pulse : 0.9 });

    // Highlight vents for impostors
    if (this.snapshot.isImpostor) {
      for (const vent of STATION_MAP.vents) {
        g.roundRect(vent.x * tile - 14, vent.y * tile - 11, 28, 22, 4).stroke({
          color: '#a38ef8',
          width: 1.5,
          alpha: 0.75,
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
  ): void {
    gfx.clear();
    const darkSuit = darkenHex(color, 0.7);
    const outline = isAlly ? '#f06b55' : isSelf ? '#f4f8ef' : '#0b1012';
    const outlineWidth = isSelf || isAlly ? 2.2 : 1.8;

    if (!alive) {
      // Translucent floating ghost bean
      const bob = Math.sin(this.animTime * 0.005 + walkPhase) * 3;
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

    // Ground shadow
    gfx.ellipse(0, 15, 13, 5).fill({ color: '#000000', alpha: 0.38 });

    const stride = Math.sin(walkPhase) * 3.5;
    const bounce = Math.abs(Math.cos(walkPhase)) * (Math.abs(stride) > 0.2 ? -1.5 : 0);

    // Backpack pod on trailing side
    const packX = facing >= 0 ? -15 : 8;
    gfx
      .roundRect(packX, -5 + bounce, 7, 15, 3.5)
      .fill({ color: darkSuit })
      .stroke({ color: '#0b1012', width: 1.6 });

    // Left and right legs
    gfx
      .roundRect(-8, 6 + stride * 0.6, 6.5, 9, 3)
      .fill({ color: darkSuit })
      .stroke({ color: '#0b1012', width: 1.6 });
    gfx
      .roundRect(1.5, 6 - stride * 0.6, 6.5, 9, 3)
      .fill({ color })
      .stroke({ color: '#0b1012', width: 1.6 });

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
      .stroke({ color: '#0b1012', width: 1.4 });
    gfx
      .roundRect(visorX + 2.2, -9 + bounce, 7.5, 2.5, 1.5)
      .fill({ color: '#ebfcff', alpha: 0.9 });
  }

  private drawVisibilityPolygon(origin: Vec2, radius: number): void {
    const rays = 96;
    const step = 6;
    const tile = STATION_MAP.tileSize;
    this.selfMask.clear();
    const points: number[] = [];
    for (let i = 0; i < rays; i += 1) {
      const angle = (i / rays) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      let dist = radius;
      for (let d = step; d <= radius; d += step) {
        const px = origin.x + cos * d;
        const py = origin.y + sin * d;
        if (!isTileWalkable(STATION_MAP, px / tile, py / tile)) {
          dist = d;
          break;
        }
      }
      points.push(origin.x + cos * dist, origin.y + sin * dist);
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
    if (this.snapshot.phase === 'playing') {
      if (magnitude > 0 && now - this.lastInput > 50) {
        this.onMove(axes.x / magnitude, axes.y / magnitude);
        this.lastInput = now;
        this.moving = true;
      } else if (magnitude === 0 && this.moving && this.tapStop === undefined) {
        this.onMove(0, 0);
        this.moving = false;
      }
    }

    this.drawDynamicMapOverlays();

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

    // Draw dead bodies (half-suit + bone)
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
      // White bone protruding
      this.bodyGraphics
        .rect(body.x + 6, body.y - 1, 9, 4)
        .fill({ color: '#f3f2ea' })
        .stroke({ color: '#0b1012', width: 1.2 });
      this.bodyGraphics.circle(body.x + 15, body.y - 1.5, 3).fill({ color: '#f3f2ea' });
      this.bodyGraphics.circle(body.x + 15, body.y + 3.5, 3).fill({ color: '#f3f2ea' });
    }

    // Pool & animate player nodes
    const activeIds = new Set(this.snapshot.players.map((player) => player.id));
    for (const [id, node] of this.actorNodes) {
      if (!activeIds.has(id)) {
        this.actors.removeChild(node.container);
        node.container.destroy({ children: true });
        this.actorNodes.delete(id);
      }
    }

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
        };
        this.actorNodes.set(player.id, node);
      }

      const isSelf = player.id === this.snapshot.selfId;
      const isAlly = this.snapshot.allies.includes(player.id);
      const direction = isSelf ? this.snapshot.input : { x: 0, y: 0 };
      const dirMag = Math.hypot(direction.x, direction.y);
      const prevX = node.lastPos.x;
      const prevY = node.lastPos.y;

      if (isSelf && dirMag > 0 && this.snapshot.phase === 'playing') {
        node.lastPos.x += ((direction.x / dirMag) * this.snapshot.speed * deltaMs) / 1000;
        node.lastPos.y += ((direction.y / dirMag) * this.snapshot.speed * deltaMs) / 1000;
      }
      const correction = Math.min(1, deltaMs / (isSelf && dirMag > 0 ? 180 : 85));
      node.lastPos.x += (player.x - node.lastPos.x) * correction;
      node.lastPos.y += (player.y - node.lastPos.y) * correction;

      const movedDist = Math.hypot(node.lastPos.x - prevX, node.lastPos.y - prevY);
      if (movedDist > 0.35) {
        node.walkPhase += movedDist * 0.16;
      } else {
        node.walkPhase = 0;
      }

      node.container.position.set(node.lastPos.x, node.lastPos.y);
      node.container.zIndex = node.lastPos.y;
      node.label.text = player.name;
      node.label.style.fill = isAlly ? '#ff9885' : player.alive ? '#eff4ee' : '#96a8a3';
      this.drawActorShape(
        node.gfx,
        player.color,
        player.alive,
        player.facing,
        node.walkPhase,
        isSelf,
        isAlly,
      );
    }
    this.actors.sortableChildren = true;

    // Darkness & line-of-sight shadow cone
    this.darkness
      .clear()
      .rect(0, 0, pixelWidth(STATION_MAP), pixelHeight(STATION_MAP))
      .fill({ color: this.snapshot.sabotageActive ? '#060507' : '#04080a', alpha: 0.82 });

    if (self) {
      if (!self.alive) {
        // Ghosts see the entire ship clearly
        this.selfMask
          .clear()
          .rect(0, 0, pixelWidth(STATION_MAP), pixelHeight(STATION_MAP))
          .fill({ color: '#ffffff' });
      } else {
        const selfNode = this.actorNodes.get(self.id);
        const origin = selfNode ? selfNode.lastPos : self;
        const radius = this.snapshot.vision * this.snapshot.visionScale;
        this.drawVisibilityPolygon(origin, radius);
      }
    }
  }
}
