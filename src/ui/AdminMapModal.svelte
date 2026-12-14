<script lang="ts">
  import { getMapById } from '../game/map';
  import type { MapId } from '../game/types';

  let {
    mapId = 'skeld',
    roomCounts,
    onClose,
  }: {
    mapId?: MapId;
    roomCounts: Record<string, number>;
    onClose: () => void;
  } = $props();

  const map = $derived(getMapById(mapId));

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
        <p class="eyebrow">Admin Table · Real-Time Occupancy Sensor</p>
        <h3 id="admin-map-title">{map.name} Location Tracker</h3>
      </div>
      <div class="head-right">
        <span class="total-badge">{totalTracked} in rooms</span>
        <button type="button" class="close-btn" aria-label="Close Admin map" onclick={onClose}>
          Close (E)
        </button>
      </div>
    </header>

    <svg
      class="admin-svg"
      viewBox={`0 0 ${map.width} ${map.height}`}
      role="img"
      aria-label="Admin map showing anonymous crew occupancy counts per room"
    >
      <rect width={map.width} height={map.height} fill="#071210" rx="1.2" />

      {#if map.hullPolygon}
        <polygon
          points={map.hullPolygon.map((pt) => `${pt.x},${pt.y}`).join(' ')}
          fill="#0c1f1a"
          stroke="#2dd4bf"
          stroke-opacity="0.35"
          stroke-width="0.45"
          stroke-linejoin="round"
        />
      {/if}

      {#each map.walkable as rect, i (`aw-${i}`)}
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

      {#each map.rooms as room (room.id)}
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
          font-family="Plus Jakarta Sans, sans-serif"
          font-weight="700"
          fill={count > 0 ? '#ccfbf1' : '#7aa89d'}
        >
          {room.name}
        </text>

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

    <div class="admin-foot">
      <span>Anonymous bio-signature tracker — corridors &amp; identity colors are hidden.</span>
      <span class="room-pills">
        {#each map.rooms.filter((r) => (roomCounts[r.id] ?? 0) > 0) as activeRoom (activeRoom.id)}
          <b>{activeRoom.name}: {roomCounts[activeRoom.id]}</b>
        {/each}
      </span>
    </div>
  </div>
</div>

<style>
  .admin-backdrop {
    position: fixed;
    inset: 0;
    z-index: 30;
    background: rgba(4, 10, 8, 0.8);
    backdrop-filter: blur(5px);
    display: grid;
    place-items: center;
    padding: 16px;
  }
  .admin-modal {
    width: min(100%, 840px);
    padding: 18px 20px;
    border: 1px solid color-mix(in srgb, var(--mint) 45%, var(--line));
    border-radius: 15px;
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 28px 90px rgba(0, 0, 0, 0.65);
  }
  .admin-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    margin-bottom: 12px;
  }
  .eyebrow {
    margin: 0 0 2px;
    font-size: 12px;
    font-weight: 600;
    color: var(--mint);
  }
  .admin-head h3 {
    margin: 0;
    font-family: var(--display);
    font-size: 21px;
    font-weight: 800;
    color: var(--text-strong);
  }
  .head-right {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .total-badge {
    padding: 5px 10px;
    border-radius: 7px;
    border: 1px solid color-mix(in srgb, var(--mint) 40%, var(--line));
    background: var(--surface);
    color: var(--mint);
    font-family: var(--mono);
    font-size: 11.5px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .close-btn {
    min-height: 36px;
    padding: 0 13px;
    border-radius: 9px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--text-strong);
    font-size: 12.5px;
    font-weight: 600;
  }
  .close-btn:hover {
    border-color: var(--mint);
    color: var(--mint);
  }
  .admin-svg {
    display: block;
    width: 100%;
    height: auto;
    border-radius: 10px;
    border: 1px solid color-mix(in srgb, var(--mint) 35%, var(--line));
  }
  .admin-foot {
    margin-top: 10px;
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 8px;
    font-size: 12px;
    color: var(--muted);
  }
  .room-pills {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    font-family: var(--mono);
    font-size: 11.5px;
    color: var(--acid);
  }
</style>
