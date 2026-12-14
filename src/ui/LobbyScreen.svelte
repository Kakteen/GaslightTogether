<script lang="ts">
  import { getMapById, MAP_OPTIONS } from '../game/map';
  import type { ChatChannel, GameSettings, MapId } from '../game/types';
  import { buildInviteUrl } from '../net/invite';
  import type { TransportMode } from '../net/lobby';
  import type { LobbyPlayer } from '../net/protocol';
  import type { CustomizeTab } from './CustomizeModal.svelte';
  import NameplateBadge from './NameplateBadge.svelte';
  import PingIndicator from './PingIndicator.svelte';
  import { playUiTone } from './sound';

  export interface LobbyChatLine {
    id: string;
    name: string;
    color: string;
    text: string;
    at: number;
    channel: ChatChannel;
  }

  let {
    code,
    demoMode,
    isHost,
    me,
    players,
    gameSettings,
    privateRoom,
    demoRoleChoice = $bindable<'random' | 'crew' | 'impostor'>('random'),
    chat,
    chatDraft = $bindable(''),
    chatOpen = $bindable(false),
    nearLaptop = false,
    status,
    isFullscreen,
    rttMs = null,
    transportMode = 'connecting',
    showDesktopHint = true,
    onCopyInvite,
    onShareInvite,
    onTogglePrivate,
    onKick,
    onStartGame,
    onToggleReady,
    onSendChat,
    onSelectMap,
    onOpenCustomize,
    onOpenCosmicubes,
    onOpenSettings,
    onOpenNetwork,
    onToggleFullscreen,
    onExit,
  }: {
    code: string;
    demoMode: boolean;
    isHost: boolean;
    me: string;
    players: LobbyPlayer[];
    gameSettings: GameSettings;
    privateRoom: boolean;
    demoRoleChoice: 'random' | 'crew' | 'impostor';
    chat: LobbyChatLine[];
    chatDraft: string;
    chatOpen?: boolean;
    nearLaptop?: boolean;
    status: string;
    isFullscreen: boolean;
    rttMs?: number | null;
    transportMode?: TransportMode;
    showDesktopHint?: boolean;
    onCopyInvite: () => void;
    onShareInvite: () => void;
    onTogglePrivate: () => void;
    onKick: (playerId: string) => void;
    onStartGame: () => void;
    onToggleReady: () => void;
    onSendChat: (event: SubmitEvent) => void;
    onSelectMap?: (mapId: MapId) => void;
    onOpenCustomize: (tab?: CustomizeTab) => void;
    onOpenCosmicubes: () => void;
    onOpenSettings: () => void;
    onOpenNetwork?: () => void;
    onToggleFullscreen: () => void;
    onExit: () => void;
  } = $props();

  let lobbyChatEl: HTMLDivElement | undefined = $state();
  let rulesExpanded = $state(true);
  let drawerTab = $state<'chat' | 'crew'>('chat');
  let copiedFeedback = $state(false);
  let copiedTimer: number | undefined;
  let lastReadChatCount = $state(0);

  const activeMap = $derived(getMapById(gameSettings.mapId));
  const myLobbyPlayer = $derived(players.find((player) => player.id === me));
  const crewNeeded = $derived(Math.max(0, 4 - players.length));
  const unreadCount = $derived(chatOpen ? 0 : Math.max(0, chat.length - lastReadChatCount));

  const QUICK_LOBBY_PHRASES = [
    'Ready up!',
    'Switch map?',
    'Start when ready',
    'Nice fit!',
  ];

  function sendQuickLobbyPhrase(phrase: string) {
    chatDraft = phrase;
    const synthetic = { preventDefault: () => {} } as SubmitEvent;
    onSendChat(synthetic);
  }

  function handleCopyClick() {
    onCopyInvite();
    copiedFeedback = true;
    if (copiedTimer !== undefined) window.clearTimeout(copiedTimer);
    copiedTimer = window.setTimeout(() => {
      copiedFeedback = false;
    }, 2000);
  }

  $effect(() => {
    if (chatOpen) {
      lastReadChatCount = chat.length;
    }
  });

  $effect(() => {
    void chat.length;
    if (lobbyChatEl) lobbyChatEl.scrollTop = lobbyChatEl.scrollHeight;
  });

  $effect(() => {
    return () => {
      if (copiedTimer !== undefined) window.clearTimeout(copiedTimer);
    };
  });
