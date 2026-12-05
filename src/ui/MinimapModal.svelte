<script lang="ts">
  import { roomNameById, STATION_MAP } from '../game/map';
  import type { Vec2 } from '../game/types';

  let {
    selfPos,
    selfColor,
    assignedTasks,
    completedTasks,
    sabotageActive,
    isImpostor,
    onClose,
  }: {
    selfPos: Vec2 | null;
    selfColor: string;
    assignedTasks: string[];
    completedTasks: string[];
    sabotageActive: boolean;
    isImpostor: boolean;
    onClose: () => void;
  } = $props();

  const remainingTasks = $derived(
    STATION_MAP.tasks.filter(
      (task) => assignedTasks.includes(task.id) && !completedTasks.includes(task.id),
    ),
  );
</script>

<div
  class="minimap-backdrop"
  role="presentation"
  onclick={onClose}
  onkeydown={(event) => event.key === 'Escape' && onClose()}
>
  <div
    class="minimap-card"
    role="dialog"
    aria-modal="true"
    aria-labelledby="minimap-title"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => {
      if (event.key === 'Escape' || event.key === 'Tab') {
        event.preventDefault();
        onClose();
      }
      event.stopPropagation();
    }}
  >
    <header>
      <div>
        <p class="eyebrow">THE SKELD · SCHEMATIC</p>
        <h3 id="minimap-title">Spaceship Map</h3>
      </div>
      <button class="close-btn" aria-label="Close map" onclick={onClose}>×</button>
    </header>

    <svg
      class="minimap-svg"
      viewBox={`0 0 ${STATION_MAP.width} ${STATION_MAP.height}`}
      role="img"
      aria-label="Classic 14-room Skeld schematic"
    >
      <rect width={STATION_MAP.width} height={STATION_MAP.height} fill="var(--input-bg)" rx="1.2" />

      {#if STATION_MAP.hullPolygon}
        <polygon
          points={STATION_MAP.hullPolygon.map((pt) => `${pt.x},${pt.y}`).join(' ')}
          fill="var(--surface)"
          stroke="var(--line)"
          stroke-width="0.45"
          stroke-linejoin="round"
        />
      {/if}

      {#each STATION_MAP.thrusters ?? [] as thr, i (`thr-${i}`)}
        <rect
          x={thr.x - 1.1}
          y={thr.y - thr.h / 2}
          width="1.1"
          height={thr.h}
          rx="0.2"
          fill="var(--muted)"
          fill-opacity="0.55"
        />
      {/each}

      {#each STATION_MAP.walkable as rect, i (`w-${i}`)}
        <rect
          x={rect.x}
          y={rect.y}
          width={rect.w}
          height={rect.h}
          fill="var(--surface-alt)"
          stroke="var(--line)"
          stroke-width="0.22"
        />
      {/each}

      {#each STATION_MAP.rooms as room (room.id)}
        <rect
          x={room.x + 0.15}
          y={room.y + 0.15}
          width={room.w - 0.3}
          height={room.h - 0.3}
          fill={room.accent ?? 'var(--acid)'}
          fill-opacity="0.1"
          stroke={room.accent ?? 'var(--acid)'}
          stroke-opacity="0.4"
          stroke-width="0.18"
        />
        <text
          x={room.x + room.w / 2}
          y={room.y + room.h / 2 + 0.35}
          text-anchor="middle"
          font-size="1.25"
          font-family="JetBrains Mono, monospace"
          font-weight="600"
          fill="var(--text-strong)"
        >
          {room.name.toUpperCase()}
        </text>
      {/each}

      <!-- Cafeteria emergency button -->
      <circle
        cx={STATION_MAP.emergencyButton.x}
        cy={STATION_MAP.emergencyButton.y}
        r="0.7"
        fill="#d9534f"
        stroke="#ffe1de"
        stroke-width="0.2"
      />

      <!-- Sabotage power alert in Electrical -->
      {#if sabotageActive}
        <circle
          cx={STATION_MAP.powerSwitch.x}
          cy={STATION_MAP.powerSwitch.y}
          r="1.3"
          fill="var(--coral)"
          fill-opacity="0.35"
          stroke="var(--coral)"
          stroke-width="0.3"
        />
      {/if}

      <!-- Assigned remaining tasks -->
      {#each remainingTasks as task (task.id)}
        <circle
          cx={task.x}
          cy={task.y}
          r="0.95"
          fill="var(--acid)"
          fill-opacity="0.25"
          stroke="var(--acid)"
          stroke-width="0.26"
        />
        <circle cx={task.x} cy={task.y} r="0.45" fill="var(--acid)" />
      {/each}

      <!-- Self marker -->
      {#if selfPos}
        <circle
          cx={selfPos.x / STATION_MAP.tileSize}
          cy={selfPos.y / STATION_MAP.tileSize}
          r="0.95"
          fill={selfColor}
          stroke="#ffffff"
          stroke-width="0.28"
        />
      {/if}
    </svg>

    <div class="minimap-legend">
      {#if isImpostor}
        <p class="legend-note">Impostor view: blend in around rooms or use vents to relocate.</p>
      {:else if remainingTasks.length === 0}
        <p class="legend-note">All assigned tasks complete. Assist crewmates and watch for suspects.</p>
      {:else}
        <p class="legend-title">Remaining Tasks ({remainingTasks.length})</p>
        <div class="task-chips">
          {#each remainingTasks as task (task.id)}
            <span>{roomNameById(STATION_MAP, task.room)} · {task.name}</span>
          {/each}
        </div>
      {/if}
      {#if sabotageActive}
        <p class="sabotage-note">Lights sabotaged — restore power in Electrical.</p>
      {/if}
    </div>
  </div>
</div>

<style>
  .minimap-backdrop {
    position: fixed;
    inset: 0;
    z-index: 25;
    background: rgba(5, 9, 11, 0.78);
    backdrop-filter: blur(4px);
    display: grid;
    place-items: center;
    padding: 18px;
  }
  .minimap-card {
    width: min(100%, 760px);
    padding: 20px 22px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 24px 90px rgba(0, 0, 0, 0.55);
  }
  .minimap-card header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 12px;
  }
  .minimap-card h3 {
    margin: 0;
    font-family: var(--display);
    font-size: 22px;
    color: var(--text-strong);
  }
  .close-btn {
    min-width: 40px;
    min-height: 40px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text-strong);
    font-size: 20px;
  }
  .minimap-svg {
    width: 100%;
    height: auto;
    border-radius: 10px;
    border: 1px solid var(--line);
    display: block;
  }
  .minimap-legend {
    margin-top: 12px;
    font-size: 12px;
    color: var(--text);
  }
  .legend-title {
    margin: 0 0 8px;
    font-family: var(--mono);
    font-size: 10px;
    color: var(--acid);
    letter-spacing: 0.06em;
  }
  .legend-note {
    margin: 0;
    color: var(--muted);
  }
  .sabotage-note {
    margin: 8px 0 0;
    color: var(--coral);
    font-family: var(--mono);
    font-size: 11px;
  }
  .task-chips {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 6px 14px;
  }
  .task-chips span {
    padding: 4px 0;
    border-bottom: 1px solid var(--line);
    font-size: 12px;
    color: var(--text-strong);
  }
</style>
