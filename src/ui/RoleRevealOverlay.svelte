<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { LobbyPlayer } from '../net/protocol';
  import CrewAvatar from './CrewAvatar.svelte';
  import { playRevealSting } from './sound';

  let {
    role,
    impostorCount = 1,
    selfId,
    players,
    allies = [],
    reducedMotion = false,
    onDone,
  }: {
    role: 'crew' | 'impostor';
    impostorCount?: number;
    selfId: string;
    players: LobbyPlayer[];
    allies?: string[];
    reducedMotion?: boolean;
    onDone: () => void;
  } = $props();

  let stage = $state<'shh' | 'reveal'>('shh');
  let shhTimer: number | undefined;
  let doneTimer: number | undefined;

  const isImpostor = $derived(role === 'impostor');
  const selfPlayer = $derived(players.find((p) => p.id === selfId));
  const spotlightRoster = $derived(
    isImpostor
      ? players.filter((p) => p.id === selfId || allies.includes(p.id))
      : players,
  );

  onMount(() => {
    playRevealSting(role === 'impostor');
    const shhDelay = reducedMotion ? 120 : 820;
    const totalDuration = reducedMotion ? 2200 : 3800;
    shhTimer = window.setTimeout(() => {
      stage = 'reveal';
    }, shhDelay);
    doneTimer = window.setTimeout(() => {
      onDone();
    }, totalDuration);
  });

  onDestroy(() => {
    if (shhTimer !== undefined) window.clearTimeout(shhTimer);
    if (doneTimer !== undefined) window.clearTimeout(doneTimer);
  });
</script>

<div
  class="reveal-backdrop"
  class:impostor={isImpostor}
  role="dialog"
  aria-modal="true"
  aria-label={isImpostor ? 'Impostor role reveal' : 'Crewmate role reveal'}
