<script lang="ts">
  let {
    color = '#4cc9a5',
    alive = true,
    size = 28,
    ally = false,
  }: {
    color?: string;
    alive?: boolean;
    size?: number;
    ally?: boolean;
  } = $props();
</script>

<svg
  width={size}
  height={Math.round(size * 1.18)}
  viewBox="0 0 34 40"
  class="crew-avatar"
  class:ghost={!alive}
  aria-hidden="true"
>
  {#if alive}
    <rect x="2" y="13" width="8" height="15" rx="4" fill={color} opacity="0.72" stroke="#0b1014" stroke-width="2" />
    <rect x="9" y="26" width="8" height="10" rx="3.5" fill={color} opacity="0.82" stroke="#0b1014" stroke-width="2" />
    <rect x="19" y="26" width="8" height="10" rx="3.5" fill={color} stroke="#0b1014" stroke-width="2" />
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
    <rect x="15" y="9.5" width="15" height="8" rx="4" fill="#9ed7e0" stroke="#0b1014" stroke-width="1.8" />
    <rect x="17.5" y="11" width="8.5" height="2.4" rx="1.2" fill="#ecfeff" opacity="0.9" />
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
  }
  .crew-avatar.ghost {
    filter: saturate(0.7);
  }
</style>
