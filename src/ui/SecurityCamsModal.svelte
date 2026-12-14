<script lang="ts">
  import { getMapById, roomNameById } from '../game/map';
  import type { MapId } from '../game/types';
  import type { CamFeedView } from '../net/protocol';

  let {
    mapId = 'skeld',
    feeds,
    sabotageActive,
    onClose,
  }: {
    mapId?: MapId;
    feeds: CamFeedView[];
    sabotageActive: boolean;
    onClose: () => void;
  } = $props();

  let focusedCamId = $state<string | null>(null);
  const map = $derived(getMapById(mapId));
  const tile = $derived(map.tileSize);
  const powerRoomName = $derived(roomNameById(map, map.powerSwitch.room));

  const displayFeeds = $derived(
    focusedCamId ? feeds.filter((feed) => feed.id === focusedCamId) : feeds,
  );
</script>

<div
  class="cams-backdrop"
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
    class="cams-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="cams-title"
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
    <header class="cams-head">
      <div>
        <p class="eyebrow">{map.name} Surveillance · {feeds.length} Corridor Feeds</p>
        <h3 id="cams-title">Security CCTV Monitors</h3>
      </div>
      <div class="head-actions">
        {#if focusedCamId}
          <button type="button" class="mode-btn" onclick={() => (focusedCamId = null)}>
            Quad View
          </button>
        {/if}
        <button type="button" class="close-btn" aria-label="Close security cameras" onclick={onClose}>
          Close (E)
        </button>
      </div>
    </header>

    <div class="cams-grid" class:single={Boolean(focusedCamId)}>
      {#each displayFeeds as feed (feed.id)}
        {@const cx = feed.x * tile}
        {@const cy = feed.y * tile}
        {@const viewW = 460}
        {@const viewH = 290}
        <button
          type="button"
          class="cam-feed"
          class:sabotaged={sabotageActive}
          onclick={() => (focusedCamId = focusedCamId === feed.id ? null : feed.id)}
          title={focusedCamId ? 'Return to camera grid' : `Focus ${feed.label}`}
        >
          <div class="cam-hud-top">
            <span class="rec-dot"><i></i> REC · {feed.label}</span>
            <span class="cam-count">
              {sabotageActive ? 'No signal' : `${feed.players.length} visible`}
            </span>
          </div>

          <svg
            class="cam-svg"
            viewBox={`${cx - viewW / 2} ${cy - viewH / 2} ${viewW} ${viewH}`}
            role="img"
            aria-label={`${feed.label} camera feed`}
          >
            <rect
              x={cx - viewW / 2}
              y={cy - viewH / 2}
              width={viewW}
              height={viewH}
              fill="#0a1216"
            />

            {#each map.walkable as rect, idx (`walk-${idx}`)}
              <rect
                x={rect.x * tile}
                y={rect.y * tile}
                width={rect.w * tile}
                height={rect.h * tile}
                fill="#1d2b33"
                stroke="#435a66"
                stroke-width="3"
              />
            {/each}

            {#each map.rooms as room (room.id)}
              <rect
                x={room.x * tile}
                y={room.y * tile}
                width={room.w * tile}
                height={room.h * tile}
                fill={room.accent ?? '#4cc9a5'}
                fill-opacity="0.08"
                stroke={room.accent ?? '#4cc9a5'}
                stroke-opacity="0.35"
                stroke-width="2"
              />
            {/each}

            <circle
              {cx}
              {cy}
              r="240"
              fill="none"
              stroke="#38bdf8"
              stroke-opacity="0.18"
              stroke-dasharray="8 8"
              stroke-width="2"
            />
            {#each (map.cameras ?? []).filter((c) => c.id === feed.id) as camDef (camDef.id)}
              <circle
                cx={camDef.mountX * tile}
                cy={camDef.mountY * tile}
                r="6"
                fill="#cbd5e1"
                stroke="#0b1014"
                stroke-width="2"
              />
            {/each}

            {#if !sabotageActive}
              {#each feed.bodies as body (body.id)}
                <g transform={`translate(${body.x}, ${body.y})`}>
                  <rect
                    x="-13"
                    y="-4"
                    width="22"
                    height="14"
                    rx="6"
                    fill={body.color}
                    stroke="#090d10"
                    stroke-width="2"
                  />
                  <rect x="6" y="-2" width="10" height="5" rx="2" fill="#f3f2ea" />
                </g>
              {/each}

              {#each feed.players as actor (actor.id)}
                <g transform={`translate(${actor.x}, ${actor.y})`}>
                  <ellipse cx="0" cy="14" rx="12" ry="5" fill="#000000" fill-opacity="0.4" />
                  <rect
                    x={actor.facing >= 0 ? -15 : 8}
                    y="-5"
                    width="7"
                    height="15"
                    rx="3"
                    fill={actor.color}
                    stroke="#090d10"
                    stroke-width="1.8"
                  />
                  <rect
                    x="-11"
                    y="-15"
                    width="22"
                    height="24"
                    rx="10"
                    fill={actor.color}
                    stroke="#090d10"
                    stroke-width="2"
                  />
                  <rect
                    x={actor.facing >= 0 ? -2 : -11.5}
                    y="-10"
                    width="13.5"
                    height="7.5"
                    rx="3.5"
                    fill="#9ed7e0"
                    stroke="#090d10"
                    stroke-width="1.5"
                  />
                  <text
                    x="0"
                    y="-21"
                    text-anchor="middle"
                    font-size="11"
                    font-family="Plus Jakarta Sans, sans-serif"
                    font-weight="700"
                    fill="#eff6f9"
                    stroke="#070b0d"
                    stroke-width="3"
                    paint-order="stroke"
                  >
                    {actor.name}
                  </text>
                </g>
              {/each}
            {/if}
          </svg>

          {#if sabotageActive}
            <div class="static-overlay">
              <span>Camera Feed Interrupted</span>
              <small>Restore power in {powerRoomName}</small>
            </div>
          {/if}
        </button>
      {/each}
    </div>
  </div>
</div>

<style>
  .cams-backdrop {
    position: fixed;
    inset: 0;
    z-index: 30;
    background: rgba(4, 8, 11, 0.82);
    backdrop-filter: blur(5px);
    display: grid;
    place-items: center;
    padding: 16px;
  }
  .cams-modal {
    width: min(100%, 960px);
    padding: 18px 20px 20px;
    border: 1px solid var(--line);
    border-radius: 15px;
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 28px 90px rgba(0, 0, 0, 0.65);
  }
  .cams-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
    margin-bottom: 14px;
  }
  .eyebrow {
    margin: 0 0 2px;
    font-size: 12px;
    font-weight: 600;
    color: var(--acid);
  }
  .cams-head h3 {
    margin: 0;
    font-family: var(--display);
    font-size: 21px;
    font-weight: 800;
    color: var(--text-strong);
  }
  .head-actions {
    display: flex;
    gap: 8px;
  }
  .mode-btn,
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
  .mode-btn:hover,
  .close-btn:hover {
    border-color: var(--acid);
    color: var(--acid);
  }
  .cams-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .cams-grid.single {
    grid-template-columns: 1fr;
  }
  .cam-feed {
    position: relative;
    padding: 0;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: #080f13;
    overflow: hidden;
    text-align: left;
    cursor: pointer;
    transition: border-color 140ms ease;
  }
  .cam-feed:hover {
    border-color: var(--acid);
  }
  .cam-svg {
    display: block;
    width: 100%;
    height: auto;
    aspect-ratio: 460 / 290;
  }
  .cam-hud-top {
    position: absolute;
    inset: 8px 10px auto;
    z-index: 2;
    display: flex;
    justify-content: space-between;
    align-items: center;
    pointer-events: none;
    font-family: var(--mono);
    font-size: 10.5px;
    font-weight: 700;
    color: #e2e8f0;
    text-shadow: 0 1px 4px #000;
  }
  .rec-dot {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .rec-dot i {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    background: #ef4444;
    box-shadow: 0 0 8px #ef4444;
    animation: rec-blink 1.1s infinite;
  }
  .cam-count {
    padding: 2px 7px;
    border-radius: 5px;
    background: rgba(8, 15, 20, 0.76);
    border: 1px solid rgba(148, 163, 184, 0.28);
    font-size: 10.5px;
  }
  .static-overlay {
    position: absolute;
    inset: 0;
    background: repeating-linear-gradient(
      0deg,
      rgba(15, 23, 30, 0.85),
      rgba(15, 23, 30, 0.85) 2px,
      rgba(30, 41, 51, 0.88) 2px,
      rgba(30, 41, 51, 0.88) 4px
    );
    display: grid;
    place-content: center;
    text-align: center;
    gap: 4px;
    color: #fca5a5;
    font-size: 13px;
    font-weight: 700;
  }
  .static-overlay small {
    font-size: 11.5px;
    font-weight: 500;
    color: #cbd5e1;
  }
  @keyframes rec-blink {
    0%,
    45% {
      opacity: 1;
    }
    55%,
    100% {
      opacity: 0.25;
    }
  }
  @media (max-width: 680px) {
    .cams-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
