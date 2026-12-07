<script lang="ts">
  import { PLAYER_COLORS } from '../game/defaults';
  import { CLIENT_VERSION } from '../net/config';
  import type { PublicListing } from '../net/discovery';
  import { extractInviteCode } from '../net/invite';
  import { STATION_MAP } from '../game/map';
  import CrewAvatar from './CrewAvatar.svelte';

  let {
    name = $bindable('Pilot'),
    codeInput = $bindable(''),
    color = PLAYER_COLORS[0]!,
    status,
    publicLobbies,
    isFullscreen,
    onChooseColor,
    onConnect,
    onStartDemo,
    onOpenSettings,
    onToggleFullscreen,
  }: {
    name: string;
    codeInput: string;
    color: string;
    status: string;
    publicLobbies: PublicListing[];
    isFullscreen: boolean;
    onChooseColor: (swatch: string) => void;
    onConnect: (host: boolean, requested?: string) => void;
    onStartDemo: () => void;
    onOpenSettings: () => void;
    onToggleFullscreen: () => void;
  } = $props();

  function handleCodeInput(event: Event) {
    const raw = (event.currentTarget as HTMLInputElement).value;
    const extracted = raw.length > 5 ? extractInviteCode(raw) : '';
    codeInput = extracted || raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  }
</script>

