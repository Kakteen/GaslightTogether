<script lang="ts">
  import { PLAYER_COLORS } from '../game/defaults';
  import type { ChatChannel, GameSettings } from '../game/types';
  import { buildInviteUrl } from '../net/invite';
  import type { TransportMode } from '../net/lobby';
  import type { LobbyPlayer } from '../net/protocol';
  import CrewAvatar from './CrewAvatar.svelte';
  import PingIndicator from './PingIndicator.svelte';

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
    gameSettings = $bindable(),
    privateRoom = $bindable(false),
    demoRoleChoice = $bindable<'random' | 'crew' | 'impostor'>('random'),
    chat,
    chatDraft = $bindable(''),
    status,
    isFullscreen,
    rttMs = null,
    transportMode = 'connecting',
    onCopyInvite,
    onShareInvite,
    onChooseColor,
    onSync,
    onKick,
    onStartGame,
    onToggleReady,
    onSendChat,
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
    status: string;
    isFullscreen: boolean;
    rttMs?: number | null;
    transportMode?: TransportMode;
    onCopyInvite: () => void;
    onShareInvite: () => void;
    onChooseColor: (swatch: string) => void;
    onSync: () => void;
    onKick: (playerId: string) => void;
    onStartGame: () => void;
    onToggleReady: () => void;
    onSendChat: (event: SubmitEvent) => void;
    onOpenSettings: () => void;
    onOpenNetwork?: () => void;
    onToggleFullscreen: () => void;
    onExit: () => void;
  } = $props();

  let lobbyChatEl: HTMLDivElement | undefined = $state();
  const myLobbyPlayer = $derived(players.find((player) => player.id === me));

  $effect(() => {
    void chat.length;
    if (lobbyChatEl) lobbyChatEl.scrollTop = lobbyChatEl.scrollHeight;
  });
</script>