</script>

<div class="dropship-hud">
  <div class="hud-top-bar">
    <!-- Top-Left: Authentic Among Us transparent Game Rules readout + quick Map Switcher -->
    <div class="hud-top-left">
      <div class="rules-panel">
        <button
          type="button"
          class="rules-toggle"
          onclick={() => (rulesExpanded = !rulesExpanded)}
        >
          <span>{demoMode ? 'Solo Dropship' : 'Dropship'} · {activeMap.name}</span>
          <span>{rulesExpanded ? '−' : '+'}</span>
        </button>

        {#if isHost && onSelectMap}
          <div class="quick-map-grid" role="group" aria-label="Select match map">
            {#each MAP_OPTIONS as opt (opt.id)}
              {@const selected = gameSettings.mapId === opt.id}
              <button
                type="button"
                class="quick-map-btn"
                class:selected
                style={`--map-accent:${opt.accent}`}
                aria-pressed={selected}
                onclick={() => {
                  playUiTone(590, 0.05);
                  onSelectMap(opt.id);
                }}
              >
                {opt.name}
              </button>
            {/each}
          </div>
        {/if}

        {#if rulesExpanded}
          <div class="rules-list">
            <div><span>Map</span><b>{activeMap.name}</b></div>
            <div><span>Impostors</span><b>{gameSettings.impostors}</b></div>
            <div><span>Kill Cooldown</span><b>{gameSettings.killCooldown}s</b></div>
            <div><span>Player Speed</span><b>{gameSettings.speed}</b></div>
            <div><span>Crew Vision</span><b>{gameSettings.vision}</b></div>
            <div><span>Tasks</span><b>{gameSettings.taskCount}</b></div>
            <div><span>Lights Sabo</span><b>{gameSettings.visionSabotage ? 'On' : 'Off'}</b></div>
            <p class="status-note" role="status">{status}</p>
            {#if isHost}
              <button
                type="button"
                class="edit-rules-btn"
                onclick={() => onOpenCustomize('game')}
              >
                Change Map &amp; Rules
              </button>
            {/if}
          </div>
        {/if}
      </div>

      {#if demoMode}
        <div class="demo-role-card" role="group" aria-label="Solo practice role">
          <span>Role:</span>
          <button
            type="button"
            class:active={demoRoleChoice === 'random'}
            onclick={() => (demoRoleChoice = 'random')}
          >
            Random
          </button>
          <button
            type="button"
            class:active={demoRoleChoice === 'crew'}
            onclick={() => (demoRoleChoice = 'crew')}
          >
            Crew
          </button>
          <button
            type="button"
            class:active={demoRoleChoice === 'impostor'}
            onclick={() => (demoRoleChoice === 'impostor')}
          >
            Imp
          </button>
        </div>
      {/if}
    </div>

    <!-- Top-Right: Ping + Utility Dock -->
    <div class="hud-top-right">
      <PingIndicator
        {rttMs}
        {transportMode}
        {demoMode}
        {isHost}
        peerCount={players.length}
        onClick={() => (onOpenNetwork ? onOpenNetwork() : onOpenSettings())}
      />

      <button
        type="button"
        class="dock-btn map-dock-btn"
        onclick={() => onOpenCustomize('game')}
        title={isHost ? 'Change Map & Match Rules' : 'View Map & Match Rules'}
      >
        Map: {activeMap.name}
      </button>

      <button
        type="button"
        class="dock-btn"
        class:active={chatOpen}
        onclick={() => (chatOpen = !chatOpen)}
        title="Lobby Chat & Roster (C)"
      >
        <span>Chat</span>
        {#if unreadCount > 0}
          <i class="unread-badge">{unreadCount}</i>
        {/if}
      </button>

      <button
        type="button"
        class="dock-btn"
        onclick={() => onOpenCustomize('color')}
        title="Wardrobe & Suits"
      >
        Wardrobe
      </button>

      <button
        type="button"
        class="dock-btn"
        onclick={onOpenCosmicubes}
        title="Cosmicubes"
      >
        Cubes
      </button>

      <button type="button" class="dock-btn hide-sm" onclick={onToggleFullscreen}>
        {isFullscreen ? 'Exit Full' : 'Full'}
      </button>

      <button type="button" class="dock-btn" onclick={onOpenSettings}>
        Settings
      </button>

      <button type="button" class="dock-btn leave-btn" onclick={onExit}>
        Leave
      </button>
    </div>
  </div>

  <!-- Slide-in Chat & Crew Drawer -->
  {#if chatOpen}
    <aside class="lobby-drawer" aria-label="Lobby chat and crew roster">
      <div class="drawer-head">
        <div class="drawer-tabs">
          <button
            type="button"
            class:active={drawerTab === 'chat'}
            onclick={() => (drawerTab = 'chat')}
          >
            Chat ({chat.length})
          </button>
          <button
            type="button"
            class:active={drawerTab === 'crew'}
            onclick={() => (drawerTab = 'crew')}
          >
            Crew ({players.length}/{gameSettings.maxPlayers})
          </button>
        </div>
        <button type="button" class="drawer-close" onclick={() => (chatOpen = false)}>×</button>
      </div>

      {#if drawerTab === 'chat'}
        <div class="chat-log" bind:this={lobbyChatEl}>
          {#each chat as line, index (`lobby-${line.id}-${line.at}-${index}`)}
            <p>
              <b class="chat-author" style={`color:${line.color}`}>{line.name}:</b>
              {line.text}
            </p>
          {:else}
            <p class="muted">Walk around Dropship or coordinate match rules here.</p>
          {/each}
        </div>
        <div class="lobby-quick-row" role="group" aria-label="Quick lobby chat">
          {#each QUICK_LOBBY_PHRASES as phrase (phrase)}
            <button type="button" class="lobby-quick-btn" onclick={() => sendQuickLobbyPhrase(phrase)}>
              {phrase}
            </button>
          {/each}
        </div>
        <form class="chat-form" onsubmit={onSendChat}>
          <input bind:value={chatDraft} maxlength="240" placeholder="Message crew…" />
          <button type="submit">Send</button>
        </form>
      {:else}
        <div class="roster-scroll">
          {#each players as player (player.id)}
            <div class="roster-entry">
              <NameplateBadge
                name={`${player.name}${player.id === me ? ' (You)' : ''}`}
                color={player.color}
                cosmetics={player.cosmetics}
                subtitle={player.host ? 'Host' : player.ready ? 'Ready' : 'Aboard'}
                size={24}
              />
              {#if isHost && player.id !== me}
                <button
                  type="button"
                  class="kick-btn"
                  aria-label={`Remove ${player.name}`}
                  onclick={() => onKick(player.id)}
                >
                  ×
                </button>
              {/if}
            </div>
          {/each}
        </div>
      {/if}
    </aside>
  {/if}

  <!-- Bottom-Center: Iconic Dropship Code + Public/Private + Start Placard -->
  <div class="hud-bottom-center">
    <div class="dropship-placard">
      {#if !demoMode}
        <div class="code-group">
          <span class="code-label">CODE</span>
          <strong class="code-value">{code}</strong>
          <button
            type="button"
            class="mini-btn"
            class:copied={copiedFeedback}
            title={buildInviteUrl(code)}
            onclick={handleCopyClick}
          >
            {copiedFeedback ? '✓' : 'Copy'}
          </button>
          <button
            type="button"
            class="mini-btn share"
            title={`Share ${buildInviteUrl(code)}`}
            onclick={onShareInvite}
          >
            ↗
          </button>
        </div>

        <button
          type="button"
          class="visibility-btn"
          class:is-public={!privateRoom}
          disabled={!isHost}
          onclick={onTogglePrivate}
          title={isHost ? 'Toggle Public / Private room visibility' : 'Controlled by Host'}
        >
          {privateRoom ? 'Private' : 'Public'}
        </button>
      {:else}
        <div class="code-group">
          <span class="code-label">SOLO</span>
          <strong class="code-value">{activeMap.name}</strong>
        </div>
      {/if}

      <div class="crew-counter" class:ready={players.length >= 4}>
        <span>{players.length}/{gameSettings.maxPlayers}</span>
        {#if crewNeeded > 0}
          <small>Need {crewNeeded}</small>
        {/if}
      </div>

      {#if isHost}
        <button
          type="button"
          class="start-match-btn"
          disabled={players.length < 4}
          onclick={onStartGame}
        >
          START
        </button>
      {:else}
        <button
          type="button"
          class="ready-toggle-btn"
          class:is-ready={myLobbyPlayer?.ready}
          onclick={onToggleReady}
        >
          {myLobbyPlayer?.ready ? 'READY ✓' : 'READY'}
        </button>
      {/if}
    </div>
  </div>

  <!-- Bottom-Right: Customize Laptop Button -->
  <div class="hud-bottom-right">
    <button
      type="button"
      class="customize-laptop-btn"
      class:is-ready={nearLaptop}
      onclick={() => onOpenCustomize('color')}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M2 20h20" />
      </svg>
      <span>{nearLaptop ? 'Customize (E)' : 'Customize'}</span>
    </button>
  </div>

  {#if showDesktopHint}
    <div class="dropship-hint">
      WASD Move · E Customize Laptop · C Chat
    </div>
  {/if}
</div>

<style>
  .dropship-hud {
    position: absolute;
    inset: 0;
    z-index: 7;
    pointer-events: none;
  }
  .hud-top-bar {
    position: absolute;
    top: 12px;
    left: 12px;
    right: 12px;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 10px;
    pointer-events: none;
  }
  .hud-top-left,
  .hud-top-right,
  .hud-bottom-center,
  .hud-bottom-right,
  .lobby-drawer {
    pointer-events: auto;
  }
  .hud-top-left {
    display: grid;
    gap: 8px;
    width: min(252px, 100%);
    flex-shrink: 0;
  }
  .rules-panel {
    border: 1px solid var(--line);
    border-radius: 12px;
    background: color-mix(in srgb, var(--panel) 84%, transparent);
    backdrop-filter: blur(10px);
    overflow: hidden;
  }
  .rules-toggle {
    width: 100%;
    min-height: 36px;
    padding: 7px 12px;
    border: 0;
    background: transparent;
    color: var(--text-strong);
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    font-weight: 700;
  }
  .rules-toggle span:last-child {
    color: var(--acid);
    font-family: var(--mono);
  }
  .quick-map-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 5px;
    padding: 6px 10px 8px;
    border-top: 1px solid var(--line);
    background: color-mix(in srgb, var(--surface) 75%, transparent);
  }
  .quick-map-btn {
    min-height: 27px;
    padding: 0 7px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--input-bg);
    color: var(--text);
    font-size: 11px;
    font-weight: 700;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .quick-map-btn:hover {
    border-color: var(--map-accent, var(--acid));
    color: var(--text-strong);
  }
  .quick-map-btn.selected {
    border-color: var(--map-accent, var(--acid));
    background: color-mix(in srgb, var(--map-accent, var(--acid)) 20%, var(--surface));
    color: var(--text-strong);
    box-shadow: inset 0 0 0 1px var(--map-accent, var(--acid));
  }
  .rules-list {
    padding: 6px 12px 10px;
    border-top: 1px solid var(--line);
    display: grid;
    gap: 4px;
    font-size: 11.5px;
  }
  .rules-list > div {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    color: var(--muted);
  }
  .rules-list b {
    color: var(--text-strong);
    font-family: var(--mono);
    font-size: 11px;
  }
  .status-note {
    margin: 4px 0 0;
    padding-top: 5px;
    border-top: 1px solid var(--line);
    font-size: 11px;
    color: var(--acid);
    line-height: 1.35;
  }
  .edit-rules-btn {
    margin-top: 4px;
    min-height: 30px;
    padding: 0 10px;
    border: 1px solid color-mix(in srgb, var(--acid) 45%, var(--line));
    border-radius: 8px;
    background: var(--surface);
    color: var(--acid);
    font-size: 11.5px;
    font-weight: 700;
  }
  .demo-role-card {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 5px 7px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: color-mix(in srgb, var(--panel) 88%, transparent);
    backdrop-filter: blur(8px);
    font-size: 11.5px;
    color: var(--muted);
  }
  .demo-role-card span {
    padding: 0 4px;
    font-weight: 700;
  }
  .demo-role-card button {
    flex: 1;
    min-height: 26px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--text);
    font-size: 11px;
    font-weight: 700;
  }
  .demo-role-card button.active {
    background: var(--acid);
    color: var(--accent-text);
  }
  .hud-top-right {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    justify-content: flex-end;
    min-width: 0;
  }
  .dock-btn {
    position: relative;
    min-height: 36px;
    padding: 0 11px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: color-mix(in srgb, var(--panel) 90%, transparent);
    backdrop-filter: blur(8px);
    color: var(--text-strong);
    font-size: 12px;
    font-weight: 700;
    white-space: nowrap;
  }
  .dock-btn.map-dock-btn {
    border-color: color-mix(in srgb, var(--acid) 45%, var(--line));
    color: var(--acid);
  }
  .dock-btn:hover,
  .dock-btn.active {
    border-color: var(--acid);
    color: var(--acid);
  }
  .dock-btn.leave-btn:hover {
    border-color: var(--coral);
    color: var(--coral);
  }
  .unread-badge {
    position: absolute;
    top: -6px;
    right: -6px;
    min-width: 18px;
    height: 18px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--coral);
    color: #fff;
    font-style: normal;
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 800;
    display: grid;
    place-items: center;
  }
  .lobby-drawer {
    position: absolute;
    top: 58px;
    right: 12px;
    width: min(320px, calc(100vw - 24px));
    height: min(360px, calc(100vh - 170px));
    border: 1px solid var(--line);
    border-radius: 13px;
    background: color-mix(in srgb, var(--panel) 95%, transparent);
    backdrop-filter: blur(14px);
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .drawer-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 10px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
  }
  .drawer-tabs {
    display: flex;
    gap: 6px;
  }
  .drawer-tabs button {
    min-height: 30px;
    padding: 0 10px;
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: var(--muted);
    font-size: 12px;
    font-weight: 700;
  }
  .drawer-tabs button.active {
    border-color: var(--line);
    background: var(--surface-alt);
    color: var(--acid);
  }
  .drawer-close {
    min-width: 30px;
    min-height: 30px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--input-bg);
    color: var(--text-strong);
    font-size: 18px;
    line-height: 1;
  }
  .chat-log {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 10px 12px;
    font-size: 12.5px;
    line-height: 1.42;
    color: var(--text);
  }
  .chat-log p {
    margin: 5px 0;
    word-break: break-word;
  }
  .chat-author {
    margin-right: 5px;
  }
  .muted {
    color: var(--muted);
  }
  .lobby-quick-row {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    padding: 7px 10px 6px;
    border-top: 1px solid var(--line);
    background: var(--surface);
  }
  .lobby-quick-btn {
    min-height: 26px;
    padding: 0 8px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--surface-alt);
    color: var(--text);
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  .lobby-quick-btn:hover {
    border-color: var(--acid);
    color: var(--acid);
  }
  .chat-form {
    display: flex;
    gap: 6px;
    padding: 8px 10px;
    border-top: 1px solid var(--line);
    background: var(--surface);
  }
  .chat-form input {
    flex: 1;
    min-width: 0;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--input-bg);
    color: var(--text-strong);
    padding: 8px 10px;
    font-size: 12.5px;
  }
  .chat-form button {
    min-height: 34px;
    padding: 0 12px;
    border: 0;
    border-radius: 8px;
    background: var(--acid);
    color: var(--accent-text);
    font-size: 12px;
    font-weight: 700;
  }
  .roster-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 10px;
    display: grid;
    gap: 8px;
    align-content: start;
  }
  .roster-entry {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .roster-entry :global(.nameplate-card) {
    flex: 1;
  }
  .kick-btn {
    min-width: 30px;
    min-height: 30px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--input-bg);
    color: var(--coral);
    font-size: 16px;
    line-height: 1;
  }
  .hud-bottom-center {
    position: absolute;
    left: 50%;
    bottom: 14px;
    transform: translateX(-50%);
    max-width: calc(100vw - 24px);
  }
  .dropship-placard {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
    padding: 8px 12px;
    border: 2px solid color-mix(in srgb, var(--text-strong) 25%, var(--line));
    border-radius: 14px;
    background: color-mix(in srgb, var(--panel) 92%, transparent);
    backdrop-filter: blur(12px);
    box-shadow: 0 14px 40px rgba(0, 0, 0, 0.52);
  }
  .code-group {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border-radius: 9px;
    background: var(--input-bg);
    border: 1px solid var(--line);
  }
  .code-label {
    font-size: 10px;
    font-weight: 800;
    color: var(--muted);
    letter-spacing: 0.06em;
  }
  .code-value {
    font-family: var(--mono);
    font-size: 14px;
    color: var(--acid);
    letter-spacing: 0.06em;
  }
  .mini-btn {
    min-height: 26px;
    padding: 0 8px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
    color: var(--text-strong);
    font-size: 11px;
    font-weight: 700;
  }
  .mini-btn.copied {
    border-color: var(--mint);
    color: var(--mint);
  }
  .visibility-btn {
    min-height: 36px;
    padding: 0 11px;
    border: 1.5px solid var(--coral);
    border-radius: 9px;
    background: rgba(66, 20, 24, 0.72);
    color: #fecaca;
    font-size: 12px;
    font-weight: 800;
  }
  .visibility-btn.is-public {
    border-color: var(--mint);
    background: rgba(16, 62, 46, 0.72);
    color: #bbf7d0;
  }
  .visibility-btn:disabled {
    opacity: 0.78;
    cursor: default;
  }
  .crew-counter {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 8px;
    font-family: var(--mono);
    font-size: 13px;
    font-weight: 800;
    color: var(--text-strong);
  }
  .crew-counter small {
    font-family: var(--sans);
    font-size: 11px;
    color: var(--coral);
  }
  .crew-counter.ready {
    color: var(--mint);
  }
  .start-match-btn,
  .ready-toggle-btn {
    min-height: 38px;
    padding: 0 18px;
    border: 0;
    border-radius: 10px;
    background: var(--acid);
    color: var(--accent-text);
    font-family: var(--display);
    font-size: 14px;
    font-weight: 800;
    letter-spacing: 0.04em;
  }
  .start-match-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .ready-toggle-btn {
    background: var(--surface);
    color: var(--text-strong);
    border: 1.5px solid var(--line);
  }
  .ready-toggle-btn.is-ready {
    border-color: var(--mint);
    color: var(--mint);
  }
  .hud-bottom-right {
    position: absolute;
    right: 16px;
    bottom: 16px;
  }
  .customize-laptop-btn {
    width: 84px;
    height: 84px;
    border-radius: 20px;
    border: 2px solid color-mix(in srgb, var(--text-strong) 40%, var(--line));
    background: color-mix(in srgb, var(--panel) 94%, transparent);
    color: var(--text-strong);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 8px;
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.5);
  }
  .customize-laptop-btn svg {
    width: 26px;
    height: 26px;
  }
  .customize-laptop-btn span {
    font-size: 11px;
    font-weight: 700;
    text-align: center;
    line-height: 1.1;
  }
  .customize-laptop-btn.is-ready {
    border-color: var(--acid);
    color: var(--acid);
    box-shadow:
      0 10px 28px rgba(0, 0, 0, 0.55),
      0 0 0 3px color-mix(in srgb, var(--acid) 32%, transparent);
  }
  .dropship-hint {
    position: absolute;
    left: 14px;
    bottom: 14px;
    padding: 6px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: color-mix(in srgb, var(--panel) 84%, transparent);
    color: var(--muted);
    font-size: 11px;
    font-weight: 600;
  }
  @media (max-width: 820px) {
    .hud-top-bar {
      top: 8px;
      left: 8px;
      right: 8px;
      flex-direction: column;
      align-items: stretch;
      gap: 6px;
    }
    .hud-top-right {
      order: 1;
      width: 100%;
      justify-content: flex-end;
      gap: 5px;
    }
    .hud-top-left {
      order: 2;
      width: min(230px, 100%);
    }
    .dock-btn {
      min-height: 32px;
      padding: 0 9px;
      font-size: 11.5px;
    }
    .hide-sm,
    .dropship-hint {
      display: none;
    }
    .lobby-drawer {
      top: 96px;
      height: min(320px, calc(100vh - 230px));
    }
    .hud-bottom-center {
      bottom: 84px;
    }
    .customize-laptop-btn {
      width: 68px;
      height: 68px;
      border-radius: 16px;
    }
  }
</style>