>
  <div class="reveal-beam" class:active={stage === 'reveal'}></div>

  {#if stage === 'shh'}
    <div class="shh-card">
      <div class="shh-suit">
        <CrewAvatar
          color={selfPlayer?.color ?? '#38bdf8'}
          cosmetics={selfPlayer?.cosmetics}
          alive={true}
          size={76}
        />
        <svg
          class="shh-hand"
          viewBox="0 0 36 42"
          width="32"
          height="38"
          aria-hidden="true"
        >
          <rect
            x="13"
            y="4"
            width="9"
            height="24"
            rx="4.5"
            fill="#e2f2fc"
            stroke="#0b1014"
            stroke-width="2.5"
          />
          <rect
            x="6"
            y="18"
            width="23"
            height="17"
            rx="7"
            fill="#bae6fd"
            stroke="#0b1014"
            stroke-width="2.5"
          />
          <line
            x1="12"
            y1="23"
            x2="23"
            y2="23"
            stroke="#0b1014"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </div>
      <div class="shh-text">Shhhhh!</div>
    </div>
  {:else}
    <div class="reveal-stage">
      <h1 class="role-headline" class:impostor={isImpostor}>
        {isImpostor ? 'Impostor' : 'Crewmate'}
      </h1>
      <p class="role-subline">
        {#if isImpostor}
          Sabotage lights, travel vents with <strong>E</strong>, and eliminate the crew.
        {:else}
          There {impostorCount === 1 ? 'is' : 'are'}
          <strong class="imp-num">{impostorCount} {impostorCount === 1 ? 'Impostor' : 'Impostors'}</strong>
          among us.
        {/if}
      </p>

      <div class="reveal-lineup">
        {#each spotlightRoster as member, idx (member.id)}
          <div
            class="lineup-slot"
            class:center={member.id === selfId}
            style={`--delay:${idx * 55}ms`}
          >
            <div class="slot-glow" class:impostor={isImpostor}></div>
            <CrewAvatar
              color={member.color}
              cosmetics={member.cosmetics}
              alive={true}
              size={member.id === selfId ? 62 : 52}
              ally={isImpostor}
            />
            <span class="slot-name" class:impostor={isImpostor}>
              {member.name}{member.id === selfId ? ' (You)' : ''}
            </span>
          </div>
        {/each}
      </div>

      <button type="button" class="skip-reveal-btn" onclick={onDone}>
        Begin Mission
      </button>
    </div>
  {/if}
</div>

<style>
  .reveal-backdrop {
    position: absolute;
    inset: 0;
    z-index: 20;
    background: radial-gradient(circle at 50% 48%, #0c2233 0%, #03070b 72%);
    display: grid;
    place-items: center;
    padding: 24px;
    overflow: hidden;
  }
  .reveal-backdrop.impostor {
    background: radial-gradient(circle at 50% 48%, #340b11 0%, #060306 72%);
  }
  .reveal-beam {
    position: absolute;
    left: -10%;
    right: -10%;
    top: 50%;
    height: 180px;
    transform: translateY(-50%) scaleX(0.2);
    background: linear-gradient(
      90deg,
      transparent 0%,
      rgba(56, 189, 248, 0.24) 22%,
      rgba(56, 189, 248, 0.36) 50%,
      rgba(56, 189, 248, 0.24) 78%,
      transparent 100%
    );
    opacity: 0;
    transition:
      transform 460ms cubic-bezier(0.22, 1, 0.36, 1),
      opacity 320ms ease;
    pointer-events: none;
  }
  .reveal-backdrop.impostor .reveal-beam {
    background: linear-gradient(
      90deg,
      transparent 0%,
      rgba(239, 68, 68, 0.26) 22%,
      rgba(239, 68, 68, 0.4) 50%,
      rgba(239, 68, 68, 0.26) 78%,
      transparent 100%
    );
  }
  .reveal-beam.active {
    opacity: 1;
    transform: translateY(-50%) scaleX(1);
  }
  .shh-card {
    position: relative;
    z-index: 2;
    display: grid;
    justify-items: center;
    gap: 14px;
    animation: shh-pop 420ms cubic-bezier(0.2, 1.2, 0.4, 1);
  }
  .shh-suit {
    position: relative;
    display: grid;
    place-items: center;
  }
  .shh-hand {
    position: absolute;
    right: -12px;
    bottom: 2px;
    filter: drop-shadow(0 6px 12px rgba(0, 0, 0, 0.65));
  }
  .shh-text {
    font-family: var(--display);
    font-size: clamp(2.1rem, 5vw, 3.2rem);
    font-weight: 800;
    letter-spacing: 0.04em;
    color: #f8fafc;
    text-shadow: 0 6px 26px rgba(56, 189, 248, 0.45);
  }
  .reveal-stage {
    position: relative;
    z-index: 2;
    width: min(100%, 760px);
    display: grid;
    justify-items: center;
    gap: 14px;
    text-align: center;
    animation: reveal-in 380ms cubic-bezier(0.2, 1, 0.3, 1);
  }
  .role-headline {
    margin: 0;
    font-family: var(--display);
    font-size: clamp(2.6rem, 6.5vw, 4.3rem);
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #38bdf8;
    text-shadow:
      0 0 28px rgba(56, 189, 248, 0.55),
      0 6px 0 rgba(7, 17, 27, 0.9);
  }
  .role-headline.impostor {
    color: #ef4444;
    text-shadow:
      0 0 32px rgba(239, 68, 68, 0.62),
      0 6px 0 rgba(24, 5, 8, 0.92);
  }
  .role-subline {
    margin: 0;
    font-size: 15px;
    color: #e2e8f0;
  }
  .imp-num {
    color: #f87171;
  }
  .reveal-lineup {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: flex-end;
    gap: 18px 22px;
    margin: 14px 0 10px;
  }
  .lineup-slot {
    position: relative;
    display: grid;
    justify-items: center;
    gap: 8px;
    animation: slot-rise 420ms cubic-bezier(0.2, 1, 0.3, 1) backwards;
    animation-delay: var(--delay);
  }
  .slot-glow {
    position: absolute;
    bottom: 18px;
    width: 64px;
    height: 16px;
    border-radius: 50%;
    background: rgba(56, 189, 248, 0.35);
    filter: blur(6px);
  }
  .slot-glow.impostor {
    background: rgba(239, 68, 68, 0.45);
  }
  .slot-name {
    font-size: 12.5px;
    font-weight: 600;
    color: #e2e8f0;
  }
  .slot-name.impostor {
    color: #fca5a5;
  }
  .skip-reveal-btn {
    min-height: 42px;
    padding: 0 22px;
    border: 1px solid rgba(255, 255, 255, 0.24);
    border-radius: 10px;
    background: rgba(15, 23, 42, 0.78);
    color: #f8fafc;
    font-size: 13.5px;
    font-weight: 700;
  }
  .skip-reveal-btn:hover {
    border-color: #38bdf8;
    color: #bae6fd;
  }
  @keyframes shh-pop {
    from {
      opacity: 0;
      transform: scale(0.84);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }
  @keyframes reveal-in {
    from {
      opacity: 0;
      transform: translateY(12px) scale(0.96);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  @keyframes slot-rise {
    from {
      opacity: 0;
      transform: translateY(16px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
</style>