<div class="home-shell">
  <header class="top-nav">
    <div class="nav-brand">
      <a
        class="nav-link"
        href="https://kakteen.github.io/Kakteen-Lobby/"
        rel="noopener noreferrer"
      >
        ← KAKTEEN LOBBY
      </a>
      <span class="nav-sep" aria-hidden="true">·</span>
      <span class="nav-title">THE SKELD · {STATION_MAP.rooms.length} ROOMS</span>
    </div>
    <div class="nav-actions">
      <button class="nav-btn" onclick={onToggleFullscreen}>
        {isFullscreen ? 'EXIT FULLSCREEN' : 'FULLSCREEN'}
      </button>
      <button class="nav-btn" onclick={onOpenSettings}>SETTINGS &amp; THEMES</button>
    </div>
  </header>

  <div class="home-grid">
    <section class="launch-panel">
      <div class="hero-crew" aria-hidden="true">
        <CrewAvatar color="#f06b55" size={34} />
        <CrewAvatar color="#4cc9a5" size={34} />
        <CrewAvatar color="#f3bd55" size={34} />
      </div>

      <span class="eyebrow">PEER-TO-PEER SOCIAL DEDUCTION</span>
      <h1>Gaslight<br /><em>Together</em></h1>
      <p class="intro">
        Keep The Skeld operational across 14 interconnected decks while hunting the impostor hiding among your crew.
      </p>

      <div class="form-stack">
        <div class="identity-head">
          <label class="field-label" for="pilot-name">CALLSIGN &amp; SUIT</label>
          <CrewAvatar {color} size={24} />
        </div>
        <input id="pilot-name" maxlength="18" bind:value={name} placeholder="Enter your callsign" />
        <div class="home-swatches" role="group" aria-label="Persistent suit color">
          {#each PLAYER_COLORS as swatch (swatch)}
            <button
              type="button"
              class="home-swatch"
              class:selected={color === swatch}
              style={`--swatch:${swatch}`}
              aria-label={`Select suit color ${swatch}`}
              aria-pressed={color === swatch}
              onclick={() => onChooseColor(swatch)}
            ></button>
          {/each}
        </div>

        <button class="primary-launch" onclick={() => onConnect(true)}>
          <span>CREATE MISSION ROOM</span>
          <span>↗</span>
        </button>

        <div class="join-row">
          <input
            value={codeInput}
            placeholder="CODE OR LINK"
            aria-label="Room code or invite link"
            oninput={handleCodeInput}
          />
          <button
            class="secondary-btn"
            disabled={codeInput.trim().length !== 5}
            onclick={() => onConnect(false, codeInput)}
          >
            JOIN CODE
          </button>
        </div>

        <div class="demo-row">
          <button class="demo-btn" onclick={onStartDemo}>
            SOLO PRACTICE DEMO · PLAY WITH BOTS ↗
          </button>
        </div>
      </div>

      <p class="status-line">{status}</p>
    </section>

    <aside class="fleet-panel">
      <div class="schematic-card">
        <div class="schematic-head">
          <span>STARSHIP DECK SCHEMATIC</span>
          <span>WEBRTC P2P · v{CLIENT_VERSION}</span>
        </div>
        <svg
          class="home-schematic"
          viewBox={`0 0 ${STATION_MAP.width} ${STATION_MAP.height}`}
          aria-hidden="true"
        >
          {#if STATION_MAP.hullPolygon}
            <polygon
              points={STATION_MAP.hullPolygon.map((pt) => `${pt.x},${pt.y}`).join(' ')}
              fill="var(--surface-alt)"
              stroke="var(--line)"
              stroke-width="0.5"
              stroke-linejoin="round"
            />
          {/if}
          {#each STATION_MAP.rooms as room (room.id)}
            <rect
              x={room.x}
              y={room.y}
              width={room.w}
              height={room.h}
              fill={room.accent ?? 'var(--acid)'}
              fill-opacity="0.14"
              stroke={room.accent ?? 'var(--acid)'}
              stroke-opacity="0.45"
              stroke-width="0.22"
            />
          {/each}
        </svg>
      </div>

      <div class="public-browser">
        <div class="manifest-title">
          <span>OPEN PUBLIC ROOMS</span>
          <span>{publicLobbies.length} ONLINE</span>
        </div>
        <div class="rooms-scroll">
          {#each publicLobbies as listing (listing.code)}
            <button
              class="public-room"
              onclick={() => onConnect(false, listing.code)}
              disabled={listing.inGame || listing.players >= listing.maxPlayers}
            >
              <div class="room-info">
                <strong>{listing.name}</strong>
                <span>
                  {listing.code} · {listing.version === CLIENT_VERSION
                    ? listing.inGame
                      ? 'In Match'
                      : 'Open Lobby'
                    : 'Version Mismatch'}
                </span>
              </div>
              <div class="room-cap">
                <strong>{listing.players}/{listing.maxPlayers}</strong>
                <span>JOIN ↗</span>
              </div>
            </button>
          {:else}
            <p class="empty-rooms">No public rooms broadcasting on relay right now. Create one or try Solo Demo.</p>
          {/each}
        </div>
      </div>
    </aside>
  </div>
</div>

<style>
  .home-shell {
    position: relative;
    z-index: 1;
    width: min(100%, 1080px);
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .top-nav {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 10px 14px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--panel);
    backdrop-filter: blur(12px);
  }
  .nav-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .nav-link,
  .nav-btn {
    display: inline-flex;
    align-items: center;
    min-height: 36px;
    padding: 6px 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text-strong);
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-decoration: none;
    white-space: nowrap;
  }
  .nav-link:hover,
  .nav-btn:hover {
    border-color: var(--acid);
    color: var(--acid);
  }
  .nav-sep {
    color: var(--muted);
  }
  .nav-title {
    font-family: var(--mono);
    font-size: 10px;
    color: var(--muted);
    letter-spacing: 0.06em;
    white-space: nowrap;
  }
  .nav-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .home-grid {
    display: grid;
    grid-template-columns: 1.05fr 0.95fr;
    gap: 18px;
    align-items: stretch;
  }
  .launch-panel,
  .fleet-panel {
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--panel);
    backdrop-filter: blur(16px);
    padding: 28px 30px;
    box-shadow: 0 24px 80px rgba(3, 6, 8, 0.35);
  }
  .launch-panel {
    display: flex;
    flex-direction: column;
  }
  .hero-crew {
    display: flex;
    align-items: flex-end;
    gap: 10px;
    margin-bottom: 16px;
  }
  .eyebrow {
    font-family: var(--mono);
    font-size: 10px;
    letter-spacing: 0.08em;
    color: var(--acid);
    margin-bottom: 8px;
  }
  h1 {
    margin: 0;
    font-family: var(--display);
    font-size: clamp(2.4rem, 4.2vw, 3.2rem);
    line-height: 0.96;
    letter-spacing: -0.04em;
    color: var(--text-strong);
  }
  h1 em {
    font-style: normal;
    color: var(--acid);
  }
  .intro {
    margin: 12px 0 22px;
    color: var(--muted);
    font-size: 14px;
    line-height: 1.55;
  }
  .form-stack {
    display: grid;
    gap: 10px;
  }
  .field-label {
    font-family: var(--mono);
    font-size: 10px;
    letter-spacing: 0.07em;
    color: var(--muted);
  }
  .identity-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }
  .home-swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 2px;
  }
  .home-swatch {
    width: 22px;
    height: 22px;
    padding: 0;
    border: 2px solid rgba(255, 255, 255, 0.14);
    border-radius: 999px;
    background: var(--swatch);
    cursor: pointer;
    transition: transform 0.12s ease, border-color 0.12s ease, box-shadow 0.12s ease;
  }
  .home-swatch:hover {
    transform: scale(1.1);
    border-color: var(--text-strong);
  }
  .home-swatch.selected {
    border-color: var(--text-strong);
    box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--acid);
    transform: scale(1.08);
  }
  input {
    width: 100%;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--input-bg);
    color: var(--text-strong);
    padding: 12px 14px;
    outline: none;
  }
  input:focus {
    border-color: var(--acid);
  }
  .primary-launch {
    margin-top: 4px;
    min-height: 46px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 12px 16px;
    border: 0;
    border-radius: 10px;
    background: var(--acid);
    color: var(--accent-text);
    font-family: var(--mono);
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.06em;
    white-space: nowrap;
  }
  .join-row {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 10px;
  }
  .join-row input {
    font-family: var(--mono);
    letter-spacing: 0.16em;
    text-transform: uppercase;
  }
  .secondary-btn {
    min-height: 44px;
    padding: 0 18px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text-strong);
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  .secondary-btn:disabled {
    opacity: 0.36;
    cursor: not-allowed;
  }
  .secondary-btn:hover:not(:disabled) {
    border-color: var(--acid);
  }
  .demo-row {
    margin-top: 2px;
  }
  .demo-btn {
    width: 100%;
    min-height: 40px;
    padding: 8px 14px;
    border: 1px dashed var(--line);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text);
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.06em;
    white-space: nowrap;
  }
  .demo-btn:hover {
    border-color: var(--acid);
    color: var(--acid);
  }
  .status-line {
    margin: auto 0 0;
    padding-top: 16px;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--muted);
  }
  .fleet-panel {
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .schematic-card {
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
    padding: 12px 14px;
  }
  .schematic-head {
    display: flex;
    justify-content: space-between;
    font-family: var(--mono);
    font-size: 10px;
    color: var(--muted);
    margin-bottom: 8px;
  }
  .home-schematic {
    width: 100%;
    height: auto;
    display: block;
  }
  .public-browser {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-height: 180px;
  }
  .manifest-title {
    display: flex;
    justify-content: space-between;
    font-family: var(--mono);
    font-size: 10px;
    color: var(--muted);
    margin-bottom: 10px;
    font-variant-numeric: tabular-nums;
  }
  .rooms-scroll {
    display: grid;
    gap: 8px;
    align-content: start;
  }
  .public-room {
    width: 100%;
    min-height: 48px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 14px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text-strong);
    text-align: left;
  }
  .public-room:hover:not(:disabled) {
    border-color: var(--acid);
  }
  .public-room:disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }
  .room-info {
    display: grid;
    gap: 2px;
  }
  .room-info strong {
    font-size: 13px;
  }
  .room-info span {
    font-family: var(--mono);
    font-size: 10px;
    color: var(--muted);
  }
  .room-cap {
    display: flex;
    align-items: center;
    gap: 12px;
    font-family: var(--mono);
    font-variant-numeric: tabular-nums;
  }
  .room-cap strong {
    font-size: 12px;
    color: var(--text-strong);
  }
  .room-cap span {
    font-size: 10px;
    color: var(--acid);
    white-space: nowrap;
  }
  .empty-rooms {
    margin: 0;
    padding: 18px 14px;
    border: 1px dashed var(--line);
    border-radius: 10px;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
  @media (max-width: 860px) {
    .home-grid {
      grid-template-columns: 1fr;
    }
    .launch-panel,
    .fleet-panel {
      padding: 22px 20px;
    }
    .nav-title,
    .nav-sep {
      display: none;
    }
  }
</style>