<section class="lobby-shell">
  <header class="lobby-head">
    <div class="head-meta">
      <span class="eyebrow">{demoMode ? 'LOCAL PRACTICE SANDBOX' : 'DROPSHIP CREW MANIFEST'}</span>
      <div class="head-title-row">
        <h2>{demoMode ? 'Solo' : 'Room'} <em>{code}</em></h2>
        {#if !demoMode}
          <div class="invite-actions">
            <button
              class="invite-btn"
              title={buildInviteUrl(code)}
              onclick={onCopyInvite}
            >
              COPY INVITE · {code}
            </button>
            <button
              class="invite-btn share-btn"
              title={`Share ${buildInviteUrl(code)}`}
              onclick={onShareInvite}
            >
              SHARE INVITE ↗
            </button>
          </div>
        {/if}
      </div>
    </div>
    <div class="head-actions">
      <PingIndicator
        {rttMs}
        {transportMode}
        {demoMode}
        {isHost}
        peerCount={players.length}
        onClick={() => (onOpenNetwork ? onOpenNetwork() : onOpenSettings())}
      />
      <button class="nav-btn" onclick={onToggleFullscreen}>
        {isFullscreen ? 'EXIT FULLSCREEN' : 'FULLSCREEN'}
      </button>
      <button class="nav-btn" onclick={onOpenSettings}>SETTINGS</button>
      <button class="leave-btn" onclick={onExit}>LEAVE ROOM</button>
    </div>
  </header>

  {#if demoMode}
    <div class="demo-banner">
      <span>Solo bots simulate tasks, meetings, votes, and sabotage locally.</span>
      <div class="demo-role-toggle" role="group" aria-label="Demo role selection">
        <button class:active={demoRoleChoice === 'random'} onclick={() => (demoRoleChoice = 'random')}>
          RANDOM
        </button>
        <button class:active={demoRoleChoice === 'crew'} onclick={() => (demoRoleChoice = 'crew')}>
          CREWMATE
        </button>
        <button
          class:active={demoRoleChoice === 'impostor'}
          onclick={() => (demoRoleChoice = 'impostor')}
        >
          IMPOSTOR
        </button>
      </div>
    </div>
  {/if}

  <div class="lobby-grid">
    <div class="lobby-left">
      <div class="subcard">
        <div class="subcard-head">
          <span>CREW ON DECK</span>
          <span>{players.length} / {gameSettings.maxPlayers}</span>
        </div>
        <div class="roster">
          {#each players as player (player.id)}
            <div class="player-row">
              <CrewAvatar color={player.color} alive={true} size={26} />
              <div class="player-meta">
                <strong>{player.name}{player.id === me ? ' (You)' : ''}</strong>
                <span>
                  {player.host ? 'HOST' : 'CREW'} ·
                  <b class:is-ready={player.ready}>{player.ready ? 'READY' : 'STANDBY'}</b>
                </span>
              </div>
              {#if isHost && player.id !== me}
                <button
                  class="kick-button"
                  aria-label={`Remove ${player.name}`}
                  onclick={() => onKick(player.id)}
                >
                  ×
                </button>
              {/if}
            </div>
          {/each}
          {#each Array.from({ length: Math.max(0, 4 - players.length) }, (_, index) => index) as slot (slot)}
            <div class="player-row empty">
              <CrewAvatar color="#334155" alive={true} size={26} />
              <div class="player-meta">
                <strong>Awaiting crewmate…</strong>
                <span>OPEN SLOT</span>
              </div>
            </div>
          {/each}
        </div>
      </div>

      <div class="subcard">
        <div class="subcard-head">
          <span>SUIT LOCKER</span>
          <span>CLAIMED COLORS LOCKED</span>
        </div>
        <div class="colors" aria-label="Choose suit color in lobby">
          {#each PLAYER_COLORS as swatch (swatch)}
            {@const owner = players.find((player) => player.color === swatch)}
            {@const isMine = owner?.id === me}
            {@const isTaken = Boolean(owner && owner.id !== me)}
            <button
              class="color-swatch"
              class:selected={isMine}
              class:taken={isTaken}
              disabled={isTaken}
              style={`--swatch:${swatch}`}
              title={isTaken ? `Used by ${owner?.name}` : isMine ? 'Your suit color' : 'Select suit color'}
              aria-label={isTaken
                ? `Color ${swatch} used by ${owner?.name}`
                : `Select suit color ${swatch}`}
              onclick={() => onChooseColor(swatch)}
            >
              {#if isMine}
                <span class="swatch-mark">✓</span>
              {:else if isTaken}
                <span class="swatch-mark">✕</span>
              {/if}
            </button>
          {/each}
        </div>
      </div>
    </div>

    <div class="lobby-right">
      <div class="subcard launch-card">
        <div class="subcard-head">
          <span>{isHost ? 'LAUNCH CONTROL' : 'MISSION STATUS'}</span>
          <span>{players.length >= 4 ? 'READY TO LAUNCH' : 'MIN 4 CREW'}</span>
        </div>
        <p class="launch-desc">
          {isHost
            ? 'Configure rules below and launch once at least four crewmates have boarded.'
            : 'Standing by for the host to launch the mission.'}
        </p>
        <button class="primary-launch" disabled={!isHost || players.length < 4} onclick={onStartGame}>
          <span>{isHost ? (players.length < 4 ? 'NEED 4 CREWMATES' : 'LAUNCH MISSION') : 'STANDING BY'}</span>
          <span>↗</span>
        </button>
        {#if !isHost}
          <button
            class="ready-btn"
            class:active-ready={myLobbyPlayer?.ready}
            onclick={onToggleReady}
          >
            {myLobbyPlayer?.ready ? 'READY ✓ (CLICK TO UNREADY)' : 'MARK READY'}
          </button>
        {/if}
      </div>

      <div class="subcard chatbox">
        <div class="subcard-head">
          <span>CREW COMMS</span>
          <span>LOBBY CHANNEL</span>
        </div>
        <div class="chat-log" bind:this={lobbyChatEl}>
          {#each chat as line, index (`lobby-${line.id}-${line.at}-${index}`)}
            <p>
              <b class="chat-author" style={`color:${line.color}`}>{line.name}:</b>
              {line.text}
            </p>
          {:else}
            <p class="muted">Channel open. Coordinate rules or greet your crew.</p>
          {/each}
        </div>
        <form onsubmit={onSendChat}>
          <input bind:value={chatDraft} maxlength="240" placeholder="Transmit message…" />
          <button type="submit" aria-label="Send message">SEND</button>
        </form>
      </div>

      <details class="subcard settings-panel">
        <summary>MISSION PARAMETERS · {isHost ? 'HOST EDITABLE' : 'READ ONLY'}</summary>
        <div class="settings-grid">
          <label>
            MAX CREW
            <select bind:value={gameSettings.maxPlayers} disabled={!isHost} onchange={onSync}>
              {#each [4, 5, 6, 7, 8, 9, 10] as n (n)}<option value={n}>{n}</option>{/each}
            </select>
          </label>
          <label>
            IMPOSTORS
            <select bind:value={gameSettings.impostors} disabled={!isHost} onchange={onSync}>
              {#each [1, 2, 3] as n (n)}<option value={n}>{n}</option>{/each}
            </select>
          </label>
          <label>
            KILL COOLDOWN
            <select bind:value={gameSettings.killCooldown} disabled={!isHost} onchange={onSync}>
              {#each [15, 20, 24, 30, 40] as n (n)}<option value={n}>{n}s</option>{/each}
            </select>
          </label>
          <label>
            VENT DURATION
            <select bind:value={gameSettings.ventSeconds} disabled={!isHost} onchange={onSync}>
              {#each [10, 15, 20, 30, 45] as n (n)}<option value={n}>{n}s</option>{/each}
            </select>
          </label>
          <label>
            SPEED
            <select bind:value={gameSettings.speed} disabled={!isHost} onchange={onSync}>
              {#each [120, 150, 165, 185, 210] as n (n)}<option value={n}>{n}</option>{/each}
            </select>
          </label>
          <label>
            VISION
            <select bind:value={gameSettings.vision} disabled={!isHost} onchange={onSync}>
              {#each [160, 210, 240, 300, 340] as n (n)}<option value={n}>{n}</option>{/each}
            </select>
          </label>
          <label>
            TASKS EACH
            <select bind:value={gameSettings.taskCount} disabled={!isHost} onchange={onSync}>
              {#each [3, 4, 5, 6, 7] as n (n)}<option value={n}>{n}</option>{/each}
            </select>
          </label>
          <label>
            DISCUSSION
            <select bind:value={gameSettings.discussionSeconds} disabled={!isHost} onchange={onSync}>
              {#each [15, 30, 45, 60] as n (n)}<option value={n}>{n}s</option>{/each}
            </select>
          </label>
          <label>
            VOTING
            <select bind:value={gameSettings.votingSeconds} disabled={!isHost} onchange={onSync}>
              {#each [20, 30, 45, 60] as n (n)}<option value={n}>{n}s</option>{/each}
            </select>
          </label>
          <label class="toggle">
            <input type="checkbox" bind:checked={privateRoom} disabled={!isHost} onchange={onSync} />
            PRIVATE ROOM
          </label>
          <label class="toggle">
            <input
              type="checkbox"
              bind:checked={gameSettings.visionSabotage}
              disabled={!isHost}
              onchange={onSync}
            />
            LIGHTS SABOTAGE
          </label>
        </div>
      </details>
    </div>
  </div>

  <p class="status-line">{status}</p>
</section>

<style>
  .lobby-shell {
    position: relative;
    z-index: 1;
    width: min(100%, 1060px);
    padding: 24px 26px;
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--panel);
    backdrop-filter: blur(16px);
    box-shadow: 0 24px 80px rgba(3, 6, 8, 0.35);
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .lobby-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 14px;
    flex-wrap: wrap;
    border-bottom: 1px solid var(--line);
    padding-bottom: 14px;
  }
  .eyebrow {
    display: block;
    font-family: var(--mono);
    font-size: 10px;
    letter-spacing: 0.08em;
    color: var(--acid);
    margin-bottom: 4px;
  }
  .head-title-row {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }
  h2 {
    margin: 0;
    font-family: var(--display);
    font-size: 28px;
    letter-spacing: -0.03em;
    color: var(--text-strong);
  }
  h2 em {
    font-style: normal;
    color: var(--acid);
  }
  .invite-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .invite-btn,
  .nav-btn,
  .leave-btn {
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
    white-space: nowrap;
  }
  .share-btn {
    border-color: color-mix(in srgb, var(--acid) 45%, var(--line));
    color: var(--acid);
  }
  .invite-btn:hover,
  .nav-btn:hover {
    border-color: var(--acid);
    color: var(--acid);
  }
  .leave-btn:hover {
    border-color: var(--coral);
    color: var(--coral);
  }
  .head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .demo-banner {
    padding: 10px 14px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    font-size: 13px;
  }
  .demo-role-toggle {
    display: flex;
    gap: 4px;
    background: var(--input-bg);
    padding: 4px;
    border-radius: 8px;
    border: 1px solid var(--line);
  }
  .demo-role-toggle button {
    min-height: 30px;
    padding: 4px 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
  }
  .demo-role-toggle button.active {
    background: var(--acid);
    color: var(--accent-text);
  }
  .lobby-grid {
    display: grid;
    grid-template-columns: 1.08fr 0.92fr;
    gap: 16px;
    align-items: start;
  }
  .lobby-left,
  .lobby-right {
    display: grid;
    gap: 14px;
  }
  .subcard {
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
    padding: 14px 16px;
  }
  .subcard-head {
    display: flex;
    justify-content: space-between;
    font-family: var(--mono);
    font-size: 10px;
    color: var(--muted);
    letter-spacing: 0.06em;
    margin-bottom: 12px;
    font-variant-numeric: tabular-nums;
  }
  .roster {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .player-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface-alt);
    min-width: 0;
  }
  .player-row.empty {
    border-style: dashed;
    background: transparent;
    opacity: 0.55;
  }
  .player-meta {
    min-width: 0;
    flex: 1;
    display: grid;
    gap: 2px;
  }
  .player-meta strong {
    font-size: 13px;
    color: var(--text-strong);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .player-meta span {
    font-family: var(--mono);
    font-size: 9px;
    color: var(--muted);
  }
  .player-meta b.is-ready {
    color: var(--mint);
  }
  .kick-button {
    min-width: 28px;
    min-height: 28px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--input-bg);
    color: var(--coral);
    font-size: 15px;
  }
  .colors {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(42px, 1fr));
    gap: 10px;
  }
  .color-swatch {
    height: 42px;
    border-radius: 10px;
    border: 2px solid var(--line);
    background: var(--swatch);
    display: grid;
    place-items: center;
    padding: 0;
  }
  .color-swatch.selected {
    border-color: var(--text-strong);
    box-shadow: 0 0 0 2px var(--acid);
  }
  .color-swatch.taken {
    opacity: 0.34;
    cursor: not-allowed;
  }
  .swatch-mark {
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
    color: #0b1012;
    background: rgba(255, 255, 255, 0.88);
    padding: 2px 5px;
    border-radius: 4px;
    line-height: 1;
  }
  .launch-desc {
    margin: 0 0 14px;
    font-size: 13px;
    color: var(--muted);
    line-height: 1.45;
  }
  .primary-launch {
    width: 100%;
    min-height: 44px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 12px 16px;
    border: 0;
    border-radius: 10px;
    background: var(--acid);
    color: var(--accent-text);
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    white-space: nowrap;
  }
  .primary-launch:disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }
  .ready-btn {
    width: 100%;
    min-height: 40px;
    margin-top: 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface-alt);
    color: var(--text-strong);
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.06em;
  }
  .ready-btn.active-ready {
    border-color: var(--mint);
    color: var(--mint);
  }
  .chat-log {
    height: 132px;
    overflow-y: auto;
    font-size: 12px;
    line-height: 1.45;
    color: var(--text);
  }
  .chat-log p {
    margin: 5px 0;
    word-break: break-word;
  }
  .chat-author {
    font-weight: 600;
    margin-right: 6px;
  }
  .chat-log .muted {
    color: var(--muted);
  }
  .chatbox form {
    display: flex;
    gap: 8px;
    border-top: 1px solid var(--line);
    padding-top: 10px;
    margin-top: 10px;
  }
  .chatbox input {
    min-width: 0;
    flex: 1;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--input-bg);
    color: var(--text-strong);
    padding: 9px 12px;
    font-size: 12px;
  }
  .chatbox form button {
    min-height: 38px;
    padding: 0 14px;
    border: 0;
    border-radius: 8px;
    background: var(--acid);
    color: var(--accent-text);
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 700;
  }
  .settings-panel {
    padding: 0;
  }
  .settings-panel summary {
    cursor: pointer;
    padding: 13px 16px;
    color: var(--acid);
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.06em;
  }
  .settings-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
    padding: 0 16px 16px;
  }
  .settings-grid label {
    display: grid;
    gap: 4px;
    color: var(--muted);
    font-family: var(--mono);
    font-size: 9px;
  }
  .settings-grid select {
    width: 100%;
    background: var(--input-bg);
    border: 1px solid var(--line);
    border-radius: 6px;
    color: var(--text-strong);
    padding: 7px 8px;
    font-family: var(--mono);
    font-size: 11px;
  }
  .settings-grid .toggle {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .settings-grid input {
    accent-color: var(--acid);
  }
  .status-line {
    margin: 0;
    font-family: var(--mono);
    font-size: 10px;
    color: var(--muted);
  }
  @media (max-width: 820px) {
    .lobby-shell {
      padding: 18px 16px;
    }
    .lobby-grid,
    .roster {
      grid-template-columns: 1fr;
    }
    .settings-grid {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
