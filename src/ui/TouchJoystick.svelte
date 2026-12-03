<script lang="ts">
  let {
    disabled = false,
    alwaysVisible = false,
    onMove,
  }: {
    disabled?: boolean;
    alwaysVisible?: boolean;
    onMove: (dx: number, dy: number) => void;
  } = $props();

  let baseEl: HTMLDivElement | undefined = $state();
  let activePointerId: number | null = $state(null);
  let knobX = $state(0);
  let knobY = $state(0);
  let lastSentAt = 0;
  let lastAngle = 0;
  let wasMoving = false;

  const MAX_RADIUS = 38;
  const DEADZONE = 6;

  function resetStick() {
    activePointerId = null;
    knobX = 0;
    knobY = 0;
    if (wasMoving) {
      wasMoving = false;
      onMove(0, 0);
    }
  }

  $effect(() => {
    if (disabled) resetStick();
  });

  function updateFromPointer(clientX: number, clientY: number, force = false) {
    if (!baseEl || disabled) return;
    const rect = baseEl.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const rawDx = clientX - centerX;
    const rawDy = clientY - centerY;
    const dist = Math.hypot(rawDx, rawDy);

    if (dist < DEADZONE) {
      knobX = rawDx;
      knobY = rawDy;
      if (wasMoving) {
        wasMoving = false;
        onMove(0, 0);
      }
      return;
    }

    const clamped = Math.min(dist, MAX_RADIUS);
    const nx = rawDx / dist;
    const ny = rawDy / dist;
    knobX = nx * clamped;
    knobY = ny * clamped;

    const now = performance.now();
    const angle = Math.atan2(ny, nx);
    const angleDiff = Math.abs(angle - lastAngle);
    if (force || !wasMoving || now - lastSentAt >= 42 || angleDiff > 0.08) {
      lastSentAt = now;
      lastAngle = angle;
      wasMoving = true;
      onMove(Number((nx * (clamped / MAX_RADIUS)).toFixed(3)), Number((ny * (clamped / MAX_RADIUS)).toFixed(3)));
    }
  }

  function handlePointerDown(event: PointerEvent) {
    event.stopPropagation();
    if (disabled) return;
    event.preventDefault();
    activePointerId = event.pointerId;
    baseEl?.setPointerCapture(event.pointerId);
    updateFromPointer(event.clientX, event.clientY, true);
  }

  function handlePointerMove(event: PointerEvent) {
    if (activePointerId !== event.pointerId) return;
    event.stopPropagation();
    event.preventDefault();
    updateFromPointer(event.clientX, event.clientY);
  }

  function handlePointerUp(event: PointerEvent) {
    if (activePointerId !== event.pointerId) return;
    event.stopPropagation();
    if (baseEl?.hasPointerCapture(event.pointerId)) {
      baseEl.releasePointerCapture(event.pointerId);
    }
    resetStick();
  }
</script>

<div
  class="touch-joystick"
  class:auto-only={!alwaysVisible}
  class:active={activePointerId !== null}
  class:disabled
  role="application"
  aria-label="Virtual movement joystick"
  bind:this={baseEl}
  onpointerdown={handlePointerDown}
  onpointermove={handlePointerMove}
  onpointerup={handlePointerUp}
  onpointercancel={handlePointerUp}
  onlostpointercapture={resetStick}
>
  <div class="joystick-ring" aria-hidden="true"></div>
  <div
    class="joystick-knob"
    style={`transform: translate(${knobX}px, ${knobY}px)`}
    aria-hidden="true"
  ></div>
</div>

<style>
  .touch-joystick {
    position: absolute;
    left: 16px;
    bottom: 16px;
    z-index: 4;
    width: 118px;
    height: 118px;
    border-radius: 50%;
    border: 2px solid rgba(213, 223, 230, 0.34);
    background: radial-gradient(circle, rgba(22, 31, 38, 0.56) 0%, rgba(12, 18, 24, 0.78) 100%);
    box-shadow: 0 8px 26px rgba(0, 0, 0, 0.45);
    display: grid;
    place-items: center;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }

  .touch-joystick.disabled {
    opacity: 0.32;
    pointer-events: none;
  }

  .joystick-ring {
    width: 74px;
    height: 74px;
    border-radius: 50%;
    border: 1px dashed rgba(213, 223, 230, 0.25);
    pointer-events: none;
  }

  .joystick-knob {
    position: absolute;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    border: 2.5px solid #e2ecf2;
    background: radial-gradient(circle at 35% 32%, #4a5a68 0%, #1d2730 100%);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.6);
    pointer-events: none;
    transition: transform 0.04s linear;
  }

  .touch-joystick.active .joystick-knob {
    border-color: var(--acid);
    box-shadow:
      0 4px 14px rgba(0, 0, 0, 0.65),
      0 0 0 3px rgba(195, 239, 121, 0.28);
    transition: none;
  }

  @media (max-width: 860px) {
    .touch-joystick {
      left: 10px;
      bottom: 10px;
      width: 102px;
      height: 102px;
    }
    .joystick-ring {
      width: 64px;
      height: 64px;
    }
    .joystick-knob {
      width: 42px;
      height: 42px;
    }
  }

  @media (min-width: 861px) and (hover: hover) and (pointer: fine) {
    .touch-joystick.auto-only {
      display: none;
    }
  }
</style>
