<script lang="ts">
  import type { LobbyPlayer, ServerMessage } from '../net/protocol';
  import CrewAvatar from './CrewAvatar.svelte';

  type Snapshot = Extract<ServerMessage, { type: 'snapshot' }>;

  let {
    winner,
    message,
    revealedRoles,
    players,
    isHost,
    onReturn,
  }: {
    winner: Snapshot['winner'];
    message: string;
    revealedRoles: NonNullable<Snapshot['revealedRoles']>;
    players: LobbyPlayer[];
    isHost: boolean;
    onReturn: () => void;
  } = $props();
</script>

<div class="end-backdrop">
  <div class="end-card" role="dialog" aria-modal="true" aria-labelledby="end-heading">
    <span class="end-eyebrow">MISSION DEBRIEF</span>
    <h3 id="end-heading" class:defeat={winner === 'impostor'}>
      {winner === 'crew' ? 'Victory · Station Secured' : 'Defeat · Impostors Prevailed'}
    </h3>
    <p class="end-summary">{message}</p>

    <div class="role-result-grid">
      {#each revealedRoles as revealed (revealed.id)}
        {@const member = players.find((player) => player.id === revealed.id)}
        <div class="role-result" class:impostor-role={revealed.role === 'impostor'}>
          <CrewAvatar
            color={member?.color ?? '#64748b'}
            alive={true}
            size={28}
            ally={revealed.role === 'impostor'}
          />
          <div class="result-meta">
            <strong>{member?.name ?? revealed.id}</strong>
            <span>{revealed.role.toUpperCase()}</span>
          </div>
        </div>
      {/each}
    </div>

    <button class="end-action" onclick={onReturn}>
      {isHost ? 'Play Again · Return to Lobby' : 'Leave Room'}
    </button>
  </div>
</div>

<style>
  .end-backdrop {
    position: absolute;
    inset: 0;
    z-index: 14;
    background: rgba(5, 9, 13, 0.84);
    backdrop-filter: blur(8px);
    display: grid;
    place-items: center;
    padding: 20px;
  }
  .end-card {
    width: min(100%, 620px);
    padding: 28px 30px;
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--panel);
    text-align: center;
    display: grid;
    gap: 12px;
    box-shadow: 0 28px 90px rgba(0, 0, 0, 0.65);
  }
  .end-eyebrow {
    font-family: var(--mono);
    font-size: 10px;
    letter-spacing: 0.1em;
    color: var(--muted);
  }
  .end-card h3 {
    margin: 0;
    font-family: var(--display);
    font-size: clamp(1.75rem, 3.5vw, 2.3rem);
    color: var(--mint);
    letter-spacing: -0.02em;
  }
  .end-card h3.defeat {
    color: var(--coral);
  }
  .end-summary {
    margin: 0 0 6px;
    color: var(--text);
    font-size: 14px;
    line-height: 1.5;
  }
  .role-result-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
    gap: 10px;
    margin: 6px 0 12px;
  }
  .role-result {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    text-align: left;
  }
  .role-result.impostor-role {
    border-color: var(--coral);
    background: var(--surface-alt);
  }
  .result-meta {
    min-width: 0;
    display: grid;
    gap: 2px;
  }
  .result-meta strong {
    font-size: 13px;
    color: var(--text-strong);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .result-meta span {
    font-family: var(--mono);
    font-size: 10px;
    color: var(--mint);
    letter-spacing: 0.06em;
  }
  .role-result.impostor-role .result-meta span {
    color: var(--coral);
  }
  .end-action {
    min-height: 44px;
    padding: 12px 20px;
    border: 0;
    border-radius: 10px;
    background: var(--acid);
    color: var(--accent-text);
    font-family: var(--mono);
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.06em;
    white-space: nowrap;
    justify-self: center;
  }
</style>
