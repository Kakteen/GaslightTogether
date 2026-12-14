<script lang="ts">
  import { onDestroy } from 'svelte';
  import { DEFAULT_TOUCH_CONFIG, type TouchControlConfig } from './themes';

  let {
    config = DEFAULT_TOUCH_CONFIG,
    disabled = false,
    onMove,
    onActiveChange,
  }: {
    config?: TouchControlConfig;
    disabled?: boolean;
    onMove: (dx: number, dy: number) => void;
    onActiveChange?: (active: boolean) => void;
  } = $props();

  let zoneEl: HTMLDivElement | undefined = $state();
  let padEl: HTMLDivElement | undefined = $state();
  let active = $state(false);
  let knobX = $state(0);
  let knobY = $state(0);
  let dynamicOrigin = $state<{ x: number; y: number } | null>(null);
  let dpadDir = $state<{ x: number; y: number }>({ x: 0, y: 0 });
  let pointerId: number | null = null;
  let lastSentAt = 0;
  let sentZero = true;
  let lastDpadSector = '';

  const baseSize = $derived(Math.round(114 * config.stickScale));
  const knobSize = $derived(Math.round(44 * config.stickScale));
  const maxRadius = $derived(Math.round(38 * config.stickScale));
  const deadzonePx = $derived(config.deadzone);
  const isRightStick = $derived(config.handedness === 'right-stick');
  const alwaysVisible = $derived(config.mode === 'always');

  function triggerHaptic(ms = 8) {
    if (!config.haptics) return;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    } catch {
      // Ignore vibration restrictions in browsers/iframes
    }
  }

  function resetStick() {
    const wasActive = active || pointerId !== null;
    pointerId = null;
    active = false;
    knobX = 0;
    knobY = 0;
    dynamicOrigin = null;
    dpadDir = { x: 0, y: 0 };
    lastDpadSector = '';
    if (wasActive) {
      onActiveChange?.(false);
      if (!sentZero) {
        sentZero = true;
        onMove(0, 0);
      }
    }
  }

  function updateAnalogFromPoint(clientX: number, clientY: number, forceSend = false) {
    let cx: number;
    let cy: number;
    if (config.style === 'dynamic' && dynamicOrigin) {
      cx = dynamicOrigin.x;
      cy = dynamicOrigin.y;
    } else if (padEl) {
      const rect = padEl.getBoundingClientRect();
      cx = rect.left + rect.width / 2;
      cy = rect.top + rect.height / 2;
    } else {
      return;
    }

    const rawX = clientX - cx;
    const rawY = clientY - cy;
    const dist = Math.hypot(rawX, rawY);

    if (dist <= deadzonePx) {
      knobX = rawX;
      knobY = rawY;
      if (!sentZero) {
        sentZero = true;
        onMove(0, 0);
      }
      return;
    }

    const clamped = Math.min(dist, maxRadius);
    const nx = rawX / dist;
    const ny = rawY / dist;
    knobX = nx * clamped;
    knobY = ny * clamped;

    const now = performance.now();
    if (forceSend || sentZero || now - lastSentAt >= 30) {
      lastSentAt = now;
      sentZero = false;
      onMove(nx, ny);
    }
  }

  function updateDpadFromPoint(clientX: number, clientY: number, forceSend = false) {
    if (!padEl) return;
    const rect = padEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const rawX = clientX - cx;
    const rawY = clientY - cy;
    const dist = Math.hypot(rawX, rawY);

    if (dist <= Math.max(8, deadzonePx)) {
      dpadDir = { x: 0, y: 0 };
      lastDpadSector = '';
      if (!sentZero) {
        sentZero = true;
        onMove(0, 0);
      }
      return;
    }

    // Snap angle to 8 directions (45° increments)
    const angle = Math.atan2(rawY, rawX);
    const sectorIdx = Math.round(angle / (Math.PI / 4));
    const snappedAngle = sectorIdx * (Math.PI / 4);
    const nx = Number(Math.cos(snappedAngle).toFixed(4));
    const ny = Number(Math.sin(snappedAngle).toFixed(4));
    const sectorKey = `${sectorIdx}`;

    dpadDir = {
      x: Math.abs(nx) < 0.25 ? 0 : Math.sign(nx),
      y: Math.abs(ny) < 0.25 ? 0 : Math.sign(ny),
    };

    if (sectorKey !== lastDpadSector) {
      lastDpadSector = sectorKey;
      triggerHaptic(6);
    }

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
    triggerHaptic(10);

    const captureTarget = config.style === 'dynamic' ? zoneEl : padEl;
    captureTarget?.setPointerCapture(event.pointerId);

    if (config.style === 'dynamic' && zoneEl) {
      const zRect = zoneEl.getBoundingClientRect();
      const padHalf = baseSize / 2;
      const minX = zRect.left + padHalf + 4;
      const maxX = Math.max(minX, zRect.right - padHalf - 4);
      const minY = zRect.top + padHalf + 4;
      const maxY = Math.max(minY, zRect.bottom - padHalf - 4);
      dynamicOrigin = {
        x: Math.min(maxX, Math.max(minX, event.clientX)),
        y: Math.min(maxY, Math.max(minY, event.clientY)),
      };
      updateAnalogFromPoint(event.clientX, event.clientY, true);
    } else if (config.style === 'dpad') {
      updateDpadFromPoint(event.clientX, event.clientY, true);
    } else {
      updateAnalogFromPoint(event.clientX, event.clientY, true);
    }
  }

  function handlePointerMove(event: PointerEvent) {
    if (!active || event.pointerId !== pointerId) return;
    if (disabled) {
      resetStick();
      return;
    }
    event.stopPropagation();
    if (config.style === 'dpad') {
      updateDpadFromPoint(event.clientX, event.clientY);
    } else {
      updateAnalogFromPoint(event.clientX, event.clientY);
    }
  }

  function handlePointerUp(event: PointerEvent) {
    if (event.pointerId !== pointerId) return;
    event.stopPropagation();
    const captureTarget = config.style === 'dynamic' ? zoneEl : padEl;
    if (captureTarget?.hasPointerCapture(event.pointerId)) {
      captureTarget.releasePointerCapture(event.pointerId);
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

{#if config.style === 'dynamic'}
  <div
    bind:this={zoneEl}
    class="dynamic-touch-zone"
    class:auto-only={!alwaysVisible}
    class:right-side={isRightStick}
    class:disabled
    style={`--pad-opacity:${config.opacity}`}
    role="application"
    aria-label="Floating touch movement area"
    onpointerdown={handlePointerDown}
    onpointermove={handlePointerMove}
    onpointerup={handlePointerUp}
    onpointercancel={handlePointerUp}
    onlostpointercapture={resetStick}
  >
    <div
      class="touch-joystick dynamic-pad"
      class:active
      class:floating-anchored={Boolean(dynamicOrigin)}
      style={dynamicOrigin && zoneEl
        ? `width:${baseSize}px;height:${baseSize}px;left:${dynamicOrigin.x - zoneEl.getBoundingClientRect().left}px;top:${dynamicOrigin.y - zoneEl.getBoundingClientRect().top}px;transform:translate(-50%, -50%)`
        : `width:${baseSize}px;height:${baseSize}px;`}
    >
      <div class="joystick-ring" aria-hidden="true"></div>
      <div
        class="joystick-knob"
        style={`width:${knobSize}px;height:${knobSize}px;transform: translate(calc(-50% + ${knobX}px), calc(-50% + ${knobY}px))`}
        aria-hidden="true"
      ></div>
    </div>
  </div>
{:else if config.style === 'dpad'}
  <div
    bind:this={padEl}
    class="touch-dpad"
    class:auto-only={!alwaysVisible}
    class:right-side={isRightStick}
    class:active
    class:disabled
    style={`width:${baseSize}px;height:${baseSize}px;opacity:${config.opacity}`}
    role="application"
    aria-label="8-way directional movement pad"
    onpointerdown={handlePointerDown}
    onpointermove={handlePointerMove}
    onpointerup={handlePointerUp}
    onpointercancel={handlePointerUp}
    onlostpointercapture={resetStick}
  >
    <span class="dpad-arm up" class:lit={dpadDir.y < 0} aria-hidden="true">▲</span>
    <span class="dpad-arm right" class:lit={dpadDir.x > 0} aria-hidden="true">▶</span>
    <span class="dpad-arm down" class:lit={dpadDir.y > 0} aria-hidden="true">▼</span>
    <span class="dpad-arm left" class:lit={dpadDir.x < 0} aria-hidden="true">◀</span>
    <span class="dpad-hub" aria-hidden="true"></span>
  </div>
{:else}
  <div
    bind:this={padEl}
    class="touch-joystick fixed-pad"
    class:auto-only={!alwaysVisible}
    class:right-side={isRightStick}
    class:active
    class:disabled
    style={`width:${baseSize}px;height:${baseSize}px;opacity:${config.opacity}`}
    role="application"
    aria-label="Fixed analog movement joystick"
    onpointerdown={handlePointerDown}
    onpointermove={handlePointerMove}
    onpointerup={handlePointerUp}
    onpointercancel={handlePointerUp}
    onlostpointercapture={resetStick}
  >
    <div class="joystick-ring" aria-hidden="true"></div>
    <div
      class="joystick-knob"
      style={`width:${knobSize}px;height:${knobSize}px;transform: translate(calc(-50% + ${knobX}px), calc(-50% + ${knobY}px))`}
      aria-hidden="true"
    ></div>
  </div>
{/if}

<style>
  .dynamic-touch-zone {
    position: absolute;
    left: 0;
    bottom: 0;
    width: min(44%, 340px);
    height: min(56%, 340px);
    z-index: 6;
    touch-action: none;
    user-select: none;
  }
  .dynamic-touch-zone.right-side {
    left: auto;
    right: 0;
  }
  .dynamic-touch-zone.disabled {
    pointer-events: none;
    opacity: 0.3;
  }

  .touch-joystick {
    position: absolute;
    left: 16px;
    bottom: 16px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--panel) 84%, transparent);
    border: 1.5px solid color-mix(in srgb, var(--line) 85%, #ffffff 15%);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.35);
    backdrop-filter: blur(6px);
    z-index: 6;
    touch-action: none;
    user-select: none;
    cursor: grab;
  }

  .dynamic-pad {
    opacity: calc(var(--pad-opacity, 0.88) * 0.56);
    pointer-events: none;
    transition: opacity 120ms ease;
  }
  .right-side .dynamic-pad:not(.floating-anchored) {
    left: auto;
    right: 16px;
  }
  .dynamic-pad.floating-anchored {
    bottom: auto;
    opacity: var(--pad-opacity, 0.88);
  }

  .fixed-pad.right-side {
    left: auto;
    right: 16px;
  }

  .touch-joystick.disabled,
  .touch-dpad.disabled {
    opacity: 0.32 !important;
    pointer-events: none;
  }

  .joystick-ring {
    position: absolute;
    inset: 14%;
    border-radius: 50%;
    border: 1px dashed color-mix(in srgb, var(--text-strong) 25%, transparent);
    pointer-events: none;
  }

  .joystick-knob {
    position: absolute;
    left: 50%;
    top: 50%;
    border-radius: 50%;
    background: color-mix(in srgb, var(--text-strong) 88%, var(--surface));
    border: 2px solid var(--bg);
    box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
    pointer-events: none;
  }

  .touch-joystick.active .joystick-knob {
    background: var(--acid);
  }

  .touch-dpad {
    position: absolute;
    left: 16px;
    bottom: 16px;
    z-index: 6;
    border-radius: 24px;
    background: color-mix(in srgb, var(--panel) 86%, transparent);
    border: 1.5px solid var(--line);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.36);
    backdrop-filter: blur(6px);
    touch-action: none;
    user-select: none;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    grid-template-rows: repeat(3, 1fr);
    padding: 6px;
    gap: 4px;
  }
  .touch-dpad.right-side {
    left: auto;
    right: 16px;
  }
  .dpad-arm {
    display: grid;
    place-items: center;
    border-radius: 10px;
    background: var(--surface);
    border: 1px solid var(--line);
    color: var(--muted);
    font-size: 12px;
    pointer-events: none;
    transition: background-color 80ms ease, color 80ms ease, border-color 80ms ease;
  }
  .dpad-arm.up {
    grid-column: 2;
    grid-row: 1;
  }
  .dpad-arm.right {
    grid-column: 3;
    grid-row: 2;
  }
  .dpad-arm.down {
    grid-column: 2;
    grid-row: 3;
  }
  .dpad-arm.left {
    grid-column: 1;
    grid-row: 2;
  }
  .dpad-arm.lit {
    background: var(--acid);
    border-color: var(--acid);
    color: var(--accent-text);
  }
  .dpad-hub {
    grid-column: 2;
    grid-row: 2;
    border-radius: 8px;
    background: var(--input-bg);
    border: 1px solid var(--line);
  }

  @media (hover: hover) and (pointer: fine) {
    .auto-only {
      display: none;
    }
  }

  @media (max-width: 640px) {
    .touch-joystick,
    .touch-dpad {
      left: 12px;
      bottom: 12px;
    }
    .right-side .dynamic-pad:not(.floating-anchored),
    .fixed-pad.right-side,
    .touch-dpad.right-side {
      left: auto;
      right: 12px;
    }
  }
</style>
