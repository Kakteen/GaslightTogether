<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { KillEvent } from '../game/types';
  import { playKillSting } from './sound';

  let {
    killEvent,
    perspective,
    onDone,
  }: {
    killEvent: KillEvent;
    perspective: 'killer' | 'victim';
    onDone: () => void;
  } = $props();

  let doneTimer: number | undefined;

  onMount(() => {
    playKillSting();
    doneTimer = window.setTimeout(onDone, 1950);
  });

  onDestroy(() => {
    if (doneTimer !== undefined) window.clearTimeout(doneTimer);
  });
</script>

<div
  class="kill-backdrop"
  role="dialog"
  aria-modal="true"
  aria-label={perspective === 'victim' ? 'Eliminated by impostor' : 'Crewmate eliminated'}
>
  <div class="cinema-bar top"></div>
  <div class="cinema-bar bottom"></div>

  <div class="kill-stage">
    <div class="slash-flash" aria-hidden="true"></div>

    <svg viewBox="0 0 440 200" class="kill-svg" aria-hidden="true">
      <defs>
        <radialGradient id="crimsonAura" cx="50%" cy="50%" r="55%">
          <stop offset="0%" stop-color="#ef4444" stop-opacity="0.55" />
          <stop offset="100%" stop-color="#090305" stop-opacity="0" />
        </radialGradient>
      </defs>

      <rect x="0" y="0" width="440" height="200" fill="url(#crimsonAura)" />
      <line x1="20" y1="158" x2="420" y2="158" stroke="#ef4444" stroke-width="2" opacity="0.35" />

      <!-- Killer Bean lunging from left -->
      <g class="killer-actor" transform="translate(122, 74)">
        <rect x="-24" y="16" width="14" height="34" rx="6" fill={killEvent.killerColor} opacity="0.78" stroke="#0b1014" stroke-width="3" />
        <rect x="-8" y="46" width="15" height="20" rx="5" fill={killEvent.killerColor} stroke="#0b1014" stroke-width="3" />
        <rect x="13" y="46" width="15" height="20" rx="5" fill={killEvent.killerColor} stroke="#0b1014" stroke-width="3" />
        <rect x="-13" y="0" width="46" height="54" rx="21" fill={killEvent.killerColor} stroke="#0b1014" stroke-width="3.5" />
        <rect x="6" y="11" width="30" height="16" rx="8" fill="#bae6fd" stroke="#0b1014" stroke-width="3" />
        <!-- Red impostor eye glint -->
        <circle cx="24" cy="19" r="3.5" fill="#ef4444" />
        <!-- Dagger blade -->
        <polygon points="34,26 88,16 40,38" fill="#e2e8f0" stroke="#0f172a" stroke-width="2.5" />
      </g>

      <!-- Victim lower half + bone stub -->
      <g class="victim-bottom" transform="translate(274, 108)">
        <rect x="-20" y="14" width="14" height="20" rx="5" fill={killEvent.victimColor} stroke="#0b1014" stroke-width="3" />
        <rect x="3" y="14" width="14" height="20" rx="5" fill={killEvent.victimColor} stroke="#0b1014" stroke-width="3" />
        <ellipse cx="-2" cy="8" rx="22" ry="12" fill={killEvent.victimColor} stroke="#0b1014" stroke-width="3" />
        <rect x="-5" y="-12" width="7" height="20" rx="3" fill="#f8fafc" stroke="#0b1014" stroke-width="2" />
        <circle cx="-6" cy="-12" r="4.5" fill="#f8fafc" stroke="#0b1014" stroke-width="2" />
        <circle cx="3" cy="-12" r="4.5" fill="#f8fafc" stroke="#0b1014" stroke-width="2" />
      </g>

      <!-- Victim upper torso knocked back -->
      <g class="victim-top" transform="translate(292, 66)">
        <rect x="-12" y="2" width="42" height="32" rx="16" fill={killEvent.victimColor} stroke="#0b1014" stroke-width="3" />
        <rect x="4" y="10" width="26" height="14" rx="7" fill="#bae6fd" stroke="#0b1014" stroke-width="2.5" />
      </g>

      <!-- Dramatic slash arc -->
      <path
        class="slash-arc"
        d="M 185 48 Q 258 88 338 142"
        fill="none"
        stroke="#fef2f2"
        stroke-width="6"
        stroke-linecap="round"
      />
      <path
        class="slash-arc red"
        d="M 180 54 Q 255 96 342 148"
        fill="none"
        stroke="#ef4444"
        stroke-width="11"
        stroke-linecap="round"
        opacity="0.72"
      />
    </svg>

    <div class="kill-caption">
      <span class="kill-eyebrow">
        {perspective === 'victim' ? 'DEAD BODY · GHOST PROTOCOL ACTIVE' : 'TARGET ELIMINATED'}
      </span>
      <h2>
        {perspective === 'victim'
          ? `KILLED BY ${killEvent.killerName.toUpperCase()}`
          : `${killEvent.victimName.toUpperCase()} SILENCED`}
      </h2>
    </div>

    <button class="kill-skip-btn" onclick={onDone}>CONTINUE</button>
  </div>
</div>

<style>
  .kill-backdrop {
    position: absolute;
    inset: 0;
    z-index: 22;
    background: rgba(12, 3, 5, 0.94);
    display: grid;
    place-items: center;
    padding: 20px;
    overflow: hidden;
    animation: frame-shake 420ms ease-out;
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
    gap: 12px;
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
  .kill-svg {
    width: min(100%, 460px);
    height: auto;
    overflow: visible;
  }
  .killer-actor {
    animation: killer-lunge 520ms cubic-bezier(0.2, 1.15, 0.3, 1) forwards;
  }
  .victim-top {
    animation: victim-knock 620ms cubic-bezier(0.2, 1, 0.3, 1) forwards;
  }
  .slash-arc {
    stroke-dasharray: 240;
    stroke-dashoffset: 240;
    animation: slash-draw 380ms 120ms ease-out forwards;
  }
  .kill-caption {
    display: grid;
    gap: 4px;
  }
  .kill-eyebrow {
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.14em;
    color: #fca5a5;
  }
  .kill-caption h2 {
    margin: 0;
    font-family: var(--display);
    font-size: clamp(1.75rem, 4.5vw, 2.5rem);
    font-weight: 900;
    color: #ef4444;
    letter-spacing: 0.04em;
    text-shadow: 0 4px 20px rgba(239, 68, 68, 0.55);
  }
  .kill-skip-btn {
    min-height: 36px;
    padding: 8px 16px;
    border: 1px solid rgba(239, 68, 68, 0.5);
    border-radius: 8px;
    background: rgba(44, 10, 14, 0.86);
    color: #fee2e2;
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 700;
    letter-spacing: 0.08em;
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
    0% { transform: translate(72px, 74px) scale(0.95); }
    55% { transform: translate(152px, 74px) scale(1.06); }
    100% { transform: translate(134px, 74px) scale(1); }
  }
  @keyframes victim-knock {
    0% { transform: translate(274px, 74px) rotate(0deg); }
    40% { transform: translate(274px, 74px) rotate(0deg); }
    100% { transform: translate(316px, 42px) rotate(32deg); opacity: 0.85; }
  }
  @keyframes slash-draw {
    to { stroke-dashoffset: 0; }
  }
</style>
