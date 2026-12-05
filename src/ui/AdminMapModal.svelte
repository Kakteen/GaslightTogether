<script lang="ts">
  import { STATION_MAP } from '../game/map';

  let {
    roomCounts,
    onClose,
  }: {
    roomCounts: Record<string, number>;
    onClose: () => void;
  } = $props();

  const totalTracked = $derived(
    Object.values(roomCounts).reduce((sum, count) => sum + count, 0),
  );

  function iconOffsets(count: number): Array<{ dx: number; dy: number }> {
    const shown = Math.min(count, 4);
    if (shown <= 0) return [];
    if (shown === 1) return [{ dx: 0, dy: 0 }];
    if (shown === 2) return [{ dx: -1.15, dy: 0 }, { dx: 1.15, dy: 0 }];
    if (shown === 3) return [{ dx: -1.65, dy: 0 }, { dx: 0, dy: 0 }, { dx: 1.65, dy: 0 }];
    return [
      { dx: -1.15, dy: -0.95 },
      { dx: 1.15, dy: -0.95 },
      { dx: -1.15, dy: 0.95 },
      { dx: 1.15, dy: 0.95 },
    ];
  }
</script>

<div
  class="admin-backdrop"
  role="presentation"
  onclick={onClose}
  onkeydown={(event) => {
    if (event.key === 'Escape' || event.key === 'Tab' || event.key.toLowerCase() === 'e') {
      event.preventDefault();
      onClose();
    }
  }}
>
  <div
    class="admin-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="admin-map-title"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => {
      if (event.key === 'Escape' || event.key === 'Tab' || event.key.toLowerCase() === 'e') {
        event.preventDefault();
        onClose();
      }
      event.stopPropagation();
    }}
  >
    <header class="admin-head">
      <div>
        <p class="eyebrow">ADMIN TABLE · REAL-TIME OCCUPANCY SENSOR</p>
        <h3 id="admin-map-title">Skeld Room Location Tracker</h3>
      </div>
      <div class="head-right">
        <span class="total-badge">{totalTracked} IN ROOMS</span>
        <button class="close-btn" aria-label="Close Admin map" onclick={onClose}>CLOSE (E)</button>
      </div>
    </header>

    <svg
      class="admin-svg"
      viewBox={`0 0 ${STATION_MAP.width} ${STATION_MAP.height}`}
      role="img"
      aria-label="Admin map showing anonymous crew occupancy counts per room"
    >
      <rect width={STATION_MAP.width} height={STATION_MAP.height} fill="#071210" rx="1.2" />

      {#if STATION_MAP.hullPolygon}
        <polygon
          points={STATION_MAP.hullPolygon.map((pt) => `${pt.x},${pt.y}`).join(' ')}
          fill="#0c1f1a"
          stroke="#2dd4bf"
          stroke-opacity="0.35"
          stroke-width="0.45"
          stroke-linejoin="round"
        />
      {/if}

      {#each STATION_MAP.walkable as rect, i (`aw-${i}`)}
        <rect
          x={rect.x}
          y={rect.y}
          width={rect.w}
          height={rect.h}
          fill="#102923"
          stroke="#2dd4bf"
          stroke-opacity="0.2"
          stroke-width="0.16"
        />
      {/each}

      {#each STATION_MAP.rooms as room (room.id)}
        {@const count = roomCounts[room.id] ?? 0}
        {@const cx = room.x + room.w / 2}
        {@const cy = room.y + room.h / 2 + 0.55}
        <rect
          x={room.x + 0.12}
          y={room.y + 0.12}
          width={room.w - 0.24}
          height={room.h - 0.24}
          fill={count > 0 ? '#14b8a6' : '#0b221c'}
          fill-opacity={count > 0 ? 0.24 : 0.7}
          stroke={count > 0 ? '#5eead4' : '#2dd4bf'}
          stroke-opacity={count > 0 ? 0.85 : 0.35}
          stroke-width={count > 0 ? 0.26 : 0.16}
          rx="0.25"
        />
        <text
          x={cx}
          y={room.y + 1.25}
          text-anchor="middle"
          font-size="1.02"
          font-family="JetBrains Mono, monospace"
          font-weight="700"
          fill={count > 0 ? '#ccfbf1' : '#7aa89d'}
        >
          {room.name.toUpperCase()}
        </text>

        <!-- Anonymous Skeld crewmate blips for each occupant/body in the room -->
        {#each iconOffsets(count) as off, idx (`blip-${room.id}-${idx}`)}
          <g transform={`translate(${cx + off.dx}, ${cy + off.dy})`}>
            <rect
              x="-0.85"
              y="-0.82"
              width="1.7"
              height="1.75"
              rx="0.72"
              fill="#fbbf24"
              stroke="#071210"
              stroke-width="0.2"
            />
            <rect x="-0.2" y="-0.48" width="0.92" height="0.52" rx="0.24" fill="#cffafe" />
          </g>
        {/each}

        {#if count > 4}
          <text
            x={cx + 2.2}
            y={cy + 0.45}
            text-anchor="start"
            font-size="1.2"
            font-family="JetBrains Mono, monospace"
            font-weight="700"
            fill="#fde047"
          >
            +{count - 4}
          </text>
        {/if}
      {/each}
    </svg>

    <footer class="admin-foot">
      <span>Anonymous bio-signature tracker — corridors & identity colors are hidden.</span>
      <span class="room-pills">
        {#each STATION_MAP.rooms.filter((r) => (roomCounts[r.id] ?? 0) > 0) as activeRoom (activeRoom.id)}
          <b>{activeRoom.name}: {roomCounts[activeRoom.id]}</b>
        {/each}
      </span>
    </footer>
  </div>
</div>

<style>
  .admin-backdrop {
    position: fixed;
    inset: 0;
    z-index: 30;
    background: rgba(4, 10, 8, 0.82);
    backdrop-filter: blur(5px);
    display: grid;
    place-items: center;
    padding: 16px;
  }
  .admin-modal {
    width: min(100%, 840px);
    padding: 18px 20px 18px;
    border: 1px solid #2dd4bf55;
    border-radius: 14px;
    background: #0a1815;
    color: #d9f5ee;
    box-shadow: 0 28px 90px rgba(0, 0, 0, 0.65);
  }
  .admin-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    margin-bottom: 12px;
  }
  .admin-head h3 {
    margin: 0;
    font-family: var(--display);
    font-size: 22px;
    color: #ecfdf5;
  }
  .head-right {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .total-badge {
    padding: 5px 10px;
    border-radius: 6px;
    background: #134e4a;
    color: #99f6e4;
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
  }
  .close-btn {
    min-height: 36px;
    padding: 6px 12px;
    border-radius: 8px;
    border: 1px solid #2dd4bf55;
    background: #112924;
    color: #ecfdf5;
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 600;
  }
  .admin-svg {
    display: block;
    width: 100%;
    height: auto;
    border-radius: 10px;
    border: 1px solid #2dd4bf44;
  }
  .admin-foot {
    margin-top: 10px;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 8px;
    font-size: 11.5px;
    color: #8bb8ad;
  }
  .room-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    font-family: var(--mono);
    font-size: 11px;
    color: #fde047;
  }
</style>
