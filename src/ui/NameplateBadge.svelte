<script lang="ts">
  import { getCosmeticItem } from '../game/cosmetics';
  import type { CosmeticLoadout } from '../game/types';
  import CrewAvatar from './CrewAvatar.svelte';

  let {
    name,
    color = '#4cc9a5',
    cosmetics,
    alive = true,
    ally = false,
    subtitle = '',
    size = 30,
  }: {
    name: string;
    color?: string;
    cosmetics?: CosmeticLoadout;
    alive?: boolean;
    ally?: boolean;
    subtitle?: string;
    size?: number;
  } = $props();

  const nameplate = $derived(getCosmeticItem('nameplate', cosmetics?.nameplate ?? 'default'));
  const bgStyle = $derived(
    nameplate
      ? `background: linear-gradient(125deg, ${nameplate.accent}, ${nameplate.secondary});`
      : 'background: linear-gradient(125deg, #1b2836, #283a4e);',
  );
</script>

<div class="nameplate-card" class:dead={!alive} style={bgStyle}>
  <div class="nameplate-pattern" aria-hidden="true"></div>
  <CrewAvatar {color} {cosmetics} {alive} {ally} {size} />
  <div class="nameplate-text">
    <span class="nameplate-name">{name}</span>
    {#if subtitle}
      <span class="nameplate-sub">{subtitle}</span>
    {/if}
  </div>
</div>

<style>
  .nameplate-card {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 12px;
    border-radius: 10px;
    border: 2px solid rgba(255, 255, 255, 0.14);
    overflow: hidden;
    min-width: 0;
  }
  .nameplate-card.dead {
    opacity: 0.62;
    filter: grayscale(0.35);
  }
  .nameplate-pattern {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(circle at 85% 30%, rgba(255, 255, 255, 0.16), transparent 55%),
      linear-gradient(90deg, rgba(6, 10, 16, 0.45), transparent 65%);
    pointer-events: none;
  }
  .nameplate-text {
    position: relative;
    z-index: 1;
    display: grid;
    min-width: 0;
  }
  .nameplate-name {
    font-weight: 800;
    font-size: 0.92rem;
    color: #f8fafc;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nameplate-sub {
    font-size: 0.7rem;
    font-weight: 700;
    color: rgba(241, 245, 249, 0.8);
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
</style>
