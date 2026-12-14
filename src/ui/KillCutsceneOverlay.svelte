<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { KillEvent } from '../game/types';
  import CrewAvatar from './CrewAvatar.svelte';
  import { playKillSting } from './sound';

  let {
    killEvent,
    perspective,
    reducedMotion = false,
    onDone,
  }: {
    killEvent: KillEvent;
    perspective: 'killer' | 'victim';
    reducedMotion?: boolean;
    onDone: () => void;
  } = $props();

  let doneTimer: number | undefined;

  onMount(() => {
    playKillSting();
    doneTimer = window.setTimeout(onDone, reducedMotion ? 1150 : 2050);
  });

  onDestroy(() => {
    if (doneTimer !== undefined) window.clearTimeout(doneTimer);
  });
</script>

<div
  class="kill-backdrop"
  class:reduced={reducedMotion}
  role="dialog"
  aria-modal="true"
  aria-label={perspective === 'victim' ? 'Eliminated by impostor' : 'Crewmate eliminated'}
>
  <div class="cinema-bar top"></div>
  <div class="cinema-bar bottom"></div>

  <div class="kill-stage">
    {#if !reducedMotion}
      <div class="slash-flash" aria-hidden="true"></div>
    {/if}

    <div class="duel-arena" aria-hidden="true">
      <div class="crimson-aura"></div>

      <div class="actor-slot killer-lunge">
        <CrewAvatar
          color={killEvent.killerColor}
          cosmetics={killEvent.killerCosmetics}
          alive={true}
          size={86}
          ally={true}
        />
      </div>

      <svg class="slash-overlay" viewBox="0 0 260 150">
        <path
          class="slash-arc outer"
          d="M 52 24 Q 134 70 218 122"
          fill="none"
          stroke="#ef4444"
          stroke-width="14"
          stroke-linecap="round"
          opacity="0.72"
        />
        <path
          class="slash-arc inner"
          d="M 56 20 Q 134 66 216 118"
          fill="none"
          stroke="#fef2f2"
          stroke-width="5.5"
          stroke-linecap="round"
        />
      </svg>

      <div class="actor-slot victim-knock">
        <CrewAvatar
          color={killEvent.victimColor}
          cosmetics={killEvent.victimCosmetics}
          alive={true}
          size={80}
        />
      </div>
    </div>

    <div class="kill-caption">
      <span class="kill-eyebrow">
        {perspective === 'victim' ? 'Eliminated · Ghost protocol active' : 'Target eliminated'}
      </span>
      <h2>
        {perspective === 'victim'
          ? `Killed by ${killEvent.killerName}`
          : `${killEvent.victimName} Silenced`}
      </h2>
    </div>

    <button type="button" class="kill-skip-btn" onclick={onDone}>Continue</button>
  </div>
</div>

<style>
  .kill-backdrop {
    position: absolute;
    inset: 0;
    z-index: 22;
    background: rgba(11, 3, 5, 0.95);
    display: grid;
    place-items: center;
    padding: 20px;
    overflow: hidden;
    animation: frame-shake 420ms ease-out;
  }
  .kill-backdrop.reduced {
    animation: none;
  }
  .cinema-bar {
    position: absolute;
    left: 0;
    right: 0;
    height: 11%;
    background: #030304;
    z-index: 2;
  }
  .cinema-bar.top {
    top: 0;
    border-bottom: 2px solid rgba(239, 68, 68, 0.45);
  }
  .cinema-bar.bottom {
    bottom: 0;
    border-top: 2px solid rgba(239, 68, 68, 0.45);
  }
  .kill-stage {
    position: relative;
    z-index: 3;
    width: min(100%, 540px);
    display: grid;
    justify-items: center;
    gap: 14px;
    text-align: center;
  }
  .slash-flash {
    position: fixed;
    inset: 0;
    background: #ef4444;
    opacity: 0;
    pointer-events: none;
    animation: crimson-flash 450ms ease-out;
  }
  .duel-arena {
    position: relative;
    width: min(100%, 380px);
    height: 164px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 36px;
  }
  .crimson-aura {
    position: absolute;
    inset: 0;
    background: radial-gradient(circle at 50% 54%, rgba(239, 68, 68, 0.42) 0%, transparent 70%);
    pointer-events: none;
  }
  .actor-slot {
    position: relative;
    z-index: 2;
    filter: drop-shadow(0 12px 18px rgba(0, 0, 0, 0.65));
  }
  .killer-lunge {
    animation: killer-lunge 520ms cubic-bezier(0.2, 1.15, 0.3, 1) forwards;
  }
  .victim-knock {
    animation: victim-knock 640ms cubic-bezier(0.2, 1, 0.3, 1) forwards;
  }
  .slash-overlay {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    z-index: 3;
    pointer-events: none;
  }
  .slash-arc {
    stroke-dasharray: 280;
    stroke-dashoffset: 280;
    animation: slash-draw 380ms 120ms ease-out forwards;
  }
  .kill-caption {
    display: grid;
    gap: 4px;
  }
  .kill-eyebrow {
    font-size: 12.5px;
    font-weight: 700;
    color: #fca5a5;
  }
  .kill-caption h2 {
    margin: 0;
    font-family: var(--display);
    font-size: clamp(1.8rem, 4.5vw, 2.5rem);
    font-weight: 800;
    color: #ef4444;
    letter-spacing: -0.02em;
    text-shadow: 0 4px 20px rgba(239, 68, 68, 0.55);
  }
  .kill-skip-btn {
    min-height: 40px;
    padding: 0 20px;
    border: 1px solid rgba(239, 68, 68, 0.5);
    border-radius: 9px;
    background: rgba(44, 10, 14, 0.86);
    color: #fee2e2;
    font-size: 13px;
    font-weight: 700;
  }
  @keyframes frame-shake {
    0% { transform: translate(0, 0); }
    18% { transform: translate(-10px, 6px); }
    36% { transform: translate(9px, -6px); }
    54% { transform: translate(-6px, 4px); }
    72% { transform: translate(4px, -3px); }
    100% { transform: translate(0, 0); }
  }
  @keyframes crimson-flash {
    0% { opacity: 0.58; }
    100% { opacity: 0; }
  }
  @keyframes killer-lunge {
    0% { transform: translateX(-38px) scale(0.92); }
    55% { transform: translateX(48px) scale(1.08); }
    100% { transform: translateX(22px) scale(1); }
  }
  @keyframes victim-knock {
    0% { transform: translate(0, 0) rotate(0deg); opacity: 1; }
    38% { transform: translate(0, 0) rotate(0deg); opacity: 1; }
    100% { transform: translate(26px, 14px) rotate(34deg); opacity: 0.65; }
  }
  @keyframes slash-draw {
    to { stroke-dashoffset: 0; }
  }
</style>
