<script lang="ts">
  import { onMount } from 'svelte';
  import type { MatchRewardSummary } from '../game/cosmicubes';
  import type { LobbyPlayer, ServerMessage } from '../net/protocol';
  import CrewAvatar from './CrewAvatar.svelte';
  import { playEndSting } from './sound';

  type Snapshot = Extract<ServerMessage, { type: 'snapshot' }>;

  let {
    winner,
    ownRole = 'crew',
    message,
    mapName = 'The Skeld',
    rewardSummary = null,
    revealedRoles,
    players,
    isHost,
    previewMode = false,
    onReturn,
    onDismissPreview,
  }: {
    winner: Snapshot['winner'];
    ownRole?: 'crew' | 'impostor' | null;
    message: string;
    mapName?: string;
    rewardSummary?: MatchRewardSummary | null;
    revealedRoles: NonNullable<Snapshot['revealedRoles']>;
    players: LobbyPlayer[];
    isHost: boolean;
    previewMode?: boolean;
    onReturn: () => void;
    onDismissPreview?: () => void;
  } = $props();

  const didWin = $derived(
    ownRole ? ownRole === winner : winner === 'crew',
  );
  const impostorWinTheme = $derived(winner === 'impostor');

  const winningTeam = $derived(
    revealedRoles.filter((entry) => entry.role === winner),
  );

  onMount(() => {
    playEndSting(didWin);
  });
</script>

