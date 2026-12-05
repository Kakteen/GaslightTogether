<script lang="ts">
  import { onDestroy } from 'svelte';

  let {
    alwaysVisible = false,
    disabled = false,
    onMove,
    onActiveChange,
  }: {
    alwaysVisible?: boolean;
    disabled?: boolean;
    onMove: (dx: number, dy: number) => void;
    onActiveChange?: (active: boolean) => void;
  } = $props();

  let padEl: HTMLDivElement | undefined = $state();
  let active = $state(false);
  let knobX = $state(0);
  let knobY = $state(0);
  let pointerId: number | null = null;
  let lastSentAt = 0;
  let sentZero = true;

  const MAX_RADIUS = 38;
  const DEADZONE = 6;

  function resetStick() {
    const wasActive = active || pointerId !== null;
    pointerId = null;
    active = false;
    knobX = 0;
    knobY = 0;
    if (wasActive) {
      onActiveChange?.(false);
      if (!sentZero) {
        sentZero = true;
        onMove(0, 0);
      }
    }
  }

  function updateFromPointer(clientX: number, clientY: number, forceSend = false) {
    if (!padEl) return;
    const rect = padEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rawX = clientX - cx;
    const rawY = clientY - cy;
    const dist = Math.hypot(rawX, rawY);

    if (dist <= DEADZONE) {
      knobX = rawX;
      knobY = rawY;
      if (!sentZero) {
        sentZero = true;
        onMove(0, 0);
      }
      return;
    }

    const clamped = Math.min(dist, MAX_RADIUS);
    const nx = rawX / dist;
    const ny = rawY / dist;
    knobX = nx * clamped;
    knobY = ny * clamped;

    const now = performance.now();
    if (forceSend || sentZero || now - lastSentAt >= 32) {
      lastSentAt = now;
      sentZero = false;
      onMove(nx, ny);
    }
  }

  function handlePointerDown(event: PointerEvent) {
    if (disabled || pointerId !== null) return;
    event.stopPropagation();
    event.preventDefault();
    pointerId = event.pointerId;
    active = true;
    onActiveChange?.(true);
    padEl?.setPointerCapture(event.pointerId);
    updateFromPointer(event.clientX, event.clientY, true);
  }

  function handlePointerMove(event: PointerEvent) {
    if (!active || event.pointerId !== pointerId) return;
    if (disabled) {
      resetStick();
      return;
    }
    event.stopPropagation();
    updateFromPointer(event.clientX, event.clientY);
  }

  function handlePointerUp(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    event.stopPropagation();
    if (padEl?.hasPointerCapture(event.pointerId)) {
      padEl.releasePointerCapture(event.pointerId);
    }
    resetStick();
  }

  $effect(() => {
    if (disabled) resetStick();
  });

  onDestroy(() => {
    resetStick();
  });
</script>

<svelte:window onblur={resetStick} />

<div
  bind:this={padEl}
  class="touch-joystick"
  class:auto-only={!alwaysVisible}
  class:active
  class:disabled
  role="application"
  aria-label="Virtual movement joystick"
  onpointerdown={handlePointerDown}
  onpointermove={handlePointerMove}
  onpointerup={handlePointerUp}
  onpointercancel={handlePointerUp}
  onlostpointercapture={resetStick}
>
  <div class="joystick-ring" aria-hidden="true"></div>
  <div
    class="joystick-knob"
    style={`transform: translate(calc(-50% + ${knobX}px), calc(-50% + ${knobY}px))`}
    aria-hidden="true"
  ></div>
</div>

<style>
  .touch-joystick {
    position: absolute;
    left: 16px;
    bottom: 16px;
    width: 118px;
    height: 118px;
    border-radius: 50%;
    background: rgba(12, 18, 24, 0.56);
    border: 2px solid rgba(220, 232, 240, 0.28);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
    backdrop-filter: blur(4px);
    z-index: 6;
    touch-action: none;
    user-select: none;
    cursor: grab;
  }

  .touch-joystick.disabled {
    opacity: 0.4;
    pointer-events: none;
  }

  .joystick-ring {
    position: absolute;
    inset: 16px;
    border-radius: 50%;
    border: 1.5px dashed rgba(220, 232, 240, 0.25);
    pointer-events: none;
  }

  .joystick-knob {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 46px;
    height: 46px;
    border-radius: 50%;
    background: radial-gradient(circle at 32% 30%, #f4f8fb, #9eb2c2);
    border: 2px solid rgba(10, 14, 18, 0.85);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.45);
    pointer-events: none;
  }

  .touch-joystick.active .joystick-knob {
    background: radial-gradient(circle at 32% 30%, #ffffff, #74e0b8);
  }

  @media (hover: hover) and (pointer: fine) {
    .touch-joystick.auto-only {
      display: none;
    }
  }

  @media (max-width: 640px) {
    .touch-joystick {
      left: 12px;
      bottom: 12px;
      width: 104px;
      height: 104px;
    }

    .joystick-knob {
      width: 40px;
      height: 40px;
    }
  }
</style>
