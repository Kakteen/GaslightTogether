<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { getCosmeticItem } from '../game/cosmetics';
  import type { ChatChannel } from '../game/types';
  import type { ServerMessage } from '../net/protocol';
  import CrewAvatar from './CrewAvatar.svelte';

  export interface MeetingChatLine {
    id: string;
    name: string;
    color: string;
    text: string;
    at: number;
    channel: ChatChannel;
  }

  type MeetingInfo = NonNullable<Extract<ServerMessage, { type: 'snapshot' }>['meeting']>;

  let {
    meetingInfo,
    message,
    selfId,
    selfAlive,
    ownRole,
    allies,
    myVoteChoice,
    chat,
    chatDraft = $bindable(''),
    onVote,
    onSendChat,
  }: {
    meetingInfo: MeetingInfo;
    message: string;
    selfId: string;
    selfAlive: boolean;
    ownRole: 'crew' | 'impostor' | null;
    allies: string[];
    myVoteChoice: string | null;
    chat: MeetingChatLine[];
    chatDraft: string;
    onVote: (target: string) => void;
    onSendChat: (event: SubmitEvent) => void;
  } = $props();

  let nowMs = $state(Date.now());
  let splashVisible = $state(true);
  let chatLogEl: HTMLDivElement | undefined = $state();
  let timer: number | undefined;
  let splashTimer: number | undefined;

  const QUICK_PHRASES = [
    'Where?',
    'Who?',
    'Saw them vent!',
    'Doing tasks',
    'With me',
    'Skip vote',
  ];

  onMount(() => {
    timer = window.setInterval(() => {
      nowMs = Date.now();
    }, 250);
    splashTimer = window.setTimeout(() => {
      splashVisible = false;
    }, 1150);
  });

  onDestroy(() => {
    if (timer !== undefined) window.clearInterval(timer);
    if (splashTimer !== undefined) window.clearTimeout(splashTimer);
  });

  function sendQuickPhrase(phrase: string) {
    if (!selfAlive) return;
    chatDraft = phrase;
    const synthetic = { preventDefault: () => {} } as SubmitEvent;
    onSendChat(synthetic);
  }

  const visibleChat = $derived(chat.filter((line) => line.channel === 'crew'));
  const secondsLeft = $derived(Math.max(0, Math.ceil((meetingInfo.endsAt - nowMs) / 1000)));
  const hasVoted = $derived(meetingInfo.votedIds.includes(selfId));
  const allVotes = $derived(meetingInfo.votes);
  const phaseLabel = $derived(
    meetingInfo.phase === 'discussion'
      ? 'Discussion'
      : meetingInfo.phase === 'voting'
        ? 'Voting'
        : 'Results',
  );

  function nameplateBackground(nameplateId?: string): string {
    if (!nameplateId || nameplateId === 'default') return '';
    const plate = getCosmeticItem('nameplate', nameplateId);
    return `background: linear-gradient(125deg, ${plate.accent ?? '#1e293b'}, ${plate.secondary ?? '#475569'});`;
  }

  $effect(() => {
    void visibleChat.length;
    if (chatLogEl) chatLogEl.scrollTop = chatLogEl.scrollHeight;
  });
</script>