<div class="end-backdrop" class:impostor-theme={impostorWinTheme} class:did-win={didWin}>
  <div class="end-spotlight" class:crimson={!didWin || impostorWinTheme} aria-hidden="true"></div>

  <div class="end-card" role="dialog" aria-modal="true" aria-labelledby="end-heading">
    <span class="end-eyebrow">
      {winner === 'impostor' ? `Impostors took ${mapName}` : `Crewmates secured ${mapName}`}
    </span>

    <h1
      id="end-heading"
      class="end-banner-title"
      class:victory={didWin}
      class:impostor-win={didWin && impostorWinTheme}
      class:defeat={!didWin}
    >
      {didWin ? 'Victory' : 'Defeat'}
    </h1>

    <p class="end-summary">{message}</p>

    {#if rewardSummary}
      <div class="reward-strip" role="status">
        <span>Match Rewards:</span>
        <strong>+{rewardSummary.beans} Beans</strong>
        {#if rewardSummary.pods > 0 && rewardSummary.cubeName}
          <strong>+{rewardSummary.pods} Pods ({rewardSummary.cubeName})</strong>
        {/if}
      </div>
    {/if}

    <div class="hero-lineup" aria-label="Winning faction lineup">
      {#each winningTeam as hero, idx (hero.id)}
        {@const member = players.find((player) => player.id === hero.id)}
        <div class="hero-slot" style={`--delay:${idx * 70}ms`}>
          <CrewAvatar
            color={member?.color ?? '#64748b'}
            cosmetics={member?.cosmetics}
            alive={true}
            size={idx === 0 ? 64 : 56}
            ally={hero.role === 'impostor'}
          />
          <strong class:impostor-name={hero.role === 'impostor'}>
            {member?.name ?? hero.id}
          </strong>
        </div>
      {/each}
    </div>

    <div class="role-result-grid">
      {#each revealedRoles as revealed (revealed.id)}
        {@const member = players.find((player) => player.id === revealed.id)}
        <div class="role-result" class:impostor-role={revealed.role === 'impostor'}>
          <CrewAvatar
            color={member?.color ?? '#64748b'}
            cosmetics={member?.cosmetics}
            alive={true}
            size={26}
            ally={revealed.role === 'impostor'}
          />
          <div class="result-meta">
            <strong>{member?.name ?? revealed.id}</strong>
            <span>{revealed.role === 'impostor' ? 'Impostor' : 'Crewmate'}</span>
          </div>
        </div>
      {/each}
    </div>

    <div class="end-actions-row">
      {#if previewMode && onDismissPreview}
        <button type="button" class="end-action secondary" onclick={onDismissPreview}>
          Close Preview
        </button>
      {/if}
      <button type="button" class="end-action" onclick={onReturn}>
        {isHost ? 'Play Again · Return to Dropship' : 'Leave Room'}
      </button>
    </div>
  </div>
</div>

<style>
  .end-backdrop {
    position: absolute;
    inset: 0;
    z-index: 20;
    background: radial-gradient(circle at 50% 42%, rgba(11, 34, 52, 0.94) 0%, rgba(4, 7, 11, 0.96) 75%);
    backdrop-filter: blur(8px);
    display: grid;
    place-items: center;
    padding: 20px;
    overflow-y: auto;
  }
  .end-backdrop.impostor-theme {
    background: radial-gradient(circle at 50% 42%, rgba(56, 10, 14, 0.94) 0%, rgba(7, 4, 6, 0.96) 75%);
  }
  .end-spotlight {
    position: fixed;
    left: 50%;
    top: 36%;
    width: min(820px, 110vw);
    height: 240px;
    transform: translate(-50%, -50%);
    background: radial-gradient(ellipse at center, rgba(56, 189, 248, 0.24) 0%, transparent 72%);
    pointer-events: none;
  }
  .end-spotlight.crimson {
    background: radial-gradient(ellipse at center, rgba(239, 68, 68, 0.24) 0%, transparent 72%);
  }
  .end-card {
    position: relative;
    z-index: 2;
    width: min(100%, 680px);
    padding: 28px 30px;
    border: 1px solid rgba(148, 163, 184, 0.28);
    border-radius: 18px;
    background: rgba(12, 18, 25, 0.94);
    color: #f1f5f9;
    text-align: center;
    display: grid;
    gap: 12px;
    box-shadow: 0 28px 90px rgba(0, 0, 0, 0.72);
    animation: end-rise 220ms cubic-bezier(0.2, 1, 0.3, 1);
  }
  .end-eyebrow {
    font-size: 13px;
    font-weight: 600;
    color: #cbd5e1;
  }
  .end-banner-title {
    margin: 0;
    font-family: var(--display);
    font-size: clamp(2.5rem, 6vw, 4.1rem);
    font-weight: 800;
    letter-spacing: -0.02em;
    line-height: 1;
  }
  .end-banner-title.victory {
    color: #38bdf8;
    text-shadow:
      0 0 28px rgba(56, 189, 248, 0.55),
      0 5px 0 rgba(7, 17, 27, 0.9);
  }
  .end-banner-title.victory.impostor-win {
    color: #ef4444;
    text-shadow:
      0 0 28px rgba(239, 68, 68, 0.6),
      0 5px 0 rgba(24, 5, 8, 0.9);
  }
  .end-banner-title.defeat {
    color: #ef4444;
    text-shadow:
      0 0 24px rgba(239, 68, 68, 0.45),
      0 5px 0 rgba(24, 5, 8, 0.9);
  }
  .end-summary {
    margin: 0;
    color: #cbd5e1;
    font-size: 14px;
    line-height: 1.5;
  }
  .reward-strip {
    display: inline-flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: center;
    gap: 10px;
    margin: 2px auto 0;
    padding: 8px 14px;
    border: 1px solid rgba(250, 204, 21, 0.42);
    border-radius: 10px;
    background: rgba(34, 26, 8, 0.72);
    font-size: 12.5px;
    color: #e2e8f0;
  }
  .reward-strip strong {
    color: #fde047;
    font-family: var(--mono);
  }
  .hero-lineup {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: flex-end;
    gap: 20px;
    margin: 8px 0 4px;
    padding: 16px 14px;
    border-radius: 12px;
    background: rgba(16, 24, 34, 0.85);
    border: 1px solid rgba(148, 163, 184, 0.22);
  }
  .hero-slot {
    display: grid;
    justify-items: center;
    gap: 6px;
    animation: hero-pop 240ms cubic-bezier(0.2, 1, 0.3, 1) backwards;
    animation-delay: var(--delay);
  }
  .hero-slot strong {
    font-size: 13px;
    font-weight: 600;
    color: #e2e8f0;
  }
  .hero-slot strong.impostor-name {
    color: #fca5a5;
  }
  .role-result-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
    gap: 8px;
    margin: 4px 0 10px;
  }
  .role-result {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 9px 11px;
    border: 1px solid rgba(148, 163, 184, 0.2);
    border-radius: 10px;
    background: rgba(20, 29, 40, 0.72);
    text-align: left;
  }
  .role-result.impostor-role {
    border-color: rgba(239, 68, 68, 0.45);
    background: rgba(45, 16, 22, 0.72);
  }
  .result-meta {
    min-width: 0;
    display: grid;
    gap: 2px;
  }
  .result-meta strong {
    font-size: 13px;
    color: #f8fafc;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .result-meta span {
    font-size: 11.5px;
    font-weight: 600;
    color: #4cc9a5;
  }
  .role-result.impostor-role .result-meta span {
    color: #fca5a5;
  }
  .end-actions-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 10px;
  }
  .end-action {
    min-height: 44px;
    padding: 0 22px;
    border: 0;
    border-radius: 10px;
    background: var(--acid);
    color: var(--accent-text);
    font-family: var(--display);
    font-size: 14px;
    font-weight: 700;
    white-space: nowrap;
  }
  .end-action.secondary {
    background: rgba(24, 34, 46, 0.9);
    color: #f8fafc;
    border: 1px solid rgba(148, 163, 184, 0.3);
  }
  @keyframes end-rise {
    from {
      opacity: 0;
      transform: translateY(14px) scale(0.96);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  @keyframes hero-pop {
    from {
      opacity: 0;
      transform: translateY(14px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
</style>
