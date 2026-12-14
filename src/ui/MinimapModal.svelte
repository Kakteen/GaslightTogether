<script lang="ts">
  import { getMapById, getSabotageStation, roomNameById } from '../game/map';
  import type { MapId, SabotageKind, Vec2 } from '../game/types';

  let {
    mapId = 'skeld',
    selfPos,
    selfColor,
    assignedTasks,
    completedTasks,
    sabotageActive,
    sabotageKind = null,
    isImpostor,
    onClose,
  }: {
    mapId?: MapId;
    selfPos: Vec2 | null;
    selfColor: string;
    assignedTasks: string[];
    completedTasks: string[];
    sabotageActive: boolean;
    sabotageKind?: SabotageKind | null;
    isImpostor: boolean;
    onClose: () => void;
  } = $props();

  const map = $derived(getMapById(mapId));
  const sabotageStation = $derived(getSabotageStation(map, sabotageKind ?? 'lights'));
  const sabotageRoomName = $derived(roomNameById(map, sabotageStation.room));

  const remainingTasks = $derived(
    map.tasks.filter(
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
        <p class="eyebrow">{map.name} Schematic</p>
        <h3 id="minimap-title">Sector Map</h3>
      </div>
      <button type="button" class="close-btn" aria-label="Close map" onclick={onClose}>×</button>
    </header>

    <svg
      class="minimap-svg"
      viewBox={`0 0 ${map.width} ${map.height}`}
      role="img"
      aria-label={`${map.name} ${map.rooms.length}-room schematic`}
    >
      <rect width={map.width} height={map.height} fill="var(--input-bg)" rx="1.2" />

      {#if map.hullPolygon}
        <polygon
          points={map.hullPolygon.map((pt) => `${pt.x},${pt.y}`).join(' ')}
          fill="var(--surface)"
          stroke="var(--line)"
          stroke-width="0.45"
          stroke-linejoin="round"
        />
      {/if}

      {#each map.thrusters ?? [] as thr, i (`thr-${i}`)}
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

      {#each map.walkable as rect, i (`w-${i}`)}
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

      {#each map.rooms as room (room.id)}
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
          font-size="1.2"
          font-family="Plus Jakarta Sans, sans-serif"
          font-weight="700"
          fill="var(--text-strong)"
        >
          {room.name}
        </text>
      {/each}

      {#each map.obstacles ?? [] as obs (obs.id)}
        {#if obs.shape === 'circle'}
          <circle
            cx={obs.x}
            cy={obs.y}
            r={obs.r ?? 0.7}
            fill={obs.kind === 'o2-tree' ? '#16a34a' : obs.kind === 'emergency-table' ? '#64748b' : '#475569'}
            fill-opacity="0.48"
            stroke="#0b1014"
            stroke-width="0.14"
          />
        {:else}
          <rect
            x={obs.x}
            y={obs.y}
            width={obs.w ?? 1.4}
            height={obs.h ?? 1.1}
            rx="0.22"
            fill={obs.kind === 'lava-pit'
              ? '#ea580c'
              : obs.kind === 'reactor-core'
                ? '#0284c7'
                : obs.kind === 'engine-core' || obs.kind === 'boiler-tank'
                  ? '#d97706'
                  : obs.kind === 'gold-crate'
                    ? '#eab308'
                    : '#475569'}
            fill-opacity={obs.kind === 'lava-pit' ? '0.62' : '0.42'}
            stroke="#0b1014"
            stroke-width="0.14"
          />
        {/if}
      {/each}

      <circle
        cx={map.emergencyButton.x}
        cy={map.emergencyButton.y}
        r="0.7"
        fill="#d9534f"
        stroke="#ffe1de"
        stroke-width="0.2"
      />

      {#if sabotageActive}
        <circle
          cx={sabotageStation.x}
          cy={sabotageStation.y}
          r="1.45"
          fill="var(--coral)"
          fill-opacity="0.38"
          stroke="var(--coral)"
          stroke-width="0.32"
        />
        <circle cx={sabotageStation.x} cy={sabotageStation.y} r="0.55" fill="var(--coral)" />
      {/if}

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

      {#if selfPos}
        <circle
          cx={selfPos.x / map.tileSize}
          cy={selfPos.y / map.tileSize}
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
            <span>{roomNameById(map, task.room)} · {task.name}</span>
          {/each}
        </div>
      {/if}
      {#if sabotageActive}
        <p class="sabotage-note">
          {sabotageStation.label} — {sabotageStation.actionLabel} in {sabotageRoomName}.
        </p>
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
    border-radius: 15px;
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
  .eyebrow {
    margin: 0 0 2px;
    font-size: 12px;
    font-weight: 600;
    color: var(--acid);
  }
  .minimap-card h3 {
    margin: 0;
    font-family: var(--display);
    font-size: 21px;
    font-weight: 800;
    color: var(--text-strong);
  }
  .close-btn {
    min-width: 38px;
    min-height: 38px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--surface);
    color: var(--text-strong);
    font-size: 20px;
    line-height: 1;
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
    font-size: 13px;
    color: var(--text);
  }
  .legend-title {
    margin: 0 0 8px;
    font-size: 12.5px;
    font-weight: 700;
    color: var(--acid);
  }
  .legend-note {
    margin: 0;
    color: var(--muted);
  }
  .sabotage-note {
    margin: 8px 0 0;
    color: var(--coral);
    font-size: 12.5px;
    font-weight: 600;
  }
  .task-chips {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 6px 14px;
  }
  .task-chips span {
    padding: 4px 0;
    border-bottom: 1px solid var(--line);
    font-size: 12.5px;
    color: var(--text-strong);
  }
</style>