<div class="meeting-backdrop">
  {#if splashVisible && meetingInfo.phase === 'discussion'}
    <div class="meeting-splash" class:body-report={meetingInfo.kind === 'body'} role="status">
      <strong>{meetingInfo.kind === 'body' ? 'DEAD BODY REPORTED' : 'EMERGENCY MEETING'}</strong>
      <span>Called by {meetingInfo.reporterName}</span>
    </div>
  {/if}
  <div class="meeting-tablet" role="dialog" aria-modal="true" aria-labelledby="meeting-heading">
    <header class="meeting-head">
      <div class="meeting-title-wrap">
        <span class="meeting-eyebrow">
          {meetingInfo.kind === 'body' ? 'Body Reported' : 'Emergency Meeting'} · Called by {meetingInfo.reporterName}
        </span>
        <h3 id="meeting-heading">
          {#if meetingInfo.phase === 'discussion'}
            Crew Discussion
          {:else if meetingInfo.phase === 'voting'}
            Who Is the Impostor?
          {:else}
            Ballot Results
          {/if}
        </h3>
        <p class="meeting-subtitle">{message}</p>
      </div>
      <div class="meeting-timer" class:urgent={secondsLeft <= 5 && meetingInfo.phase !== 'reveal'}>
        <span>{phaseLabel}</span>
        <strong>{secondsLeft}s</strong>
      </div>
    </header>

    <div class="meeting-grid">
      <div class="meeting-ballots">
        {#if meetingInfo.phase === 'reveal'}
          {@const ejectedMember = meetingInfo.ejectedId
            ? meetingInfo.players.find((p) => p.id === meetingInfo.ejectedId)
            : null}
          <div class="reveal-banner ejection-stage">
            {#if ejectedMember}
              <div class="ejected-floater">
                <CrewAvatar
                  color={ejectedMember.color}
                  cosmetics={ejectedMember.cosmetics}
                  alive={true}
                  size={36}
                  ally={meetingInfo.ejectedRole === 'impostor'}
                />
              </div>
            {/if}
            <div class="ejection-copy">
              <strong>
                {#if ejectedMember}
                  {ejectedMember.name} was {meetingInfo.ejectedRole === 'impostor' ? 'an Impostor' : 'not an Impostor'}.
                {:else}
                  {message}
                {/if}
              </strong>
              {#if ejectedMember}
                <small>{message}</small>
              {/if}
            </div>
          </div>
        {/if}

        {#if !selfAlive && meetingInfo.phase !== 'reveal'}
          <div class="spectator-banner" role="status">
            Eliminated — spectating only (dead players cannot vote or chat)
          </div>
        {/if}

        <div class="vote-list">
          {#each meetingInfo.players as candidate (candidate.id)}
            {@const voterList = allVotes
              ? Object.entries(allVotes)
                  .filter(([, target]) => target === candidate.id)
                  .map(([voterId]) => meetingInfo.players.find((p) => p.id === voterId))
                  .filter(Boolean)
              : []}
            {@const isAlly = ownRole === 'impostor' && allies.includes(candidate.id)}
            <button
              type="button"
              class="vote-card"
              class:my-vote={myVoteChoice === candidate.id}
              class:dead-candidate={!candidate.alive}
              class:spectator={!selfAlive}
              class:has-plate={Boolean(candidate.cosmetics?.nameplate && candidate.cosmetics.nameplate !== 'default')}
              style={nameplateBackground(candidate.cosmetics?.nameplate)}
              disabled={meetingInfo.phase !== 'voting' || !selfAlive || !candidate.alive || hasVoted}
              onclick={() => onVote(candidate.id)}
            >
              <div class="vote-card-top">
                <CrewAvatar
                  color={candidate.color}
                  cosmetics={candidate.cosmetics}
                  alive={candidate.alive}
                  size={26}
                  ally={isAlly}
                />
                <div class="candidate-meta">
                  <strong class:ally-impostor={isAlly}>
                    {candidate.name}{candidate.id === selfId ? ' (You)' : ''}
                  </strong>
                  {#if !candidate.alive}
                    <small class="state-out">Ejected</small>
                  {:else if meetingInfo.votedIds.includes(candidate.id)}
                    <small class="state-voted">Voted</small>
                  {/if}
                </div>
              </div>
              {#if voterList.length > 0}
                <div class="vote-pips" aria-label="Votes cast for candidate">
                  {#each voterList as voter (voter?.id)}
                    <span
                      class="vote-pip"
                      title={voter?.name}
                      style={`--pip-color:${voter?.color ?? '#999'}`}
                    ></span>
                  {/each}
                </div>
              {/if}
            </button>
          {/each}
        </div>

        {#if meetingInfo.phase !== 'discussion'}
          {@const skipVoters = allVotes
            ? Object.entries(allVotes)
                .filter(([, target]) => target === 'skip')
                .map(([voterId]) => meetingInfo.players.find((p) => p.id === voterId))
                .filter(Boolean)
            : []}
          <button
            type="button"
            class="vote-card skip-vote"
            class:my-vote={myVoteChoice === 'skip'}
            class:spectator={!selfAlive}
            disabled={meetingInfo.phase !== 'voting' || !selfAlive || hasVoted}
            onclick={() => onVote('skip')}
          >
            <div class="vote-card-top">
              <strong>Skip Vote</strong>
              {#if hasVoted && myVoteChoice === 'skip'}
                <small class="state-voted">Locked</small>
              {/if}
            </div>
            {#if skipVoters.length > 0}
              <div class="vote-pips" aria-label="Players who skipped">
                {#each skipVoters as voter (voter?.id)}
                  <span
                    class="vote-pip"
                    title={voter?.name}
                    style={`--pip-color:${voter?.color ?? '#999'}`}
                  ></span>
                {/each}
              </div>
            {/if}
          </button>
        {/if}
      </div>

      <div class="meeting-chat">
        <div class="meeting-chat-head">
          <span>Meeting Chat</span>
          <span>{selfAlive ? 'Crew channel' : 'Read only · Dead'}</span>
        </div>
        <div class="meeting-chat-log" bind:this={chatLogEl}>
          {#each visibleChat as line, index (`${line.id}-${line.at}-${index}`)}
            {@const senderCosmetics = meetingInfo.players.find((p) => p.id === line.id)?.cosmetics}
            <div class="chat-entry">
              <CrewAvatar color={line.color} cosmetics={senderCosmetics} alive={true} size={18} />
              <div class="chat-entry-body">
                <b>{line.name}</b>
                <span>{line.text}</span>
              </div>
            </div>
          {:else}
            <p class="empty-comms">No messages yet. Share where you were.</p>
          {/each}
        </div>
        {#if selfAlive}
          <div class="quick-chat-row" role="group" aria-label="Quick chat callouts">
            {#each QUICK_PHRASES as phrase (phrase)}
              <button type="button" class="quick-chip" onclick={() => sendQuickPhrase(phrase)}>
                {phrase}
              </button>
            {/each}
          </div>
          <form onsubmit={onSendChat}>
            <input
              bind:value={chatDraft}
              maxlength="240"
              placeholder="Message crew…"
            />
            <button type="submit">Send</button>
          </form>
        {:else}
          <p class="chat-locked-note">Eliminated players cannot send chat messages.</p>
        {/if}
      </div>
    </div>
  </div>
</div>

<style>
  .meeting-backdrop {
    position: absolute;
    inset: 0;
    z-index: 12;
    background: rgba(5, 9, 13, 0.8);
    backdrop-filter: blur(8px);
    display: grid;
    place-items: center;
    padding: 16px;
  }
  .meeting-splash {
    position: fixed;
    top: 22px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 26;
    display: grid;
    justify-items: center;
    gap: 2px;
    padding: 10px 26px;
    border: 2px solid #facc15;
    border-radius: 12px;
    background: rgba(15, 23, 42, 0.96);
    color: #fef08a;
    box-shadow: 0 18px 50px rgba(0, 0, 0, 0.72);
    pointer-events: none;
    animation: splash-pop 240ms cubic-bezier(0.16, 1, 0.3, 1);
  }
  .meeting-splash.body-report {
    border-color: #ef4444;
    background: rgba(45, 9, 12, 0.96);
    color: #fecaca;
  }
  .meeting-splash strong {
    font-family: var(--display);
    font-size: 18px;
    font-weight: 800;
    letter-spacing: 0.04em;
  }
  .meeting-splash span {
    font-size: 12px;
    color: #e2e8f0;
  }
  @keyframes splash-pop {
    from { opacity: 0; transform: translate(-50%, -14px) scale(0.94); }
    to { opacity: 1; transform: translate(-50%, 0) scale(1); }
  }
  .meeting-tablet {
    width: min(100%, 960px);
    max-height: 100%;
    height: min(630px, 100%);
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 18px 20px;
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--panel);
    box-shadow: 0 28px 90px rgba(0, 0, 0, 0.65);
    overflow: hidden;
  }
  .meeting-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    border-bottom: 1px solid var(--line);
    padding-bottom: 12px;
  }
  .meeting-eyebrow {
    display: block;
    font-size: 12px;
    font-weight: 600;
    color: var(--acid);
    margin-bottom: 3px;
  }
  .meeting-head h3 {
    margin: 0;
    font-family: var(--display);
    font-size: 23px;
    font-weight: 800;
    color: var(--text-strong);
    letter-spacing: -0.02em;
  }
  .meeting-subtitle {
    margin: 3px 0 0;
    font-size: 13px;
    color: var(--muted);
  }
  .meeting-timer {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 8px 14px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .meeting-timer span {
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
  }
  .meeting-timer strong {
    font-family: var(--mono);
    font-size: 18px;
    color: var(--acid);
  }
  .meeting-timer.urgent {
    border-color: var(--coral);
  }
  .meeting-timer.urgent strong {
    color: var(--coral);
  }
  .meeting-grid {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 1.12fr 0.88fr;
    gap: 16px;
  }
  .meeting-ballots {
    display: flex;
    flex-direction: column;
    min-height: 0;
    gap: 10px;
  }
  .reveal-banner {
    padding: 12px 16px;
    border: 1px solid var(--acid);
    border-radius: 10px;
    background: radial-gradient(circle at 20% 50%, #0f1b24 0%, #060a0e 85%);
    font-size: 13.5px;
    font-weight: 600;
    color: #f8fafc;
    display: flex;
    align-items: center;
    gap: 14px;
    overflow: hidden;
  }
  .ejected-floater {
    animation: drift-eject 2.4s ease-in-out infinite alternate;
  }
  .ejection-copy {
    display: grid;
    gap: 2px;
  }
  .ejection-copy small {
    font-size: 12px;
    font-weight: 400;
    color: #cbd5e1;
  }
  @keyframes drift-eject {
    0% { transform: translateX(0) rotate(-14deg); }
    100% { transform: translateX(10px) rotate(22deg); }
  }
  .vote-list {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-content: start;
    gap: 8px;
    overflow-y: auto;
    padding-right: 4px;
  }
  .vote-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 54px;
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 10px;
    color: var(--text-strong);
    padding: 10px 12px;
    text-align: left;
  }
  .vote-card.has-plate {
    border-color: rgba(255, 255, 255, 0.22);
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
  }
  .vote-card:hover:not(:disabled) {
    border-color: var(--acid);
    background: var(--surface-alt);
  }
  .vote-card.my-vote {
    border-color: var(--acid);
    box-shadow: inset 0 0 0 1px var(--acid);
  }
  .spectator-banner {
    padding: 8px 12px;
    border: 1px solid rgba(242, 95, 76, 0.45);
    border-radius: 9px;
    background: rgba(242, 95, 76, 0.1);
    color: var(--coral);
    font-size: 12px;
    font-weight: 600;
  }
  .vote-card.dead-candidate {
    opacity: 0.44;
  }
  .vote-card.spectator {
    opacity: 0.52;
    cursor: not-allowed;
  }
  .vote-card:disabled {
    cursor: default;
  }
  .vote-card.spectator:disabled {
    cursor: not-allowed;
  }
  .vote-card-top {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
  }
  .candidate-meta {
    min-width: 0;
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .candidate-meta strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13.5px;
    font-weight: 600;
  }
  .candidate-meta strong.ally-impostor {
    color: var(--coral);
  }
  .state-voted,
  .state-out {
    font-size: 11px;
    font-weight: 700;
    white-space: nowrap;
  }
  .state-voted {
    color: var(--mint);
  }
  .state-out {
    color: var(--muted);
  }
  .vote-pips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    padding-left: 34px;
  }
  .vote-pip {
    width: 13px;
    height: 13px;
    border-radius: 50%;
    background: var(--pip-color);
    border: 1.5px solid #0b1014;
  }
  .skip-vote {
    background: var(--surface-alt);
    color: var(--acid);
    min-height: 44px;
  }
  .skip-vote strong {
    font-size: 13.5px;
    font-weight: 700;
    flex: 1;
  }
  .meeting-chat {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
    padding: 12px;
  }
  .meeting-chat-head {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
    margin-bottom: 10px;
  }
  .meeting-chat-log {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-right: 4px;
  }
  .chat-entry {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--surface-alt);
    font-size: 13px;
    line-height: 1.4;
    color: var(--text);
  }
  .chat-entry-body {
    min-width: 0;
    flex: 1;
    word-break: break-word;
  }
  .chat-entry-body b {
    margin-right: 6px;
    color: var(--text-strong);
  }
  .empty-comms {
    margin: auto;
    color: var(--muted);
    font-size: 13px;
  }
  .chat-locked-note {
    margin: 10px 0 0;
    padding: 10px 12px 0;
    border-top: 1px solid var(--line);
    font-size: 12px;
    color: var(--muted);
    text-align: center;
  }
  .quick-chat-row {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--line);
  }
  .quick-chip {
    min-height: 28px;
    padding: 0 9px;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--surface-alt);
    color: var(--text);
    font-size: 11.5px;
    font-weight: 600;
    white-space: nowrap;
  }
  .quick-chip:hover {
    border-color: var(--acid);
    color: var(--acid);
  }
  .meeting-chat form {
    display: flex;
    gap: 8px;
    margin-top: 8px;
  }
  .meeting-chat input {
    min-width: 0;
    flex: 1;
    background: var(--input-bg);
    color: var(--text-strong);
    border: 1px solid var(--line);
    border-radius: 9px;
    padding: 10px 12px;
    font-size: 13px;
  }
  .meeting-chat form button {
    min-height: 40px;
    background: var(--acid);
    color: var(--accent-text);
    border: 0;
    border-radius: 9px;
    padding: 0 16px;
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
  }
  @media (max-width: 820px) {
    .meeting-tablet {
      height: 100%;
      padding: 14px;
    }
    .meeting-grid {
      grid-template-columns: 1fr;
      grid-template-rows: minmax(0, 1.1fr) minmax(160px, 0.9fr);
    }
    .vote-list {
      grid-template-columns: 1fr;
    }
  }
</style>
