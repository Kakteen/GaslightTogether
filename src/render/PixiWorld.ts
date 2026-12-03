import { Application, Container, Graphics, Text } from 'pixi.js';
import { pixelHeight, pixelWidth, STATION_MAP } from '../game/map';
import type { Vec2 } from '../game/types';

export interface DrawPlayer extends Vec2 {
  id: string;
  name: string;
  color: string;
  alive: boolean;
}
export interface DrawBody extends Vec2 {
  id: string;
}
export interface WorldSnapshot {
  players: DrawPlayer[];
  bodies: DrawBody[];
  selfId: string;
  vision: number;
  visionScale: number;
  speed: number;
  input: Vec2;
}

export class PixiWorld {
  private readonly app = new Application();
  private readonly world = new Container();
  private readonly floor = new Graphics();
  private readonly actors = new Container();
  private readonly darkness = new Graphics();
  private readonly selfMask = new Graphics();
  private mounted = false;
  private snapshot: WorldSnapshot = {
    players: [],
    bodies: [],
    selfId: '',
    vision: 200,
    visionScale: 1,
    speed: 150,
    input: { x: 0, y: 0 },
  };
  private readonly positions = new Map<string, Vec2>();
  private keys = new Set<string>();
  private lastInput = 0;
  private moving = false;
  private tapStop: number | undefined;
  private readonly keyDown = (event: KeyboardEvent) => {
    this.keys.add(event.key.toLowerCase());
  };
  private readonly keyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.key.toLowerCase());
  };

  constructor(
    private readonly target: HTMLElement,
    private readonly onMove: (dx: number, dy: number) => void,
  ) {}

  async mount(): Promise<void> {
    if (this.mounted) return;
    await this.app.init({
      background: '#0e1518',
      antialias: true,
      resizeTo: this.target,
      resolution: Math.min(devicePixelRatio, 2),
      autoDensity: true,
    });
    this.target.appendChild(this.app.canvas);
    this.app.stage.addChild(this.world);
    this.world.addChild(this.floor, this.actors, this.darkness, this.selfMask);
    this.darkness.setMask({ mask: this.selfMask, inverse: true });
    this.drawMap();
    this.app.canvas.setAttribute('aria-label', 'Top down view of Drift Station');
    window.addEventListener('keydown', this.keyDown);
    window.addEventListener('keyup', this.keyUp);
    this.app.ticker.add((ticker) => this.drawFrame(ticker.deltaMS));
    this.mounted = true;
  }

  update(snapshot: WorldSnapshot): void {
    this.snapshot = snapshot;
  }

  destroy(): void {
    window.removeEventListener('keydown', this.keyDown);
    window.removeEventListener('keyup', this.keyUp);
    if (this.tapStop !== undefined) window.clearTimeout(this.tapStop);
    this.app.destroy(true, { children: true });
    this.target.replaceChildren();
    this.mounted = false;
  }

  private drawMap(): void {
    const tile = STATION_MAP.tileSize;
    const width = pixelWidth(STATION_MAP);
    const height = pixelHeight(STATION_MAP);
    this.floor.rect(0, 0, width, height).fill({ color: '#10191c' });
    for (const rect of STATION_MAP.walkable) {
      const x = rect.x * tile;
      const y = rect.y * tile;
      const w = rect.w * tile;
      const h = rect.h * tile;
      this.floor
        .roundRect(x, y, w, h, 12)
        .fill({ color: '#283537' })
        .stroke({ color: '#52605b', width: 2 });
      for (let gx = rect.x + 1; gx < rect.x + rect.w; gx += 1) {
        this.floor
          .moveTo(gx * tile, y + 5)
          .lineTo(gx * tile, y + h - 5)
          .stroke({ color: '#344244', width: 1, alpha: 0.6 });
      }
      for (let gy = rect.y + 1; gy < rect.y + rect.h; gy += 1) {
        this.floor
          .moveTo(x + 5, gy * tile)
          .lineTo(x + w - 5, gy * tile)
          .stroke({ color: '#344244', width: 1, alpha: 0.6 });
      }
    }
    for (const wall of STATION_MAP.walls) {
      this.floor
        .rect(wall.x * tile, wall.y * tile, wall.w * tile, wall.h * tile)
        .fill({ color: '#141d20' })
        .stroke({ color: '#64716b', width: 2 });
    }
    for (const room of STATION_MAP.rooms) {
      const label = new Text({
        text: room.name.toUpperCase(),
        style: { fontFamily: 'monospace', fontSize: 10, fill: '#9eaaa2', letterSpacing: 1 },
      });
      label.position.set((room.x + room.w / 2) * tile, room.y * tile + 12);
      label.anchor.set(0.5, 0);
      this.floor.addChild(label);
    }
    for (const task of STATION_MAP.tasks) {
      const x = task.x * tile + tile / 2;
      const y = task.y * tile + tile / 2;
      this.floor.circle(x, y, 5).fill({ color: '#c3ef79' });
      this.floor.circle(x, y, 10).stroke({ color: '#c3ef79', width: 1, alpha: 0.45 });
    }
    for (const vent of STATION_MAP.vents) {
      this.floor
        .roundRect(vent.x * tile - 11, vent.y * tile - 9, 22, 18, 5)
        .fill({ color: '#7c67ce' })
        .stroke({ color: '#c6b8ff', width: 1 });
    }
    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;
    this.app.stage.on('pointerdown', (event) => {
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
      }, 320);
    });
  }

  private drawFrame(deltaMs = 16): void {
    if (!this.mounted) return;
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
    if (magnitude > 0 && now - this.lastInput > 60) {
      this.onMove(axes.x / magnitude, axes.y / magnitude);
      this.lastInput = now;
      this.moving = true;
    } else if (magnitude === 0 && this.moving && this.tapStop === undefined) {
      this.onMove(0, 0);
      this.moving = false;
    }
    const self = this.snapshot.players.find((player) => player.id === this.snapshot.selfId);
    if (self) {
      const scale = Math.min(this.app.screen.width / 820, this.app.screen.height / 560, 1.2);
      this.world.scale.set(Math.max(scale, 0.5));
      this.world.position.set(
        this.app.screen.width / 2 - self.x * this.world.scale.x,
        this.app.screen.height / 2 - self.y * this.world.scale.y,
      );
    }
    this.actors.removeChildren().forEach((child) => child.destroy());
    for (const body of this.snapshot.bodies) {
      this.actors.addChild(
        new Graphics()
          .ellipse(body.x, body.y, 13, 7)
          .fill({ color: '#c66a52' })
          .stroke({ color: '#f1a383', width: 2 }),
      );
    }
    const activeIds = new Set(this.snapshot.players.map((player) => player.id));
    for (const id of this.positions.keys()) if (!activeIds.has(id)) this.positions.delete(id);
    for (const player of this.snapshot.players) {
      const current = this.positions.get(player.id) ?? { x: player.x, y: player.y };
      const isSelf = player.id === this.snapshot.selfId;
      const direction = isSelf ? this.snapshot.input : { x: 0, y: 0 };
      const magnitude = Math.hypot(direction.x, direction.y);
      if (isSelf && magnitude > 0) {
        current.x += ((direction.x / magnitude) * this.snapshot.speed * deltaMs) / 1000;
        current.y += ((direction.y / magnitude) * this.snapshot.speed * deltaMs) / 1000;
      }
      const correction = Math.min(1, deltaMs / (isSelf && magnitude > 0 ? 260 : 90));
      current.x += (player.x - current.x) * correction;
      current.y += (player.y - current.y) * correction;
      this.positions.set(player.id, current);
      const actor = new Graphics();
      actor
        .roundRect(current.x - 12, current.y - 16, 24, 31, 10)
        .fill({ color: player.color })
        .stroke({ color: '#f4f3e5', width: isSelf ? 2 : 1, alpha: 0.7 });
      actor.roundRect(current.x - 7, current.y - 10, 14, 7, 4).fill({ color: '#bfddd7' });
      if (!player.alive) actor.alpha = 0.55;
      this.actors.addChild(actor);
      const name = new Text({
        text: player.name,
        style: { fontFamily: 'monospace', fontSize: 10, fill: '#e8ede8' },
      });
      name.anchor.set(0.5, 1);
      name.position.set(current.x, current.y - 19);
      this.actors.addChild(name);
    }
    this.darkness
      .clear()
      .rect(0, 0, pixelWidth(STATION_MAP), pixelHeight(STATION_MAP))
      .fill({ color: '#05090b', alpha: 0.78 });
    if (self) {
      const radius = this.snapshot.vision * this.snapshot.visionScale;
      this.selfMask.clear().circle(self.x, self.y, radius).fill({ color: '#fff' });
    }
  }
}
