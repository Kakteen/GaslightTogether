<script lang="ts">
  import { getCosmicube, type ProgressionState } from '../game/cosmicubes';
  import { PLAYER_COLORS } from '../game/defaults';
  import { MAP_OPTIONS, MAPS } from '../game/map';
  import type { CosmeticLoadout, MapId } from '../game/types';
  import { CLIENT_VERSION } from '../net/config';
  import type { PublicListing } from '../net/discovery';
  import { extractInviteCode } from '../net/invite';
  import CrewAvatar from './CrewAvatar.svelte';
  import NameplateBadge from './NameplateBadge.svelte';
  import type { CareerStats } from './profile';

  let {
    name = $bindable('Pilot'),
    codeInput = $bindable(''),
    color = PLAYER_COLORS[0]!,
    cosmetics,
    progression,
    careerStats,
    status,
    publicLobbies,
    isFullscreen,
    selectedMapId = 'skeld',
    onChooseColor,
    onConnect,
    onStartDemo,
    onSelectMap,
    onOpenCustomize,
    onOpenCosmicubes,
    onOpenSettings,
    onOpenNetwork,
    onToggleFullscreen,
  }: {
    name: string;
    codeInput: string;
    color: string;
    cosmetics: CosmeticLoadout;
    progression: ProgressionState;
    careerStats: CareerStats;
    status: string;
    publicLobbies: PublicListing[];
    isFullscreen: boolean;
    selectedMapId?: MapId;
    onChooseColor: (swatch: string) => void;
    onConnect: (host: boolean, requested?: string) => void;
    onStartDemo: () => void;
    onSelectMap?: (mapId: MapId) => void;
    onOpenCustomize: () => void;
    onOpenCosmicubes: () => void;
    onOpenSettings: () => void;
    onOpenNetwork?: () => void;
    onToggleFullscreen: () => void;
  } = $props();

  let previewMapId = $derived<MapId>(selectedMapId);
  let showSchematicOverlay = $state(true);

  const previewMap = $derived(MAPS[previewMapId]);
  const previewOption = $derived(
    MAP_OPTIONS.find((opt) => opt.id === previewMapId) ?? MAP_OPTIONS[0]!,
  );
  const activeCube = $derived(getCosmicube(progression.activeCubeId));
  const activePods = $derived(
    activeCube ? (progression.podsByCube[activeCube.id] ?? 0) : 0,
  );
  const totalWins = $derived(careerStats.crewWins + careerStats.impostorWins);

  function handleCodeInput(event: Event) {
    const raw = (event.currentTarget as HTMLInputElement).value;
    const extracted = raw.length > 5 ? extractInviteCode(raw) : '';
    codeInput = extracted || raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  }

  function handleJoinSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (codeInput.trim().length === 5) {
      onConnect(false, codeInput);
    }
  }
</script>

