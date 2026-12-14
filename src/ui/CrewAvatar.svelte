<script lang="ts">
  import type { CosmeticLoadout } from '../game/types';

  let {
    color = '#4cc9a5',
    cosmetics,
    alive = true,
    size = 28,
    ally = false,
  }: {
    color?: string;
    cosmetics?: CosmeticLoadout;
    alive?: boolean;
    size?: number;
    ally?: boolean;
  } = $props();

  const hat = $derived(cosmetics?.hat ?? 'none');
  const visor = $derived(cosmetics?.visor ?? 'none');
  const skin = $derived(cosmetics?.skin ?? 'none');
  const pet = $derived(cosmetics?.pet ?? 'none');
</script>

<svg
  width={size}
  height={Math.round(size * 1.24)}
  viewBox="-4 -10 46 50"
  class="crew-avatar"
  class:ghost={!alive}
  aria-hidden="true"
>
  {#if alive}
    <!-- Backpack -->
    <rect x="2" y="13" width="8" height="15" rx="4" fill={color} opacity="0.72" stroke="#0b1014" stroke-width="2" />
    <!-- Legs -->
    <rect x="9" y="26" width="8" height="10" rx="3.5" fill={color} opacity="0.82" stroke="#0b1014" stroke-width="2" />
    <rect x="19" y="26" width="8" height="10" rx="3.5" fill={color} stroke="#0b1014" stroke-width="2" />
    <!-- Bean body -->
    <rect
      x="7"
      y="4"
      width="22"
      height="26"
      rx="11"
      fill={color}
      stroke={ally ? '#f06b55' : '#0b1014'}
      stroke-width={ally ? '2.5' : '2'}
    />

    <!-- Skin overlay -->
    {#if skin === 'mechanic'}
      <rect x="8.5" y="17" width="19" height="12" rx="4" fill="#2563eb" opacity="0.92" />
      <rect x="14" y="15.5" width="8" height="5" rx="1.5" fill="#60a5fa" />
    {:else if skin === 'security'}
      <rect x="8.5" y="16" width="19" height="13" rx="4" fill="#1e293b" opacity="0.95" />
      <circle cx="22.5" cy="20.5" r="2.2" fill="#facc15" />
    {:else if skin === 'med-coat'}
      <rect x="8" y="16" width="20" height="13" rx="4" fill="#f1f5f9" opacity="0.96" />
      <rect x="16.5" y="16" width="3" height="12" fill="#38bdf8" opacity="0.65" />
    {:else if skin === 'hazmat'}
      <rect x="8" y="17" width="20" height="12" rx="4" fill="#eab308" opacity="0.92" />
      <rect x="9" y="21" width="18" height="3" fill="#1f2937" />
    {:else if skin === 'explorer-vest'}
      <rect x="8.5" y="17" width="19" height="12" rx="4" fill="#785a3a" opacity="0.95" />
      <rect x="11" y="20" width="5" height="4" rx="1" fill="#b48a5a" />
      <rect x="20" y="20" width="5" height="4" rx="1" fill="#b48a5a" />
    {:else if skin === 'suit-tux'}
      <rect x="8" y="16" width="20" height="13" rx="4" fill="#111827" opacity="0.96" />
      <polygon points="15,16 21,16 18,24" fill="#f8fafc" />
      <circle cx="18" cy="18" r="1.8" fill="#ef4444" />
    {:else if skin === 'captain'}
      <rect x="8" y="16" width="20" height="13" rx="4" fill="#1e3a8a" opacity="0.96" />
      <rect x="8.5" y="16" width="5" height="2.6" rx="1" fill="#facc15" />
      <rect x="22.5" y="16" width="5" height="2.6" rx="1" fill="#facc15" />
    {:else if skin === 'cyber-armor'}
      <rect x="8" y="16" width="20" height="13" rx="4" fill="#0f172a" opacity="0.96" />
      <rect x="12" y="19" width="12" height="4" rx="2" fill="#38bdf8" />
    {/if}

    <!-- Visor -->
    <rect x="15" y="9.5" width="15" height="8" rx="4" fill="#9ed7e0" stroke="#0b1014" stroke-width="1.8" />
    <rect x="17.5" y="11" width="8.5" height="2.4" rx="1.2" fill="#ecfeff" opacity="0.9" />

    <!-- Visor accessory -->
    {#if visor === 'shades'}
      <rect x="15.5" y="10.2" width="14" height="6" rx="2.2" fill="#090d12" stroke="#334155" stroke-width="1.1" />
    {:else if visor === 'bandage'}
      <rect x="10.5" y="15" width="8" height="3.2" rx="1" fill="#fde68a" stroke="#92400e" stroke-width="0.9" />
    {:else if visor === 'blush'}
      <ellipse cx="16.5" cy="18.2" rx="2.5" ry="1.3" fill="#fb7185" opacity="0.88" />
      <ellipse cx="27.5" cy="18.2" rx="2.5" ry="1.3" fill="#fb7185" opacity="0.88" />
    {:else if visor === 'mask'}
      <rect x="16" y="14.5" width="12.5" height="6" rx="2.2" fill="#2dd4bf" stroke="#0f172a" stroke-width="1" />
    {:else if visor === 'cyber-visor'}
      <rect x="14.5" y="10" width="16" height="6.2" rx="2.5" fill="#0284c7" stroke="#7dd3fc" stroke-width="1.2" />
      <rect x="17" y="12.2" width="9.5" height="1.6" rx="0.8" fill="#e0f2fe" />
    {:else if visor === 'scanner-hud'}
      <rect x="21" y="9" width="9.5" height="6.8" rx="1.8" fill="#ef4444" opacity="0.82" stroke="#fca5a5" stroke-width="1" />
    {:else if visor === 'monocle'}
      <circle cx="24" cy="13.5" r="4.2" fill="none" stroke="#facc15" stroke-width="1.6" />
    {:else if visor === 'star-glasses'}
      <circle cx="19" cy="13.5" r="3.4" fill="#facc15" stroke="#0b1012" stroke-width="1.1" />
      <circle cx="26" cy="13.5" r="3.4" fill="#facc15" stroke="#0b1012" stroke-width="1.1" />
    {/if}

    <!-- Hat -->
    {#if hat === 'astronaut-cap'}
      <rect x="10" y="0" width="16" height="6" rx="3" fill="#e2e8f0" stroke="#0b1012" stroke-width="1.5" />
    {:else if hat === 'leaf'}
      <line x1="18" y1="5" x2="18" y2="-4" stroke="#15803d" stroke-width="2" />
      <ellipse cx="22.5" cy="-4.5" rx="5.5" ry="2.8" fill="#4ade80" stroke="#0b1012" stroke-width="1.2" />
    {:else if hat === 'chef'}
      <rect x="11" y="-1" width="14" height="6" rx="2" fill="#f8fafc" stroke="#0b1012" stroke-width="1.4" />
      <circle cx="13.5" cy="-3.5" r="4.5" fill="#f8fafc" stroke="#0b1012" stroke-width="1.3" />
      <circle cx="22.5" cy="-3.5" r="4.5" fill="#f8fafc" stroke="#0b1012" stroke-width="1.3" />
      <circle cx="18" cy="-5.5" r="5" fill="#ffffff" stroke="#0b1012" stroke-width="1.3" />
    {:else if hat === 'antenna'}
      <line x1="18" y1="4.5" x2="18" y2="-5.5" stroke="#94a3b8" stroke-width="2" />
      <circle cx="18" cy="-6.5" r="3" fill="#38bdf8" stroke="#0b1012" stroke-width="1.2" />
    {:else if hat === 'mini-crew'}
      <rect x="13" y="-6.5" width="10" height="11" rx="5" fill={color} stroke="#0b1012" stroke-width="1.4" />
      <rect x="17" y="-4" width="6" height="3.5" rx="1.5" fill="#9ed7e0" />
    {:else if hat === 'cherry'}
      <polyline points="18,4.5 14.5,-4.5 22,-2.5" fill="none" stroke="#15803d" stroke-width="1.6" />
      <circle cx="14.5" cy="-4.5" r="3.2" fill="#ef4444" stroke="#0b1012" stroke-width="1.1" />
      <circle cx="22" cy="-2.5" r="3.2" fill="#dc2626" stroke="#0b1012" stroke-width="1.1" />
    {:else if hat === 'explorer'}
      <ellipse cx="18" cy="3" rx="13" ry="3.2" fill="#a16207" stroke="#0b1012" stroke-width="1.4" />
      <rect x="11" y="-3" width="14" height="6.5" rx="3" fill="#ca8a04" stroke="#0b1012" stroke-width="1.4" />
    {:else if hat === 'halo'}
      <ellipse cx="18" cy="-3.5" rx="9" ry="2.8" fill="none" stroke="#fde047" stroke-width="2.5" />
    {:else if hat === 'plasma-crest'}
      <polygon points="12,5 16,-5 20,-1 24,-6 25,5" fill="#38bdf8" stroke="#0b1012" stroke-width="1.4" />
    {:else if hat === 'visor-horn'}
      <polygon points="10,5 7,-5 15,2" fill="#f8fafc" stroke="#0b1012" stroke-width="1.2" />
      <polygon points="26,5 29,-5 21,2" fill="#f8fafc" stroke="#0b1012" stroke-width="1.2" />
    {:else if hat === 'viking'}
      <rect x="9" y="-2" width="18" height="7" rx="4" fill="#64748b" stroke="#0b1012" stroke-width="1.5" />
      <polygon points="10,1 4,-6 11,-2" fill="#f8fafc" stroke="#0b1012" stroke-width="1.2" />
      <polygon points="26,1 32,-6 25,-2" fill="#f8fafc" stroke="#0b1012" stroke-width="1.2" />
    {:else if hat === 'top-hat'}
      <rect x="7" y="2" width="22" height="3" rx="1" fill="#111827" stroke="#0b1012" stroke-width="1.2" />
      <rect x="11" y="-8" width="14" height="10" rx="2" fill="#1f2937" stroke="#0b1012" stroke-width="1.4" />
      <rect x="11" y="0" width="14" height="2" fill="#ef4444" />
    {:else if hat === 'captain-cap'}
      <rect x="8" y="-2" width="20" height="7" rx="3" fill="#1e3a8a" stroke="#0b1012" stroke-width="1.5" />
      <rect x="8" y="3" width="20" height="2.4" fill="#0f172a" />
      <circle cx="18" cy="0.5" r="2.2" fill="#facc15" />
    {:else if hat === 'crown'}
      <polygon points="9,5 9,-4 14,0 18,-6 22,0 27,-4 27,5" fill="#facc15" stroke="#0b1012" stroke-width="1.5" stroke-linejoin="round" />
      <circle cx="18" cy="1" r="1.8" fill="#ef4444" />
    {/if}

    <!-- Pet beside feet -->
    {#if pet === 'mini-bot'}
      <rect x="29" y="24" width="10" height="9" rx="2" fill="#64748b" stroke="#0b1012" stroke-width="1.3" />
      <rect x="31" y="26.5" width="6" height="2.6" fill="#38bdf8" />
    {:else if pet === 'slime-blob'}
      <rect x="29" y="26" width="11" height="8" rx="4" fill="#4ade80" stroke="#0b1012" stroke-width="1.3" />
      <circle cx="32.5" cy="29.5" r="1.1" fill="#0f172a" />
      <circle cx="36.5" cy="29.5" r="1.1" fill="#0f172a" />
    {:else if pet === 'squig-alien'}
      <circle cx="34.5" cy="29.5" r="5.2" fill="#a855f7" stroke="#0b1012" stroke-width="1.3" />
      <circle cx="34.5" cy="29" r="2.2" fill="#f8fafc" />
      <circle cx="34.5" cy="29" r="1" fill="#0f172a" />
    {:else if pet === 'astro-pup'}
      <rect x="29" y="26" width="11" height="7.5" rx="3.5" fill="#f59e0b" stroke="#0b1012" stroke-width="1.3" />
      <circle cx="32.5" cy="29" r="1" fill="#0f172a" />
      <circle cx="36.5" cy="29" r="1" fill="#0f172a" />
    {:else if pet === 'ufo-drone'}
      <ellipse cx="34.5" cy="29.5" rx="6.5" ry="2.8" fill="#94a3b8" stroke="#0b1012" stroke-width="1.2" />
      <circle cx="34.5" cy="27.8" r="3" fill="#38bdf8" stroke="#0b1012" stroke-width="1.1" />
    {/if}
  {:else}
    <rect x="3" y="13" width="7" height="13" rx="3.5" fill={color} opacity="0.45" />
    <path
      d="M7 15 Q7 4 18 4 Q29 4 29 15 L29 33 L23.5 29 L18 34 L12.5 29 L7 33 Z"
      fill={color}
      opacity="0.52"
      stroke={ally ? '#f06b55' : '#0b1014'}
      stroke-width="1.6"
    />
    <rect x="15" y="10" width="13" height="7" rx="3.5" fill="#bae6fd" opacity="0.7" />
  {/if}
</svg>

<style>
  .crew-avatar {
    flex-shrink: 0;
    display: block;
    overflow: visible;
  }
  .crew-avatar.ghost {
    filter: saturate(0.7);
  }
</style>
