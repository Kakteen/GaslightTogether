<script lang="ts">
  import { onMount } from 'svelte';
  import { PixiWorld, type WorldSnapshot } from './PixiWorld';

  let { snapshot, onMove }: { snapshot: WorldSnapshot; onMove: (dx: number, dy: number) => void } = $props();
  let canvasHost: HTMLDivElement;
  let world: PixiWorld | undefined;

  onMount(() => {
    world = new PixiWorld(canvasHost, onMove);
    void world.mount().then(() => world?.update(snapshot));
    return () => world?.destroy();
  });

  $effect(() => world?.update(snapshot));
</script>

<div class="world" bind:this={canvasHost}></div>

<style>
  .world {
    width: 100%;
    height: 100%;
    min-height: 360px;
    overflow: hidden;
    background: var(--bg, #090e11);
    touch-action: none;
  }
  :global(.world canvas) {
    display: block;
    width: 100%;
    height: 100%;
  }
</style>