<div class="home-shell">
  <header class="top-nav">
    <div class="nav-brand">
      <a
        class="nav-back"
        href="https://kakteen.github.io/Kakteen-Lobby/"
        rel="noopener noreferrer"
      >
        ← Kakteen Lobby
      </a>
      <span class="nav-sep" aria-hidden="true">/</span>
      <span class="nav-meta">4 Maps · Dropship Lobby · Cosmicubes</span>
    </div>

    <div class="nav-actions">
      <div class="wallet-strip" title="Currency earned from matches">
        <span class="wallet-item"><i class="bean-pip"></i> {progression.beans}</span>
        {#if activeCube}
          <span class="wallet-item"><i class="pod-pip" style={`--accent:${activeCube.accent}`}></i> {activePods}</span>
        {/if}
      </div>
      <button type="button" class="nav-btn accent-btn" onclick={onOpenCustomize}>
        Wardrobe
      </button>
      <button type="button" class="nav-btn" onclick={onOpenCosmicubes}>
        Cosmicubes
      </button>
      {#if onOpenNetwork}
        <button type="button" class="nav-btn" onclick={onOpenNetwork}>
          Network &amp; TURN
        </button>
      {/if}
      <button type="button" class="nav-btn" onclick={onToggleFullscreen}>
        {isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
      </button>
      <button type="button" class="nav-btn" onclick={onOpenSettings}>
        Settings
      </button>
    </div>
  </header>

  <div class="home-grid">
    <section class="launch-panel">
      <div class="hero-copy">
        <p class="eyebrow">Peer-to-peer social deduction</p>
        <h1>Gaslight <em>Together</em></h1>
        <p class="intro">
          Board the Dropship, unlock Cosmicubes, and play across The Skeld, MIRA HQ, Polus, and The Airship.
        </p>
      </div>

      <div class="mascot-card">
        <div class="mascot-stage" style={`--suit:${color}`}>
          <CrewAvatar {color} {cosmetics} alive={true} size={64} />
        </div>
        <div class="mascot-details">
          <NameplateBadge
            name={name || 'Pilot'}
            {color}
            {cosmetics}
            subtitle={activeCube ? activeCube.name : 'No active Cosmicube'}
            size={24}
          />
          <div class="identity-row">
            <input
              id="pilot-name"
              maxlength="18"
              bind:value={name}
              aria-label="Callsign"
              placeholder="Enter callsign"
            />
            <button type="button" class="mini-custom-btn" onclick={onOpenCustomize}>
              Customize
            </button>
          </div>
        </div>
      </div>

      <div class="swatch-section">
        <span class="field-label">Suit color</span>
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
      </div>

      <div class="action-stack">
        <button type="button" class="primary-launch" onclick={() => onConnect(true)}>
          <span>Host Game · Launch Dropship</span>
          <span aria-hidden="true">→</span>
        </button>

        <form class="join-row" onsubmit={handleJoinSubmit}>
          <input
            value={codeInput}
            placeholder="Room code or invite link"
            aria-label="Room code or invite link"
            oninput={handleCodeInput}
          />
          <button
            type="submit"
            class="secondary-btn"
            disabled={codeInput.trim().length !== 5}
          >
            Join Room
          </button>
        </form>

        <button type="button" class="demo-btn" onclick={onStartDemo}>
          Practice Solo in Dropship (with Bots)
        </button>
      </div>

      <div class="career-strip" aria-label="Career record">
        <span><strong>{careerStats.matchesPlayed}</strong> Matches</span>
        <span aria-hidden="true">·</span>
        <span><strong>{totalWins}</strong> Wins</span>
        <span aria-hidden="true">·</span>
        <span><strong>{careerStats.tasksCompleted}</strong> Tasks</span>
        <span aria-hidden="true">·</span>
        <span><strong>{careerStats.gamesSurvived}</strong> Survived</span>
      </div>

      <p class="status-line" role="status">{status}</p>
    </section>

    <aside class="fleet-panel">
      <div class="panel-section">
        <div class="section-head">
          <h2>Arenas · {previewOption.name}</h2>
          <div class="head-right">
            <button
              type="button"
              class="schematic-toggle"
              aria-pressed={showSchematicOverlay}
              onclick={() => (showSchematicOverlay = !showSchematicOverlay)}
            >
              {showSchematicOverlay ? 'Hide Tasks & Vents' : 'Show Tasks & Vents'}
            </button>
            <span class="version-tag">v{CLIENT_VERSION}</span>
          </div>
        </div>

        <div class="map-tabs" role="tablist" aria-label="Preview playable maps">
          {#each MAP_OPTIONS as opt (opt.id)}
            <button
              type="button"
              role="tab"
              aria-selected={previewMapId === opt.id}
              class="map-tab"
              class:selected={previewMapId === opt.id}
              style={`--accent:${opt.accent}`}
              onclick={() => {
                previewMapId = opt.id;
                onSelectMap?.(opt.id);
              }}
            >
              {opt.name}
            </button>
          {/each}
        </div>

        <div class="schematic-frame">
          <svg
            class="home-schematic"
            viewBox={`0 0 ${previewMap.width} ${previewMap.height}`}
            aria-hidden="true"
          >
            {#if previewMap.hullPolygon}
              <polygon
                points={previewMap.hullPolygon.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                fill="var(--surface-alt)"
                stroke="var(--line)"
                stroke-width="0.48"
                stroke-linejoin="round"
              />
            {/if}
            {#each previewMap.walkable as rect, i (`hw-${i}`)}
              <rect
                x={rect.x}
                y={rect.y}
                width={rect.w}
                height={rect.h}
                fill="var(--input-bg)"
                fill-opacity="0.48"
              />
            {/each}
            {#each previewMap.rooms as room (room.id)}
              <rect
                x={room.x}
                y={room.y}
                width={room.w}
                height={room.h}
                fill={room.accent ?? 'var(--acid)'}
                fill-opacity="0.16"
                stroke={room.accent ?? 'var(--acid)'}
                stroke-opacity="0.48"
                stroke-width="0.22"
                rx="0.3"
              />
              <text
                x={room.x + room.w / 2}
                y={room.y + room.h / 2 + 0.3}
                text-anchor="middle"
                font-size="0.98"
                font-family="Plus Jakarta Sans, sans-serif"
                font-weight="700"
                fill="var(--text-strong)"
                fill-opacity="0.82"
              >
                {room.name}
              </text>
            {/each}
            {#each previewMap.obstacles ?? [] as obs (obs.id)}
              {#if obs.shape === 'circle'}
                <circle
                  cx={obs.x}
                  cy={obs.y}
                  r={obs.r ?? 0.7}
                  fill={obs.kind === 'o2-tree' ? '#16a34a' : obs.kind === 'emergency-table' ? '#64748b' : '#475569'}
                  fill-opacity="0.58"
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
                  fill-opacity={obs.kind === 'lava-pit' ? '0.68' : '0.52'}
                  stroke="#0b1014"
                  stroke-width="0.14"
                />
              {/if}
            {/each}
            {#if showSchematicOverlay}
              {#each previewMap.vents as vent (vent.id)}
                <rect
                  x={vent.x - 0.5}
                  y={vent.y - 0.35}
                  width="1.0"
                  height="0.7"
                  rx="0.15"
                  fill="#a78bfa"
                  fill-opacity="0.88"
                />
              {/each}
              {#each previewMap.tasks as task (task.id)}
                <circle
                  cx={task.x}
                  cy={task.y}
                  r="0.48"
                  fill="#facc15"
                  stroke="#0b1014"
                  stroke-width="0.15"
                />
              {/each}
              <circle
                cx={previewMap.emergencyButton.x}
                cy={previewMap.emergencyButton.y}
                r="0.72"
                fill="#ef4444"
                stroke="#fef2f2"
                stroke-width="0.18"
              />
            {/if}
          </svg>
          <div class="map-caption-row">
            <p class="map-caption">{previewOption.roomCount} rooms · {previewMap.tasks.length} tasks · {previewMap.vents.length} vents</p>
            <p class="map-sub">{previewOption.subtitle}</p>
          </div>
        </div>
      </div>

      <div class="panel-divider"></div>

      <div class="panel-section public-browser">
        <div class="section-head">
          <h2>Open Public Rooms</h2>
          <span class="online-count">{publicLobbies.length} online</span>
        </div>
        <div class="rooms-scroll">
          {#each publicLobbies as listing (listing.code)}
            <button
              type="button"
              class="public-room"
              onclick={() => onConnect(false, listing.code)}
              disabled={listing.inGame || listing.players >= listing.maxPlayers}
            >
              <div class="room-info">
                <strong>{listing.name}</strong>
                <span>
                  <b class="code-mono">{listing.code}</b> · {listing.version === CLIENT_VERSION
                    ? listing.inGame
                      ? 'In match'
                      : 'Open lobby'
                    : 'Version mismatch'}
                </span>
              </div>
              <div class="room-cap">
                <strong>{listing.players}/{listing.maxPlayers}</strong>
                <span>Join →</span>
              </div>
            </button>
          {:else}
            <p class="empty-rooms">
              No public rooms broadcasting right now. Host a Dropship or practice solo to play immediately.
            </p>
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
    padding: 8px 10px 8px 14px;
    border: 1px solid var(--line);
    border-radius: 13px;
    background: var(--panel);
    backdrop-filter: blur(12px);
  }
  .nav-brand {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .nav-back {
    display: inline-flex;
    align-items: center;
    min-height: 36px;
    padding: 0 10px;
    border-radius: 8px;
    color: var(--text-strong);
    font-size: 13px;
    font-weight: 600;
    text-decoration: none;
    white-space: nowrap;
  }
  .nav-back:hover {
    background: var(--surface);
    color: var(--acid);
  }
  .nav-sep {
    color: var(--line);
  }
  .nav-meta {
    font-size: 13px;
    color: var(--muted);
    white-space: nowrap;
  }
  .nav-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .wallet-strip {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    min-height: 36px;
    padding: 0 11px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--input-bg);
    font-family: var(--mono);
    font-size: 12px;
    font-weight: 700;
    color: var(--text-strong);
  }
  .wallet-item {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .bean-pip {
    width: 8px;
    height: 10px;
    border-radius: 50%;
    background: #fbbf24;
    border: 1px solid #0b1014;
  }
  .pod-pip {
    width: 9px;
    height: 9px;
    border-radius: 2px;
    background: var(--accent, var(--acid));
    border: 1px solid #0b1014;
  }
  .nav-btn {
    min-height: 36px;
    padding: 0 13px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--surface);
    color: var(--text-strong);
    font-size: 12.5px;
    font-weight: 600;
    white-space: nowrap;
  }
  .nav-btn.accent-btn {
    border-color: color-mix(in srgb, var(--acid) 50%, var(--line));
    color: var(--acid);
  }
  .nav-btn:hover {
    border-color: var(--acid);
    color: var(--acid);
    background: var(--surface-alt);
  }
  .home-grid {
    display: grid;
    grid-template-columns: 1.04fr 0.96fr;
    gap: 18px;
    align-items: stretch;
  }
  .launch-panel,
  .fleet-panel {
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--panel);
    backdrop-filter: blur(16px);
    padding: 26px 28px;
    box-shadow: 0 24px 80px rgba(3, 6, 8, 0.34);
  }
  .launch-panel {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .eyebrow {
    margin: 0 0 6px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--acid);
  }
  h1 {
    margin: 0;
    font-family: var(--display);
    font-size: clamp(2.35rem, 4.2vw, 3.1rem);
    font-weight: 800;
    line-height: 0.98;
    letter-spacing: -0.04em;
    color: var(--text-strong);
    text-wrap: balance;
  }
  h1 em {
    font-style: normal;
    color: var(--acid);
  }
  .intro {
    margin: 10px 0 0;
    color: var(--muted);
    font-size: 14px;
    line-height: 1.5;
    max-width: 48ch;
  }
  .mascot-card {
    display: flex;
    align-items: stretch;
    gap: 14px;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 13px;
    background: var(--surface);
  }
  .mascot-stage {
    width: 84px;
    border-radius: 11px;
    border: 1px solid var(--line);
    background: radial-gradient(circle at 50% 62%, color-mix(in srgb, var(--suit) 24%, #101d2b) 0%, #070d14 82%);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }
  .mascot-details {
    flex: 1;
    min-width: 0;
    display: grid;
    gap: 9px;
  }
  .identity-row {
    display: flex;
    gap: 8px;
  }
  .identity-row input {
    flex: 1;
    min-width: 0;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--input-bg);
    color: var(--text-strong);
    padding: 8px 11px;
    font-size: 13.5px;
    font-weight: 600;
    outline: none;
  }
  .identity-row input:focus,
  .join-row input:focus {
    border-color: var(--acid);
  }
  .mini-custom-btn {
    min-height: 38px;
    padding: 0 12px;
    border: 1px solid color-mix(in srgb, var(--acid) 45%, var(--line));
    border-radius: 9px;
    background: var(--surface-alt);
    color: var(--acid);
    font-size: 12.5px;
    font-weight: 700;
    white-space: nowrap;
  }
  .field-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
  }
  .swatch-section {
    display: grid;
    gap: 8px;
  }
  .home-swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .home-swatch {
    width: 26px;
    height: 26px;
    padding: 0;
    border: 2px solid rgba(255, 255, 255, 0.16);
    border-radius: 999px;
    background: var(--swatch);
    transition: transform 0.12s ease, border-color 0.12s ease;
  }
  .home-swatch:hover {
    transform: scale(1.1);
    border-color: var(--text-strong);
  }
  .home-swatch.selected {
    border-color: var(--text-strong);
    box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--acid);
    transform: scale(1.06);
  }
  .action-stack {
    display: grid;
    gap: 10px;
  }
  .primary-launch {
    min-height: 48px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0 18px;
    border: 0;
    border-radius: 11px;
    background: var(--acid);
    color: var(--accent-text);
    font-family: var(--display);
    font-size: 15px;
    font-weight: 700;
    white-space: nowrap;
    box-shadow: 0 10px 26px color-mix(in srgb, var(--acid) 22%, transparent);
  }
  .primary-launch:hover {
    filter: brightness(1.05);
  }
  .join-row {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 10px;
  }
  .join-row input {
    width: 100%;
    min-width: 0;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--input-bg);
    color: var(--text-strong);
    padding: 11px 14px;
    font-family: var(--mono);
    font-size: 13px;
    font-weight: 600;
    letter-spacing: 0.08em;
    outline: none;
  }
  .join-row input::placeholder {
    font-family: var(--sans);
    letter-spacing: 0;
    font-weight: 500;
    color: var(--muted);
  }
  .secondary-btn {
    min-height: 44px;
    padding: 0 18px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text-strong);
    font-size: 13.5px;
    font-weight: 600;
    white-space: nowrap;
  }
  .secondary-btn:disabled {
    opacity: 0.38;
    cursor: not-allowed;
  }
  .secondary-btn:hover:not(:disabled) {
    border-color: var(--acid);
    color: var(--acid);
  }
  .demo-btn {
    width: 100%;
    min-height: 42px;
    padding: 0 14px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: transparent;
    color: var(--text);
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
  }
  .demo-btn:hover {
    border-color: var(--acid);
    background: var(--surface);
    color: var(--acid);
  }
  .career-strip {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 4px;
    font-size: 12px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .career-strip strong {
    font-family: var(--mono);
    color: var(--text-strong);
  }
  .status-line {
    margin: auto 0 0;
    padding-top: 2px;
    font-size: 12.5px;
    color: var(--muted);
  }
  .fleet-panel {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .panel-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .section-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .head-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .schematic-toggle {
    min-height: 26px;
    padding: 0 9px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--surface);
    color: var(--muted);
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  .schematic-toggle:hover,
  .schematic-toggle[aria-pressed='true'] {
    border-color: var(--acid);
    color: var(--text-strong);
  }
  .section-head h2 {
    margin: 0;
    font-family: var(--display);
    font-size: 15px;
    font-weight: 700;
    color: var(--text-strong);
  }
  .version-tag,
  .online-count {
    font-family: var(--mono);
    font-size: 11.5px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .map-tabs {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
  }
  .map-tab {
    min-height: 34px;
    padding: 0 6px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--muted);
    font-size: 11.5px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .map-tab.selected {
    border-color: var(--accent, var(--acid));
    color: var(--text-strong);
    background: var(--surface-alt);
  }
  .schematic-frame {
    padding: 10px;
    border-radius: 12px;
    background: var(--surface);
    border: 1px solid var(--line);
    display: grid;
    gap: 8px;
  }
  .home-schematic {
    width: 100%;
    max-height: 220px;
    height: auto;
    display: block;
  }
  .map-caption-row {
    display: grid;
    gap: 2px;
  }
  .map-caption {
    margin: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }
  .map-sub {
    margin: 0;
    font-size: 11.5px;
    color: var(--muted);
  }
  .panel-divider {
    height: 1px;
    background: var(--line);
  }
  .public-browser {
    flex: 1;
    min-height: 150px;
  }
  .rooms-scroll {
    display: grid;
    gap: 8px;
    align-content: start;
  }
  .public-room {
    width: 100%;
    min-height: 52px;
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
    background: var(--surface-alt);
  }
  .public-room:disabled {
    opacity: 0.44;
    cursor: not-allowed;
  }
  .room-info {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .room-info strong {
    font-size: 13.5px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .room-info span {
    font-size: 12px;
    color: var(--muted);
  }
  .code-mono {
    font-family: var(--mono);
    font-size: 11.5px;
    color: var(--text);
  }
  .room-cap {
    display: flex;
    align-items: center;
    gap: 12px;
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
  }
  .room-cap strong {
    font-family: var(--mono);
    font-size: 12.5px;
    color: var(--text-strong);
  }
  .room-cap span {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--acid);
    white-space: nowrap;
  }
  .empty-rooms {
    margin: 0;
    padding: 10px 0;
    color: var(--muted);
    font-size: 13px;
    line-height: 1.5;
  }
  @media (max-width: 860px) {
    .home-grid {
      grid-template-columns: 1fr;
    }
    .launch-panel,
    .fleet-panel {
      padding: 20px 18px;
    }
    .nav-meta,
    .nav-sep {
      display: none;
    }
  }
  @media (max-width: 520px) {
    .map-tabs {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .join-row {
      grid-template-columns: 1fr;
    }
    .secondary-btn {
      width: 100%;
    }
  }
</style>
