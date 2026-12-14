<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { TaskPoint } from '../game/map';
  import { playUiTone } from './sound';

  let {
    task,
    playerColor = '#4cc9a5',
    onComplete,
    onClose,
  }: {
    task: TaskPoint;
    playerColor?: string;
    onComplete: (id: string) => void;
    onClose: () => void;
  } = $props();

  function randInt(min: number, max: number): number {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function shuffle<T>(items: T[]): T[] {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j]!, copy[i]!];
    }
    return copy;
  }

  // 1. WIRES DATA
  const WIRE_DEFS = [
    { id: 0, label: 'RED', color: '#ef4444', highlight: '#fca5a5' },
    { id: 1, label: 'BLUE', color: '#3b82f6', highlight: '#93c5fd' },
    { id: 2, label: 'YELLOW', color: '#facc15', highlight: '#fef08a' },
    { id: 3, label: 'PINK', color: '#ec4899', highlight: '#f9a8d4' },
  ];

  function createShuffledPorts(leftOrder: number[]): number[] {
    let candidate = shuffle([0, 1, 2, 3]);
    if (candidate.every((v, idx) => v === leftOrder[idx])) {
      candidate = [candidate[1]!, candidate[2]!, candidate[3]!, candidate[0]!];
    }
    return candidate;
  }

  const leftWires = shuffle([0, 1, 2, 3]);
  const rightPorts = createShuffledPorts(leftWires);
  const wireY = [40, 96, 152, 208];

  let wireSelected = $state<number | null>(null);
  let wireConnections = $state<Record<number, number>>({});
  let wireSvgEl: SVGSVGElement | undefined = $state();
  let dragWireId = $state<number | null>(null);
  let dragPoint = $state<{ x: number; y: number } | null>(null);
  let wireSparkAt = $state<{ x: number; y: number; color: string } | null>(null);

  // 2. CARD SWIPE DATA
  const cardBadgeId = `CRW-${randInt(1000, 9999)}`;
  const cardIssuedSector = ['CAFETERIA', 'ADMIN', 'NAVIGATION', 'STORAGE'][randInt(0, 3)]!;
  let cardPosPct = $state(0);
  let cardDragging = $state(false);
  let cardStatus = $state('PLEASE SWIPE CARD LEFT TO RIGHT');
  let cardLed = $state<'idle' | 'ok' | 'bad'>('idle');
  let cardTrackEl: HTMLDivElement | undefined = $state();
  let cardSwipeStartMs = 0;
  let cardMaxPct = 0;

  // 3. ENGINE ALIGNMENT DATA
  const engineTargetAngle = randInt(-14, 14);
  const engineStartAngle = engineTargetAngle >= 0 ? randInt(-38, -20) : randInt(20, 38);
  const engineFuelPsi = randInt(76, 98);
  let engineAngle = $state(engineStartAngle);
  let engineTrackEl: HTMLDivElement | undefined = $state();
  let engineDragging = $state(false);
  let engineLocked = $state(false);

  // 4. MEDBAY SCAN DATA
  const scanBioId = `SK-${randInt(1000, 9999)}`;
  const scanHeight = `3'${randInt(4, 9)}"`;
  const scanWeight = randInt(86, 108);
  const scanBlood = ['O+', 'O-', 'A+', 'A-', 'B+', 'AB+'][randInt(0, 5)]!;
  const scanTargetPulse = randInt(58, 88);
  let scanStage = $state<'idle' | 'sweeping' | 'pulse'>('idle');
  let scanSweepPct = $state(0);
  let livePulse = $state(50);
  let scanPhaseTick = $state(0);
  let scanTimer: number | undefined;
  let scanDir = 1;

  // 5. DOWNLOAD DATA
  const dlTargetChannel = randInt(22, 78);
  const dlStartChannel = dlTargetChannel > 50 ? randInt(10, 24) : randInt(76, 90);
  const dlPacketId = randInt(100, 999);
  const dlSizeMb = randInt(32, 64);
  let dlChannel = $state(dlStartChannel);
  let dlLocked = $state(false);
  let dlTransferPct = $state(0);
  let dlPacketOffset = $state(0);
  let dlTimer: number | undefined;
  let dlHolding = $state(false);

  // 6. SEQUENCE (REACTOR SIMON SAYS vs MANIFOLDS)
  const isReactorSimon = $derived(task.id === 'reactor-keypad' || task.type === 'sequence');
  const simonRounds = [2, 3, 4].map((len) =>
    Array.from({ length: len }, () => randInt(0, 8)),
  );
  let simonRoundIdx = $state(0);
  let simonPlaybackIdx = $state<number | null>(null);
  let simonShowing = $state(false);
  let simonInput = $state<number[]>([]);
  let simonErrorFlash = $state(false);
  let simonTimer: number | undefined;

  const manifoldNumbers = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  let manifoldNext = $state(1);
  let manifoldBadTile = $state<number | null>(null);

  // 7. ASTEROIDS & DISTRIBUTOR
  const TARGET_ASTEROIDS = 6;
  interface AsteroidTarget {
    id: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    r: number;
    rot: number;
  }
  let asteroids = $state<AsteroidTarget[]>([]);
  let asteroidsCleared = $state(0);
  let laserShot = $state<{ x: number; y: number } | null>(null);
  let asteroidLoop: number | undefined;
  let nextAsteroidId = 1;

  const distTargets = [randInt(20, 75), randInt(15, 80), randInt(20, 75)];
  let distStage = $state(0);
  let distAngles = $state([0, 90, 180]);
  let distLoop: number | undefined;

  // 8. LIGHTS SABOTAGE (5 BREAKER SWITCHES)
  function initBreakers(): boolean[] {
    const arr = Array.from({ length: 5 }, () => Math.random() < 0.35);
    if (arr.every(Boolean)) {
      arr[0] = false;
      arr[2] = false;
      arr[4] = false;
    }
    return arr;
  }
  let breakers = $state<boolean[]>(initBreakers());
  const breakersLitCount = $derived(breakers.filter(Boolean).length);

  // 9. CAFETERIA CHUTE (EMPTY GARBAGE)
  interface DebrisItem {
    id: number;
    x: number;
    y: number;
    rot: number;
    kind: 'can' | 'core' | 'tray' | 'wrapper';
  }
  let chuteDebris = $state<DebrisItem[]>([
    { id: 1, x: 58, y: 128, rot: -18, kind: 'can' },
    { id: 2, x: 108, y: 136, rot: 24, kind: 'tray' },
    { id: 3, x: 158, y: 132, rot: -12, kind: 'core' },
    { id: 4, x: 82, y: 102, rot: 35, kind: 'wrapper' },
    { id: 5, x: 142, y: 100, rot: -28, kind: 'can' },
    { id: 6, x: 112, y: 74, rot: 14, kind: 'tray' },
  ]);
  let chuteLeverPull = $state(0);
  let chuteDragging = $state(false);
  let chuteTrackEl: HTMLDivElement | undefined = $state();
  let chuteFlushed = $state(0);
  let chuteTimer: number | undefined;

  // 10. STORAGE FUEL CANISTER
  let fuelLevel = $state(0);
  let fuelHolding = $state(false);
  let fuelTimer: number | undefined;

  // 11. O2 FILTER LEAVES
  interface FilterLeaf {
    id: number;
    x: number;
    y: number;
    rot: number;
    hue: string;
    cleared: boolean;
  }
  let o2Leaves = $state<FilterLeaf[]>([
    { id: 1, x: 138, y: 44, rot: -22, hue: '#d97706', cleared: false },
    { id: 2, x: 215, y: 66, rot: 34, hue: '#b45309', cleared: false },
    { id: 3, x: 162, y: 104, rot: 12, hue: '#ca8a04', cleared: false },
    { id: 4, x: 262, y: 52, rot: -40, hue: '#ea580c', cleared: false },
    { id: 5, x: 240, y: 136, rot: 28, hue: '#d97706', cleared: false },
    { id: 6, x: 178, y: 152, rot: -15, hue: '#92400e', cleared: false },
  ]);
  const o2ClearedCount = $derived(o2Leaves.filter((l) => l.cleared).length);

  // 12. NAVIGATION CHART COURSE
  const navNodes = [
    { x: 46, y: 142, label: 'ORBIT' },
    { x: 126, y: 64, label: 'BELT' },
    { x: 222, y: 128, label: 'NEBULA' },
    { x: 312, y: 52, label: 'DOCK' },
  ];
  let navReached = $state(0);

  // 13. SHIELDS PRIME HEXAGONS (7-HEX HONEYCOMB)
  function initShieldHexes(): boolean[] {
    const base = [false, true, false, false, true, false, false];
    return shuffle(base);
  }
  const HEX_COORDS = [
    { cx: 180, cy: 100 }, // center
    { cx: 180, cy: 52 },  // top
    { cx: 222, cy: 76 },  // top-right
    { cx: 222, cy: 124 }, // bottom-right
    { cx: 180, cy: 148 }, // bottom
    { cx: 138, cy: 124 }, // bottom-left
    { cx: 138, cy: 76 },  // top-left
  ];
  let shieldsPrimed = $state<boolean[]>(initShieldHexes());
  const shieldsLeftCount = $derived(shieldsPrimed.filter((v) => !v).length);

  // 14. COMMS RADIO WAVE STABILIZER
  const commsTargetFreq = randInt(28, 76);
  const commsTargetAmp = randInt(32, 74);
  let commsFreq = $state(commsTargetFreq > 52 ? 18 : 84);
  let commsAmp = $state(commsTargetAmp > 52 ? 22 : 84);
  const commsLocked = $derived(
    Math.abs(commsFreq - commsTargetFreq) <= 5 && Math.abs(commsAmp - commsTargetAmp) <= 6,
  );
  let commsUploading = $state(false);
  let commsProgress = $state(0);
  let commsTimer: number | undefined;

  // 15. CRITICAL SABOTAGE: REACTOR HANDPRINT HOLD & O2 5-DIGIT KEYPAD
  let reactorHoldPct = $state(0);
  let reactorHolding = $state(false);
  let reactorTimer: number | undefined;

  const o2SecretCode = Array.from({ length: 5 }, () => String(randInt(0, 9))).join('');
  let o2EnteredCode = $state('');

  // SHARED STATUS
  let errorMsg = $state('');
  let completedFlash = $state(false);
  let completeTimeout: number | undefined;

  function finish() {
    if (completedFlash) return;
    completedFlash = true;
    playUiTone(880, 0.16);
    cleanupTimers();
    completeTimeout = window.setTimeout(() => {
      onComplete(task.id);
      onClose();
    }, 320);
  }

  function cleanupTimers() {
    if (scanTimer !== undefined) window.clearInterval(scanTimer);
    if (dlTimer !== undefined) window.clearInterval(dlTimer);
    if (simonTimer !== undefined) window.clearTimeout(simonTimer);
    if (chuteTimer !== undefined) window.clearInterval(chuteTimer);
    if (fuelTimer !== undefined) window.clearInterval(fuelTimer);
    if (commsTimer !== undefined) window.clearInterval(commsTimer);
    if (reactorTimer !== undefined) window.clearInterval(reactorTimer);
    if (asteroidLoop !== undefined) window.cancelAnimationFrame(asteroidLoop);
    if (distLoop !== undefined) window.cancelAnimationFrame(distLoop);
    scanTimer = undefined;
    dlTimer = undefined;
    simonTimer = undefined;
    chuteTimer = undefined;
    fuelTimer = undefined;
    commsTimer = undefined;
    reactorTimer = undefined;
    asteroidLoop = undefined;
    distLoop = undefined;
  }

  function startReactorHold() {
    if (completedFlash || reactorTimer !== undefined) return;
    reactorHolding = true;
    errorMsg = '';
    playUiTone(380, 0.08);
    const startPct = reactorHoldPct;
    const startedAt = performance.now();
    const durationMs = 1750;
    reactorTimer = window.setInterval(() => {
      const elapsed = performance.now() - startedAt;
      reactorHoldPct = Math.min(100, startPct + (elapsed / durationMs) * 100);
      if (reactorHoldPct >= 100) {
        stopReactorHold();
        finish();
      }
    }, 30);
  }

  function stopReactorHold() {
    reactorHolding = false;
    if (reactorTimer !== undefined) window.clearInterval(reactorTimer);
    reactorTimer = undefined;
  }

  function pressO2Digit(digit: string) {
    if (completedFlash) return;
    if (o2EnteredCode.length >= 5) return;
    o2EnteredCode += digit;
    errorMsg = '';
    playUiTone(520 + Number(digit) * 32, 0.06);
    if (o2EnteredCode.length === 5) {
      if (o2EnteredCode === o2SecretCode) {
        finish();
      } else {
        errorMsg = `Incorrect code (${o2EnteredCode}) — check sticky note ${o2SecretCode}.`;
        playUiTone(200, 0.14);
        window.setTimeout(() => {
          o2EnteredCode = '';
        }, 320);
      }
    }
  }

  // --- WIRES HELPERS ---
  function wireCoordsFromPointer(clientX: number, clientY: number): { x: number; y: number } {
    if (!wireSvgEl) return { x: 200, y: 120 };
    const rect = wireSvgEl.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * 400;
    const y = ((clientY - rect.top) / rect.height) * 248;
    return { x: Math.max(24, Math.min(376, x)), y: Math.max(12, Math.min(236, y)) };
  }

  function wireCurvePath(x1: number, y1: number, x2: number, y2: number): string {
    const dx = Math.abs(x2 - x1) * 0.45;
    return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
  }

  function startWireDrag(wireId: number, event: PointerEvent) {
    if (wireConnections[wireId] !== undefined || completedFlash) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement)?.setPointerCapture?.(event.pointerId);
    dragWireId = wireId;
    wireSelected = wireId;
    errorMsg = '';
    dragPoint = wireCoordsFromPointer(event.clientX, event.clientY);
    playUiTone(460, 0.06);
  }

  function moveWireDrag(event: PointerEvent) {
    if (dragWireId === null) return;
    dragPoint = wireCoordsFromPointer(event.clientX, event.clientY);
  }

  function endWireDrag(event: PointerEvent) {
    if (dragWireId === null) return;
    const pt = wireCoordsFromPointer(event.clientX, event.clientY);
    const leftIdx = leftWires.indexOf(dragWireId);
    if (pt.x > 305) {
      let bestPortIdx = -1;
      let bestDist = 34;
      for (let i = 0; i < rightPorts.length; i += 1) {
        const d = Math.abs(pt.y - wireY[i]!);
        if (d < bestDist) {
          bestDist = d;
          bestPortIdx = i;
        }
      }
      if (bestPortIdx >= 0) {
        connectWireToPort(dragWireId, bestPortIdx);
      }
    } else if (leftIdx >= 0 && Math.hypot(pt.x - 44, pt.y - wireY[leftIdx]!) < 26) {
      dragWireId = null;
      dragPoint = null;
      return;
    }
    dragWireId = null;
    dragPoint = null;
  }

  function connectWireToPort(wireId: number, portIdx: number) {
    const portColorId = rightPorts[portIdx]!;
    if (wireConnections[wireId] !== undefined) return;
    if (wireId === portColorId) {
      wireConnections = { ...wireConnections, [wireId]: portIdx };
      wireSelected = null;
      errorMsg = '';
      const count = Object.keys(wireConnections).length;
      playUiTone(480 + count * 100, 0.09);
      wireSparkAt = { x: 356, y: wireY[portIdx]!, color: WIRE_DEFS[wireId]!.highlight };
      window.setTimeout(() => {
        wireSparkAt = null;
      }, 220);
      if (count === 4) finish();
    } else {
      wireSelected = null;
      errorMsg = 'Crossed conduit — connect matching wire color.';
      playUiTone(210, 0.12);
    }
  }

  // --- CARD SWIPE HELPERS ---
  function startCardDrag(event: PointerEvent) {
    if (cardLed === 'ok' || completedFlash) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement)?.setPointerCapture?.(event.pointerId);
    cardDragging = true;
    cardSwipeStartMs = performance.now();
    cardMaxPct = 0;
    cardLed = 'idle';
    cardStatus = 'READING MAGNETIC STRIPE…';
    errorMsg = '';
  }

  function moveCardDrag(event: PointerEvent) {
    if (!cardDragging || !cardTrackEl) return;
    const rect = cardTrackEl.getBoundingClientRect();
    const pct = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
    cardPosPct = pct;
    if (pct > cardMaxPct) cardMaxPct = pct;
  }

  function endCardDrag() {
    if (!cardDragging) return;
    cardDragging = false;
    const elapsed = performance.now() - cardSwipeStartMs;
    if (cardMaxPct < 74) {
      cardLed = 'bad';
      cardStatus = 'BAD READ. SWIPE ALL THE WAY ACROSS.';
      playUiTone(220, 0.11);
      cardPosPct = 0;
    } else if (elapsed < 260) {
      cardLed = 'bad';
      cardStatus = 'TOO FAST. STEADY SWIPE NEEDED.';
      playUiTone(240, 0.11);
      cardPosPct = 0;
    } else if (elapsed > 1550) {
      cardLed = 'bad';
      cardStatus = 'TOO SLOW. TRY A SMOOTHER PASS.';
      playUiTone(240, 0.11);
      cardPosPct = 0;
    } else {
      cardLed = 'ok';
      cardStatus = 'ACCEPTED. THANK YOU.';
      cardPosPct = 88;
      finish();
    }
  }

  // --- ENGINE THROTTLE HELPERS ---
  function updateEngineFromPointer(clientY: number) {
    if (!engineTrackEl || engineLocked) return;
    const rect = engineTrackEl.getBoundingClientRect();
    const norm = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    engineAngle = Math.round(45 - norm * 90);
  }

  function lockEngine() {
    if (Math.abs(engineAngle - engineTargetAngle) <= 3) {
      engineLocked = true;
      errorMsg = '';
      finish();
    } else {
      errorMsg = `Off vector (${engineAngle > 0 ? '+' : ''}${engineAngle}°). Target is ${engineTargetAngle > 0 ? '+' : ''}${engineTargetAngle}° ± 3°.`;
      playUiTone(220, 0.11);
    }
  }

  // --- REACTOR SIMON SAYS HELPERS ---
  function playSimonPattern() {
    if (simonTimer !== undefined) window.clearTimeout(simonTimer);
    simonShowing = true;
    simonPlaybackIdx = null;
    simonInput = [];
    const pattern = simonRounds[simonRoundIdx]!;
    let step = 0;

    const advance = () => {
      if (step >= pattern.length) {
        simonPlaybackIdx = null;
        simonShowing = false;
        return;
      }
      const tile = pattern[step]!;
      simonPlaybackIdx = tile;
      playUiTone(440 + tile * 40, 0.09);
      simonTimer = window.setTimeout(() => {
        simonPlaybackIdx = null;
        step += 1;
        simonTimer = window.setTimeout(advance, 130);
      }, 310);
    };

    simonTimer = window.setTimeout(advance, 320);
  }

  function pressSimonTile(tile: number) {
    if (simonShowing || completedFlash) return;
    const pattern = simonRounds[simonRoundIdx]!;
    const idx = simonInput.length;
    if (tile !== pattern[idx]) {
      simonErrorFlash = true;
      errorMsg = 'Reactor pattern mismatch — replaying sequence.';
      playUiTone(190, 0.15);
      simonTimer = window.setTimeout(() => {
        simonErrorFlash = false;
        errorMsg = '';
        playSimonPattern();
      }, 480);
      return;
    }
    playUiTone(520 + tile * 35, 0.08);
    simonInput = [...simonInput, tile];
    if (simonInput.length === pattern.length) {
      if (simonRoundIdx + 1 >= simonRounds.length) {
        finish();
      } else {
        simonRoundIdx += 1;
        playSimonPattern();
      }
    }
  }

  function pressManifoldTile(num: number) {
    if (completedFlash) return;
    if (num === manifoldNext) {
      playUiTone(460 + num * 38, 0.07);
      manifoldNext += 1;
      errorMsg = '';
      if (manifoldNext > 10) finish();
    } else if (num > manifoldNext) {
      manifoldBadTile = num;
      errorMsg = `Clear intake #${manifoldNext} next.`;
      playUiTone(210, 0.1);
      window.setTimeout(() => {
        manifoldBadTile = null;
      }, 250);
    }
  }

  // --- DOWNLOAD HELPERS ---
  function lockChannel() {
    if (Math.abs(dlChannel - dlTargetChannel) <= 6) {
      dlLocked = true;
      errorMsg = '';
      playUiTone(680, 0.1);
    } else {
      errorMsg = `Tune carrier within ±6 MHz of ${dlTargetChannel} MHz first.`;
      playUiTone(220, 0.1);
    }
  }

  function startTransferHold() {
    if (!dlLocked || dlTimer !== undefined || completedFlash) return;
    dlHolding = true;
    dlTimer = window.setInterval(() => {
      dlTransferPct = Math.min(100, dlTransferPct + 2.5);
      dlPacketOffset = (dlPacketOffset + 7) % 100;
      if (dlTransferPct >= 100) {
        stopTransferHold();
        finish();
      }
    }, 45);
  }

  function stopTransferHold() {
    dlHolding = false;
    if (dlTimer !== undefined) window.clearInterval(dlTimer);
    dlTimer = undefined;
  }

  // --- WEAPONS ASTEROIDS & DISTRIBUTOR ---
  function spawnAsteroid(): AsteroidTarget {
    return {
      id: nextAsteroidId++,
      x: 345,
      y: randInt(28, 172),
      vx: -(1.3 + Math.random() * 1.15),
      vy: (Math.random() - 0.5) * 0.7,
      r: randInt(15, 22),
      rot: randInt(0, 360),
    };
  }

  function blastAsteroid(targetId: number, x: number, y: number) {
    if (completedFlash) return;
    laserShot = { x, y };
    playUiTone(760, 0.07);
    asteroids = asteroids.filter((a) => a.id !== targetId);
    asteroidsCleared += 1;
    window.setTimeout(() => {
      laserShot = null;
    }, 110);
    if (asteroidsCleared >= TARGET_ASTEROIDS) {
      finish();
    } else if (asteroids.length < 3) {
      asteroids = [...asteroids, spawnAsteroid()];
    }
  }

  function lockDistributorStage() {
    if (completedFlash) return;
    const angle = distAngles[distStage]!;
    const target = distTargets[distStage]!;
    const diff = Math.abs((((angle - target) % 360) + 540) % 360 - 180);
    if (diff <= 34) {
      playUiTone(640 + distStage * 120, 0.09);
      errorMsg = '';
      if (distStage >= 2) finish();
      else distStage += 1;
    } else {
      playUiTone(210, 0.12);
      errorMsg = 'Timing missed — align the notch with the right breaker contact.';
    }
  }

  function verifyScanPulse() {
    if (Math.abs(livePulse - scanTargetPulse) <= 11) {
      finish();
    } else {
      errorMsg = `Bio-pulse at ${Math.round(livePulse)} BPM. Lock inside ${scanTargetPulse} ± 11 BPM.`;
      playUiTone(220, 0.11);
    }
  }

  // --- LIGHTS SABOTAGE BREAKERS ---
  function toggleBreaker(index: number) {
    if (completedFlash) return;
    const next = [...breakers];
    next[index] = !next[index];
    breakers = next;
    playUiTone(next[index] ? 640 + index * 30 : 280, 0.08);
    if (next.every(Boolean)) {
      finish();
    }
  }

  // --- CAFETERIA CHUTE HELPERS ---
  function updateChuteLever(clientY: number) {
    if (!chuteTrackEl || completedFlash) return;
    const rect = chuteTrackEl.getBoundingClientRect();
    const pct = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    chuteLeverPull = pct;
  }

  function flushChuteTick() {
    if (chuteLeverPull < 62 || completedFlash) return;
    chuteFlushed = Math.min(100, chuteFlushed + 4.5);
    chuteDebris = chuteDebris.map((item) => ({
      ...item,
      y: item.y + 8,
      rot: item.rot + 9,
    }));
    if (chuteFlushed >= 100) {
      finish();
    }
  }

  // --- FUEL CANISTER HELPERS ---
  function startFuelHold() {
    if (completedFlash || fuelTimer !== undefined) return;
    fuelHolding = true;
    errorMsg = '';
    fuelTimer = window.setInterval(() => {
      fuelLevel = Math.min(100, fuelLevel + 2.4);
      if (fuelLevel >= 100) {
        stopFuelHold();
        finish();
      }
    }, 45);
  }

  function stopFuelHold() {
    fuelHolding = false;
    if (fuelTimer !== undefined) window.clearInterval(fuelTimer);
    fuelTimer = undefined;
    if (!completedFlash && fuelLevel >= 88) {
      finish();
    }
  }

  // --- O2 LEAVES HELPERS ---
  function clearO2Leaf(id: number) {
    if (completedFlash) return;
    o2Leaves = o2Leaves.map((leaf) => (leaf.id === id ? { ...leaf, cleared: true } : leaf));
    playUiTone(540 + o2ClearedCount * 55, 0.08);
    if (o2Leaves.every((leaf) => leaf.cleared)) {
      finish();
    }
  }

  // --- NAVIGATION CHART HELPERS ---
  function plotNavNode(idx: number) {
    if (completedFlash) return;
    if (idx === navReached + 1) {
      navReached = idx;
      errorMsg = '';
      playUiTone(520 + idx * 95, 0.09);
      if (navReached >= navNodes.length - 1) {
        finish();
      }
    } else if (idx > navReached + 1) {
      errorMsg = `Plot waypoint ${navNodes[navReached + 1]!.label} first.`;
      playUiTone(220, 0.09);
    }
  }

  // --- SHIELDS HEX HELPERS ---
  function toggleShieldHex(idx: number) {
    if (completedFlash) return;
    if (shieldsPrimed[idx]) return;
    const next = [...shieldsPrimed];
    next[idx] = true;
    shieldsPrimed = next;
    playUiTone(540 + next.filter(Boolean).length * 50, 0.09);
    if (next.every(Boolean)) {
      finish();
    }
  }

  // --- COMMS RADIO UPLOAD ---
  function transmitComms() {
    if (!commsLocked || commsUploading || completedFlash) {
      if (!commsLocked) {
        errorMsg = 'Match both Frequency & Amplitude to the green reference wave first.';
        playUiTone(220, 0.1);
      }
      return;
    }
    commsUploading = true;
    errorMsg = '';
    playUiTone(700, 0.09);
    commsTimer = window.setInterval(() => {
      commsProgress = Math.min(100, commsProgress + 6);
      if (commsProgress >= 100) {
        if (commsTimer !== undefined) window.clearInterval(commsTimer);
        commsTimer = undefined;
        finish();
      }
    }, 45);
  }

  function hexPoints(cx: number, cy: number, r = 24): string {
    return Array.from({ length: 6 }, (_, i) => {
      const a = (Math.PI / 3) * i;
      return `${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`;
    }).join(' ');
  }

  onMount(() => {
    if (task.type === 'scan') {
      scanTimer = window.setInterval(() => {
        scanPhaseTick += 1;
        if (scanStage === 'sweeping') {
          scanSweepPct = Math.min(100, scanSweepPct + 3.5);
          if (scanSweepPct >= 100) {
            scanStage = 'pulse';
            playUiTone(660, 0.1);
          }
        }
        livePulse += scanDir * 1.35;
        if (livePulse >= 104) {
          livePulse = 104;
          scanDir = -1;
        } else if (livePulse <= 44) {
          livePulse = 44;
          scanDir = 1;
        }
      }, 45);
    } else if (task.type === 'sequence' && isReactorSimon) {
      playSimonPattern();
    } else if (task.type === 'asteroids' || (task.type === 'calibrate' && task.id === 'weapons-calibrate')) {
      asteroids = [spawnAsteroid(), { ...spawnAsteroid(), x: 250 }, { ...spawnAsteroid(), x: 170 }];
      const step = () => {
        asteroids = asteroids
          .map((a) => ({
            ...a,
            x: a.x + a.vx,
            y: Math.max(22, Math.min(178, a.y + a.vy)),
            rot: (a.rot + 1.1) % 360,
          }))
          .filter((a) => a.x > -30);
        while (asteroids.length < 3) {
          asteroids = [...asteroids, spawnAsteroid()];
        }
        if (!completedFlash) asteroidLoop = window.requestAnimationFrame(step);
      };
      asteroidLoop = window.requestAnimationFrame(step);
    } else if (task.type === 'calibrate') {
      const speeds = [2.6, 3.1, 3.6];
      const spin = () => {
        distAngles = distAngles.map((a, idx) =>
          idx === distStage ? (a + speeds[idx]!) % 360 : a,
        );
        if (!completedFlash) distLoop = window.requestAnimationFrame(spin);
      };
      distLoop = window.requestAnimationFrame(spin);
    } else if (task.type === 'chute') {
      chuteTimer = window.setInterval(flushChuteTick, 55);
    }
  });

  onDestroy(() => {
    cleanupTimers();
    if (completeTimeout !== undefined) window.clearTimeout(completeTimeout);
  });
</script>

<div
  class="task-backdrop"
  role="presentation"
  onclick={onClose}
  onkeydown={(event) => event.key === 'Escape' && onClose()}
>
  <div
    class="task-card"
    class:task-done={completedFlash}
    role="dialog"
    aria-modal="true"
    aria-labelledby="task-title"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      event.stopPropagation();
    }}
  >
    <header class="task-header">
      <div>
        <span class="task-eyebrow">
          {task.type === 'lights-sabotage' || task.type === 'reactor-sabotage' || task.type === 'o2-sabotage'
            ? `Emergency Sabotage Fix · ${task.room}`
            : `Station Console · ${task.room}`}
        </span>
        <h2 id="task-title">{task.name}</h2>
      </div>
      <button type="button" class="task-close-icon" aria-label="Close task" onclick={onClose}>×</button>
    </header>

    {#if task.type === 'reactor-sabotage'}
      <p class="task-hint">
        Hold the biometric handprint pad to stabilize core pressure before meltdown ({Math.round(reactorHoldPct)}%).
      </p>
      <div class="hardware-bay reactor-bay">
        <button
          type="button"
          class="handprint-pad"
          class:holding={reactorHolding}
          onpointerdown={startReactorHold}
          onpointerup={stopReactorHold}
          onpointerleave={stopReactorHold}
          onpointercancel={stopReactorHold}
        >
          <svg viewBox="0 0 80 88" class="handprint-svg" aria-hidden="true">
            <rect x="20" y="34" width="40" height="40" rx="14" fill="currentColor" opacity="0.22" />
            <rect x="14" y="20" width="9" height="26" rx="4.5" fill="currentColor" />
            <rect x="26" y="10" width="9" height="32" rx="4.5" fill="currentColor" />
            <rect x="38" y="8" width="9" height="34" rx="4.5" fill="currentColor" />
            <rect x="50" y="14" width="9" height="28" rx="4.5" fill="currentColor" />
            <rect x="60" y="42" width="12" height="9" rx="4.5" transform="rotate(-28 60 42)" fill="currentColor" />
          </svg>
          <span>{reactorHolding ? 'STABILIZING…' : 'HOLD HANDPRINT'}</span>
        </button>
        <div class="reactor-readout">
          <div class="reactor-waves" class:active={reactorHolding}>
            <span></span><span></span><span></span><span></span><span></span>
          </div>
          <div class="task-meter compact"><i style={`--progress:${reactorHoldPct}%`}></i></div>
          <small class="mono-hi">{Math.round(reactorHoldPct)}% CORE STABLE</small>
        </div>
      </div>

    {:else if task.type === 'o2-sabotage'}
      <p class="task-hint">
        Enter Today's Code from the sticky note into the O2 keypad to restore life support.
      </p>
      <div class="hardware-bay o2-keypad-bay">
        <div class="o2-sticky">
          <span>TODAY'S CODE</span>
          <strong>{o2SecretCode}</strong>
        </div>
        <div class="o2-keypad-console">
          <div class="o2-lcd" aria-live="polite">
            {o2EnteredCode.padEnd(5, '_').split('').join(' ')}
          </div>
          <div class="o2-numpad">
            {#each ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'] as key (key)}
              <button
                type="button"
                class="o2-key"
                onclick={() => {
                  if (key === 'C') o2EnteredCode = '';
                  else if (key === '⌫') o2EnteredCode = o2EnteredCode.slice(0, -1);
                  else pressO2Digit(key);
                }}
              >
                {key}
              </button>
            {/each}
          </div>
        </div>
      </div>

    {:else if task.type === 'lights-sabotage'}
      <p class="task-hint">
        Restore station illumination: flip all 5 breaker switches <strong class="mono-hi">ON</strong> ({breakersLitCount}/5 energized).
      </p>
      <div class="hardware-bay breaker-box">
        <div class="breaker-hazard"></div>
        <div class="breaker-grid">
          {#each breakers as isOn, idx (`brk-${idx}`)}
            <button
              class="breaker-col"
              class:on={isOn}
              aria-pressed={isOn}
              aria-label={`Breaker switch ${idx + 1}: ${isOn ? 'ON' : 'OFF'}`}
              onclick={() => toggleBreaker(idx)}
            >
              <span class="breaker-led" class:lit={isOn}></span>
              <span class="breaker-slot">
                <span class="breaker-paddle" class:up={isOn}></span>
              </span>
              <span class="breaker-num">0{idx + 1}</span>
            </button>
          {/each}
        </div>
        <div class="breaker-power-bar">
          <span>POWER BUS</span>
          <div class="task-meter compact"><i style={`--progress:${(breakersLitCount / 5) * 100}%`}></i></div>
          <strong>{Math.round((breakersLitCount / 5) * 100)}%</strong>
        </div>
      </div>

    {:else if task.type === 'chute'}
      <p class="task-hint">
        Pull and hold the hydraulic lever down (or hold FLUSH) to eject Cafeteria waste ({Math.round(chuteFlushed)}%).
      </p>
      <div class="hardware-bay chute-split">
        <svg viewBox="0 0 240 164" class="engine-svg" aria-hidden="true">
          <rect x="0" y="0" width="240" height="164" rx="8" fill="#0d171d" />
          <rect x="18" y="10" width="204" height="134" rx="6" fill="#182730" stroke="#3b4d59" stroke-width="2" />
          {#each chuteDebris as debris (debris.id)}
            <g transform={`translate(${debris.x}, ${debris.y}) rotate(${debris.rot})`}>
              {#if debris.kind === 'can'}
                <rect x="-12" y="-7" width="24" height="14" rx="3" fill="#94a3b8" stroke="#0f172a" stroke-width="1.5" />
                <rect x="-4" y="-7" width="8" height="14" fill="#ef4444" />
              {:else if debris.kind === 'tray'}
                <rect x="-18" y="-10" width="36" height="20" rx="3" fill="#475569" stroke="#cbd5e1" stroke-width="1.5" />
              {:else if debris.kind === 'core'}
                <circle cx="0" cy="0" r="9" fill="#fca5a5" stroke="#b91c1c" stroke-width="2" />
              {:else}
                <polygon points="-10,-6 8,-9 12,6 -7,8" fill="#fde047" stroke="#854d0e" stroke-width="1.5" />
              {/if}
            </g>
          {/each}
          <rect
            x="18"
            y="142"
            width={chuteLeverPull >= 62 ? 20 : 204}
            height="10"
            rx="3"
            fill={chuteLeverPull >= 62 ? '#34d399' : '#f59e0b'}
          />
        </svg>
        <div
          bind:this={chuteTrackEl}
          class="engine-throttle-rail chute-rail"
          role="slider"
          aria-label="Garbage chute hydraulic lever"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(chuteLeverPull)}
          tabindex="0"
          onpointerdown={(e) => {
            chuteDragging = true;
            (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId);
            updateChuteLever(e.clientY);
          }}
          onpointermove={(e) => {
            if (chuteDragging) updateChuteLever(e.clientY);
          }}
          onpointerup={() => {
            chuteDragging = false;
            chuteLeverPull = 0;
          }}
          onpointercancel={() => {
            chuteDragging = false;
            chuteLeverPull = 0;
          }}
        >
          <div class="chute-open-zone"></div>
          <div class="engine-handle chute-handle" class:in-zone={chuteLeverPull >= 62} style={`top:${Math.max(14, Math.min(86, chuteLeverPull))}%`}>
            ▼
          </div>
        </div>
      </div>
      <div class="task-meter"><i style={`--progress:${chuteFlushed}%`}></i></div>
      <button
        class="task-action primary-task-btn"
        onpointerdown={() => (chuteLeverPull = 85)}
        onpointerup={() => (chuteLeverPull = 0)}
        onpointerleave={() => (chuteLeverPull = 0)}
      >
        HOLD LEVER / FLUSH CHUTE ({Math.round(chuteFlushed)}%)
      </button>

    {:else if task.type === 'fuel'}
      <p class="task-hint">
        Hold the fuel valve to fill the Storage canister up to the green FULL line ({Math.round(fuelLevel)}%).
      </p>
      <div class="hardware-bay fuel-bay">
        <svg viewBox="0 0 260 156" class="engine-svg" aria-hidden="true">
          <rect x="0" y="0" width="260" height="156" rx="8" fill="#0d151b" />
          <path d="M 38 22 H 92 L 106 38 V 138 H 38 Z" fill="#991b1b" stroke="#fca5a5" stroke-width="2" />
          <rect x="52" y="28" width="26" height="8" rx="3" fill="#0d151b" />
          <rect x="46" y="48" width="52" height="80" rx="5" fill="#18222a" stroke="#475569" stroke-width="1.5" />
          <rect
            x="48"
            y={126 - (fuelLevel / 100) * 76}
            width="48"
            height={(fuelLevel / 100) * 76}
            rx="3"
            fill={fuelLevel >= 88 ? '#34d399' : '#f59e0b'}
          />
          <line x1="44" y1="58" x2="102" y2="58" stroke="#34d399" stroke-width="2" stroke-dasharray="4 3" />
          <rect x="132" y="54" width="108" height="48" rx="6" fill="#101a21" stroke="#334155" />
          <text x="186" y="76" text-anchor="middle" fill="#94a3b8" font-size="9" font-family="JetBrains Mono, monospace">FUEL PRESSURE</text>
          <text x="186" y="94" text-anchor="middle" fill={fuelLevel >= 88 ? '#34d399' : '#facc15'} font-size="16" font-weight="700" font-family="JetBrains Mono, monospace">
            {Math.round(fuelLevel)}%
          </text>
        </svg>
      </div>
      <div class="task-meter"><i style={`--progress:${fuelLevel}%`}></i></div>
      <button
        class="task-action primary-task-btn"
        onpointerdown={startFuelHold}
        onpointerup={stopFuelHold}
        onpointerleave={stopFuelHold}
        onpointercancel={stopFuelHold}
      >
        {fuelHolding ? 'PUMPING FUEL…' : 'HOLD TO FILL CANISTER'} · {Math.round(fuelLevel)}%
      </button>

    {:else if task.type === 'o2filter'}
      <p class="task-hint">
        Click all leaves clogging the O2 intake grille to vent them ({o2ClearedCount}/6 cleared).
      </p>
      <div class="hardware-bay weapons-bay">
        <svg viewBox="0 0 360 180" class="weapons-svg" role="application" aria-label="O2 filter intake chute">
          <rect x="0" y="0" width="360" height="180" rx="8" fill="#111a20" />
          <rect x="14" y="18" width="54" height="144" rx="6" fill="#081014" stroke="#34d399" stroke-width="1.5" stroke-dasharray="4 3" />
          <text x="41" y="94" text-anchor="middle" fill="#34d399" font-size="9" font-family="JetBrains Mono, monospace">VENT</text>
          {#each [46, 90, 134] as gy (`grille-${gy}`)}
            <line x1="82" y1={gy} x2="342" y2={gy} stroke="#263844" stroke-width="4" stroke-linecap="round" />
          {/each}
          {#each o2Leaves as leaf (leaf.id)}
            {#if !leaf.cleared}
              <g
                transform={`translate(${leaf.x}, ${leaf.y}) rotate(${leaf.rot})`}
                class="leaf-target"
                role="button"
                tabindex="0"
                aria-label={`Remove O2 filter leaf ${leaf.id}`}
                onclick={() => clearO2Leaf(leaf.id)}
                onkeydown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') clearO2Leaf(leaf.id);
                }}
              >
                <circle cx="0" cy="0" r="24" fill="transparent" />
                <ellipse cx="0" cy="0" rx="18" ry="10" fill={leaf.hue} stroke="#fde68a" stroke-width="1.5" />
                <line x1="-18" y1="0" x2="18" y2="0" stroke="#78350f" stroke-width="1.5" />
              </g>
            {/if}
          {/each}
        </svg>
      </div>

    {:else if task.type === 'chart'}
      <p class="task-hint">
        Click each constellation waypoint in sequence to steer The Skeld ({navReached + 1}/{navNodes.length}).
      </p>
      <div class="hardware-bay weapons-bay">
        <svg viewBox="0 0 360 184" class="weapons-svg" role="application" aria-label="Star navigation chart">
          <rect x="0" y="0" width="360" height="184" rx="8" fill="#07101d" />
          {#each [35, 92, 148] as gy (`ng-${gy}`)}
            <line x1="12" y1={gy} x2="348" y2={gy} stroke="#13263e" stroke-width="1" />
          {/each}
          <polyline
            fill="none"
            stroke="#38bdf8"
            stroke-width="2"
            stroke-dasharray="5 5"
            opacity="0.55"
            points={navNodes.map((n) => `${n.x},${n.y}`).join(' ')}
          />
          <polyline
            fill="none"
            stroke="#34d399"
            stroke-width="3"
            points={navNodes.slice(0, navReached + 1).map((n) => `${n.x},${n.y}`).join(' ')}
          />
          {#each navNodes as node, idx (node.label)}
            {@const visited = idx <= navReached}
            {@const isNext = idx === navReached + 1}
            <g
              class="wire-port"
              role="button"
              tabindex="0"
              aria-label={`Waypoint ${idx + 1}: ${node.label}`}
              onclick={() => plotNavNode(idx)}
              onkeydown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') plotNavNode(idx);
              }}
            >
              <circle
                cx={node.x}
                cy={node.y}
                r={isNext ? 15 : 11}
                fill={visited ? '#34d399' : isNext ? 'rgba(56,189,248,0.28)' : '#1e293b'}
                stroke={visited ? '#bbf7d0' : isNext ? '#38bdf8' : '#64748b'}
                stroke-width="2"
              />
              <text x={node.x} y={node.y + 24} text-anchor="middle" fill="#cbd5e1" font-size="9" font-family="JetBrains Mono, monospace">
                {node.label}
              </text>
            </g>
          {/each}
          <!-- Ship icon at current node -->
          <polygon
            points={`${navNodes[navReached]!.x + 12},${navNodes[navReached]!.y} ${navNodes[navReached]!.x - 9},${navNodes[navReached]!.y - 8} ${navNodes[navReached]!.x - 5},${navNodes[navReached]!.y} ${navNodes[navReached]!.x - 9},${navNodes[navReached]!.y + 8}`}
            fill="#facc15"
            stroke="#0f172a"
            stroke-width="1.5"
          />
        </svg>
      </div>

    {:else if task.type === 'shields'}
      <p class="task-hint">
        Click all crimson hexagons to prime deflector shields ({7 - shieldsLeftCount}/7 active).
      </p>
      <div class="hardware-bay weapons-bay">
        <svg viewBox="0 0 360 200" class="weapons-svg" role="application" aria-label="Shields deflector honeycomb">
          <rect x="0" y="0" width="360" height="200" rx="8" fill="#0b131b" />
          {#each HEX_COORDS as hex, idx (`hex-${idx}`)}
            {@const primed = shieldsPrimed[idx]}
            <polygon
              points={hexPoints(hex.cx, hex.cy, 25)}
              fill={primed ? '#bae6fd' : '#ef4444'}
              fill-opacity={primed ? 0.92 : 0.8}
              stroke={primed ? '#38bdf8' : '#7f1d1d'}
              stroke-width="3"
              class="wire-port"
              role="button"
              tabindex="0"
              aria-label={`Shield cell ${idx + 1}: ${primed ? 'Primed' : 'Needs priming'}`}
              onclick={() => toggleShieldHex(idx)}
              onkeydown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') toggleShieldHex(idx);
              }}
            />
          {/each}
        </svg>
      </div>

    {:else if task.type === 'comms'}
      <p class="task-hint">
        Match Frequency & Amplitude to the green Skeld carrier wave, then upload telemetry.
      </p>
      <div class="hardware-bay">
        <svg viewBox="0 0 360 88" class="wave-scope" aria-hidden="true">
          <rect x="0" y="0" width="360" height="88" rx="6" fill="#091318" />
          <polyline
            fill="none"
            stroke="#34d399"
            stroke-width="2"
            stroke-dasharray="4 4"
            opacity="0.72"
            points={Array.from({ length: 46 }, (_, i) => {
              const x = i * 8;
              const y = 44 + Math.sin(i * (0.14 + commsTargetFreq * 0.0045)) * (8 + commsTargetAmp * 0.34);
              return `${x},${y}`;
            }).join(' ')}
          />
          <polyline
            fill="none"
            stroke={commsLocked ? '#34d399' : '#f59e0b'}
            stroke-width="2.6"
            points={Array.from({ length: 46 }, (_, i) => {
              const x = i * 8;
              const y = 44 + Math.sin(i * (0.14 + commsFreq * 0.0045)) * (8 + commsAmp * 0.34);
              return `${x},${y}`;
            }).join(' ')}
          />
        </svg>
      </div>
      <div class="comms-knobs">
        <label>
          <span>FREQUENCY ({commsFreq} MHz)</span>
          <input class="calibration" type="range" min="10" max="90" bind:value={commsFreq} />
        </label>
        <label>
          <span>AMPLITUDE ({commsAmp}%)</span>
          <input class="calibration" type="range" min="10" max="90" bind:value={commsAmp} />
        </label>
      </div>
      {#if commsUploading}
        <div class="task-meter"><i style={`--progress:${commsProgress}%`}></i></div>
      {/if}
      <button class="task-action" class:primary-task-btn={commsLocked} onclick={transmitComms}>
        {commsUploading ? `UPLOADING TELEMETRY… ${commsProgress}%` : commsLocked ? 'CARRIER LOCKED · TRANSMIT LOGS' : 'ALIGN WAVES TO UNLOCK UPLOAD'}
      </button>

    {:else if task.type === 'wires'}
      {@const connectedCount = Object.keys(wireConnections).length}
      <p class="task-hint">Drag each insulated cable across to its matching color conduit ({connectedCount}/4).</p>
      <div class="hardware-bay wires-bay">
        <svg
          bind:this={wireSvgEl}
          viewBox="0 0 400 248"
          class="wires-svg"
          role="application"
          aria-label="Electrical wire harness panel"
          onpointermove={moveWireDrag}
          onpointerup={endWireDrag}
          onpointercancel={endWireDrag}
        >
          <rect x="0" y="0" width="400" height="248" rx="8" fill="#182026" />
          <rect x="6" y="6" width="388" height="236" rx="6" fill="#202a31" stroke="#3b4954" stroke-width="1.5" />
          {#each leftWires as wireId, idx (`left-${wireId}`)}
            {@const wire = WIRE_DEFS[wireId]!}
            {@const y = wireY[idx]!}
            {@const isLinked = wireConnections[wireId] !== undefined}
            <g
              class="wire-terminal"
              role="button"
              tabindex="0"
              aria-label={`Connect ${wire.label} wire`}
              onpointerdown={(e) => startWireDrag(wireId, e)}
              onclick={() => {
                if (!isLinked) {
                  wireSelected = wireId;
                  errorMsg = '';
                }
              }}
              onkeydown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !isLinked) {
                  wireSelected = wireId;
                }
              }}
            >
              <rect x="12" y={y - 14} width="32" height="28" rx="4" fill="#10171c" stroke={wireSelected === wireId ? '#ffffff' : '#4a5964'} stroke-width="2" />
              <rect x="24" y={y - 7} width="24" height="14" rx="3" fill={wire.color} />
              <rect x="46" y={y - 4} width="10" height="8" rx="2" fill="#d97706" />
              <circle cx="18" cy={y} r="3" fill={wire.color} />
            </g>
          {/each}
          {#each rightPorts as portColorId, idx (`right-${portColorId}-${idx}`)}
            {@const wire = WIRE_DEFS[portColorId]!}
            {@const y = wireY[idx]!}
            {@const isLinked = Object.values(wireConnections).includes(idx)}
            <g
              class="wire-port"
              role="button"
              tabindex="0"
              aria-label={`Port ${idx + 1} (${wire.label})`}
              onclick={() => {
                if (wireSelected !== null) connectWireToPort(wireSelected, idx);
              }}
              onkeydown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && wireSelected !== null) {
                  connectWireToPort(wireSelected, idx);
                }
              }}
            >
              <rect x="356" y={y - 14} width="32" height="28" rx="4" fill="#10171c" stroke="#4a5964" stroke-width="2" />
              <rect x="344" y={y - 4} width="12" height="8" rx="2" fill="#b45309" />
              <rect x="358" y={y - 7} width="18" height="14" rx="3" fill={wire.color} />
              <circle cx="381" cy={y} r="4" fill={isLinked ? '#34d399' : '#334155'} stroke="#0f172a" stroke-width="1" />
            </g>
          {/each}
          {#each Object.entries(wireConnections) as [wireIdStr, portIdx] (`conn-${wireIdStr}`)}
            {@const wireId = Number(wireIdStr)}
            {@const leftIdx = leftWires.indexOf(wireId)}
            {@const wire = WIRE_DEFS[wireId]!}
            {@const path = wireCurvePath(54, wireY[leftIdx]!, 346, wireY[portIdx]!)}
            <path d={path} fill="none" stroke="#090d10" stroke-width="13" stroke-linecap="round" opacity="0.45" />
            <path d={path} fill="none" stroke={wire.color} stroke-width="9" stroke-linecap="round" />
            <path d={path} fill="none" stroke={wire.highlight} stroke-width="2.5" stroke-linecap="round" opacity="0.6" />
          {/each}
          {#if dragWireId !== null && dragPoint}
            {@const leftIdx = leftWires.indexOf(dragWireId)}
            {@const wire = WIRE_DEFS[dragWireId]!}
            {@const path = wireCurvePath(54, wireY[leftIdx]!, dragPoint.x, dragPoint.y)}
            <path d={path} fill="none" stroke="#090d10" stroke-width="13" stroke-linecap="round" opacity="0.4" />
            <path d={path} fill="none" stroke={wire.color} stroke-width="9" stroke-linecap="round" />
            <circle cx={dragPoint.x} cy={dragPoint.y} r="6" fill="#f59e0b" stroke="#090d10" stroke-width="1.5" />
          {/if}
          {#if wireSparkAt}
            <circle cx={wireSparkAt.x} cy={wireSparkAt.y} r="14" fill={wireSparkAt.color} opacity="0.7" />
          {/if}
        </svg>
      </div>

    {:else if task.type === 'scan'}
      <p class="task-hint">Initiate MedBay bio-sweep, then lock pulse inside the green resonance window.</p>
      <div class="hardware-bay medbay-chamber">
        <div class="scan-bay">
          <svg viewBox="0 0 110 128" class="scan-bean" aria-hidden="true">
            <ellipse cx="55" cy="112" rx="34" ry="8" fill="#0c2830" stroke="#34d399" stroke-width="2" />
            <ellipse cx="55" cy="112" rx="22" ry="4" fill="#10b981" fill-opacity="0.28" />
            <rect x="23" y="45" width="14" height="36" rx="6" fill={playerColor} opacity="0.75" stroke="#0b1418" stroke-width="2" />
            <rect x="36" y="79" width="14" height="24" rx="5" fill={playerColor} opacity="0.85" stroke="#0b1418" stroke-width="2" />
            <rect x="55" y="79" width="14" height="24" rx="5" fill={playerColor} opacity="0.92" stroke="#0b1418" stroke-width="2" />
            <rect x="33" y="21" width="40" height="68" rx="19" fill={playerColor} stroke="#0b1418" stroke-width="2.5" />
            <rect x="49" y="33" width="27" height="15" rx="7" fill="#bae6fd" stroke="#0b1418" stroke-width="2" />
            <rect x="53" y="36" width="14" height="4" rx="2" fill="#f0fdfa" opacity="0.85" />
          </svg>
          {#if scanStage !== 'idle'}
            <div
              class="scan-laser"
              style={`top:${scanStage === 'sweeping' ? 10 + scanSweepPct * 0.78 : 50 + Math.sin(scanPhaseTick * 0.22) * 32}%`}
            ></div>
          {/if}
        </div>
        <div class="scan-readout">
          <div><span>BIO ID</span><strong>{scanBioId}</strong></div>
          <div><span>HEIGHT</span><strong>{scanSweepPct > 25 ? scanHeight : 'SCANNING'}</strong></div>
          <div><span>WEIGHT</span><strong>{scanSweepPct > 55 ? `${scanWeight} LB` : 'SCANNING'}</strong></div>
          <div><span>BLOOD</span><strong>{scanSweepPct > 85 ? scanBlood : 'SCANNING'}</strong></div>
          <div><span>TARGET</span><strong>{scanTargetPulse} ± 11 BPM</strong></div>
        </div>
      </div>

      <svg viewBox="0 0 360 44" class="ecg-strip" aria-hidden="true">
        <rect x="0" y="0" width="360" height="44" rx="6" fill="#091519" stroke="#1e3a42" />
        <polyline
          fill="none"
          stroke="#34d399"
          stroke-width="2"
          points={Array.from({ length: 37 }, (_, i) => {
            const x = i * 10;
            const wavePhase = (i + scanPhaseTick) % 12;
            const amp = wavePhase === 5 ? -14 : wavePhase === 6 ? 12 : wavePhase === 4 ? 5 : 0;
            return `${x},${24 + amp}`;
          }).join(' ')}
        />
      </svg>

      {#if scanStage === 'idle'}
        <button class="task-action primary-task-btn" onclick={() => (scanStage = 'sweeping')}>
          STEP ON SCANNER PAD
        </button>
      {:else if scanStage === 'sweeping'}
        <div class="task-meter"><i style={`--progress:${scanSweepPct}%`}></i></div>
        <p class="task-hint">Analyzing biological signature… {Math.round(scanSweepPct)}%</p>
      {:else}
        <div class="zone-track">
          <div
            class="zone-window"
            style={`left:${((scanTargetPulse - 11 - 44) / 60) * 100}%;width:${(22 / 60) * 100}%`}
          ></div>
          <div
            class="zone-cursor"
            class:in-zone={Math.abs(livePulse - scanTargetPulse) <= 11}
            style={`left:${((livePulse - 44) / 60) * 100}%`}
          ></div>
        </div>
        <button class="task-action primary-task-btn" onclick={verifyScanPulse}>
          LOCK BIO-PULSE ({Math.round(livePulse)} BPM)
        </button>
      {/if}

    {:else if task.type === 'engine'}
      {@const engineAligned = Math.abs(engineAngle - engineTargetAngle) <= 3}
      <p class="task-hint">
        Drag the vertical throttle lever to align nozzle thrust with <strong class="mono-hi">{engineTargetAngle > 0 ? '+' : ''}{engineTargetAngle}°</strong> ({engineFuelPsi} PSI).
      </p>
      <div class="hardware-bay engine-split">
        <div class="engine-viewport">
          <svg viewBox="0 0 230 164" class="engine-svg" aria-hidden="true">
            <rect x="0" y="0" width="230" height="164" rx="8" fill="#0b1318" />
            <line
              x1="78"
              y1="82"
              x2="218"
              y2={82 + Math.sin((engineTargetAngle * Math.PI) / 180) * 145}
              stroke="#34d399"
              stroke-width="2"
              stroke-dasharray="5 5"
              opacity="0.75"
            />
            <g transform={`translate(76, 82) rotate(${engineAngle})`}>
              <rect x="-44" y="-28" width="60" height="56" rx="9" fill="#2b3742" stroke="#94a3b8" stroke-width="2" />
              <polygon points="16,-22 50,-32 50,32 16,22" fill="#475569" stroke="#cbd5e1" stroke-width="2" />
              <polygon
                points={engineAligned ? '52,-20 124,0 52,20' : '52,-14 96,0 52,14'}
                fill={engineAligned ? '#34d399' : '#f59e0b'}
                opacity="0.82"
              />
            </g>
            <circle cx="76" cy="82" r="9" fill="#fbbf24" stroke="#0f172a" stroke-width="2" />
          </svg>
          <div class="engine-metrics">
            <span>NOZZLE {engineAngle > 0 ? '+' : ''}{engineAngle}°</span>
            <span class:aligned-text={engineAligned}>TARGET {engineTargetAngle > 0 ? '+' : ''}{engineTargetAngle}°</span>
          </div>
        </div>

        <div
          bind:this={engineTrackEl}
          class="engine-throttle-rail"
          role="slider"
          aria-label="Engine gimbal lever"
          aria-valuemin={-45}
          aria-valuemax={45}
          aria-valuenow={engineAngle}
          tabindex="0"
          onpointerdown={(e) => {
            engineDragging = true;
            (e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId);
            updateEngineFromPointer(e.clientY);
          }}
          onpointermove={(e) => {
            if (engineDragging) updateEngineFromPointer(e.clientY);
          }}
          onpointerup={() => (engineDragging = false)}
          onpointercancel={() => (engineDragging = false)}
          onkeydown={(e) => {
            if (e.key === 'ArrowUp') engineAngle = Math.min(45, engineAngle + 2);
            if (e.key === 'ArrowDown') engineAngle = Math.max(-45, engineAngle - 2);
          }}
        >
          <div class="engine-target-notch" style={`top:${((45 - engineTargetAngle) / 90) * 100}%`}></div>
          <div class="engine-handle" class:in-zone={engineAligned} style={`top:${((45 - engineAngle) / 90) * 100}%`}>
            ≡
          </div>
        </div>
      </div>
      <button class="task-action" class:primary-task-btn={engineAligned} onclick={lockEngine}>
        {engineAligned ? 'IGNITE & LOCK THRUSTER' : `ALIGN NOZZLE (${engineAngle > 0 ? '+' : ''}${engineAngle}°)`}
      </button>

    {:else if task.type === 'download'}
      {@const inTune = Math.abs(dlChannel - dlTargetChannel) <= 6}
      <p class="task-hint">
        {#if !dlLocked}
          Tune carrier wave to <strong class="mono-hi">{dlTargetChannel} MHz</strong> for Packet #{dlPacketId} ({dlSizeMb} MB).
        {:else}
          Hold transfer button to pull security logs onto your tablet.
        {/if}
      </p>

      {#if !dlLocked}
        <div class="hardware-bay">
          <svg viewBox="0 0 360 72" class="wave-scope" aria-hidden="true">
            <rect x="0" y="0" width="360" height="72" rx="6" fill="#091318" />
            <polyline
              fill="none"
              stroke="#34d399"
              stroke-width="2"
              stroke-dasharray="4 4"
              opacity="0.65"
              points={Array.from({ length: 46 }, (_, i) => {
                const x = i * 8;
                const y = 36 + Math.sin(i * (0.18 + dlTargetChannel * 0.004)) * 22;
                return `${x},${y}`;
              }).join(' ')}
            />
            <polyline
              fill="none"
              stroke={inTune ? '#34d399' : '#f59e0b'}
              stroke-width="2.5"
              points={Array.from({ length: 46 }, (_, i) => {
                const x = i * 8;
                const y = 36 + Math.sin(i * (0.18 + dlChannel * 0.004)) * 22;
                return `${x},${y}`;
              }).join(' ')}
            />
          </svg>
        </div>
        <div class="zone-track">
          <div class="zone-window" style={`left:${dlTargetChannel - 6}%;width:12%`}></div>
          <div class="zone-cursor" class:in-zone={inTune} style={`left:${dlChannel}%`}></div>
        </div>
        <input class="calibration" aria-label="Carrier frequency tuner" type="range" min="0" max="100" bind:value={dlChannel} />
        <button class="task-action" class:primary-task-btn={inTune} onclick={lockChannel}>
          {inTune ? `LOCK CARRIER (${dlChannel} MHz)` : `TUNE TO ${dlTargetChannel} MHz (${dlChannel})`}
        </button>
      {:else}
        <div class="hardware-bay transfer-visual">
          <div class="folder-node">
            <span>SOURCE</span>
            <strong>{task.room.slice(0, 6).toUpperCase()}</strong>
          </div>
          <div class="packet-lane">
            <div class="packet-beam"></div>
            <div class="flying-packet" style={`left:${dlPacketOffset}%`}>✉</div>
            <div class="flying-packet second" style={`left:${(dlPacketOffset + 50) % 100}%`}>▤</div>
          </div>
          <div class="folder-node">
            <span>TABLET</span>
            <strong>CREW</strong>
          </div>
        </div>
        <div class="task-meter"><i style={`--progress:${dlTransferPct}%`}></i></div>
        <button
          class="task-action primary-task-btn"
          onpointerdown={startTransferHold}
          onpointerup={stopTransferHold}
          onpointerleave={stopTransferHold}
          onpointercancel={stopTransferHold}
        >
          {dlHolding ? 'DOWNLOADING' : 'HOLD TO DOWNLOAD'} · {Math.round(dlTransferPct)}% ({Math.round((dlTransferPct / 100) * dlSizeMb)}/{dlSizeMb} MB)
        </button>
      {/if}

    {:else if task.type === 'sequence' && isReactorSimon}
      <p class="task-hint">
        Watch the cyan reactor sequence on the left, then mirror it on the right keypad (Round {simonRoundIdx + 1}/3).
      </p>
      <div class="simon-console">
        <div class="simon-panel">
          <div class="simon-leds">
            {#each [0, 1, 2] as roundLed (roundLed)}
              <span class="simon-led" class:on={simonRoundIdx > roundLed || completedFlash}></span>
            {/each}
          </div>
          <div class="simon-grid screen">
            {#each [0, 1, 2, 3, 4, 5, 6, 7, 8] as cell (`scr-${cell}`)}
              <div class="simon-cell" class:lit={simonPlaybackIdx === cell}></div>
            {/each}
          </div>
        </div>
        <div class="simon-panel">
          <div class="simon-leds">
            {#each [...simonRounds[simonRoundIdx]!.keys()] as stepIdx (stepIdx)}
              <span class="simon-led" class:on={stepIdx < simonInput.length}></span>
            {/each}
          </div>
          <div class="simon-grid keypad" class:bad={simonErrorFlash}>
            {#each [0, 1, 2, 3, 4, 5, 6, 7, 8] as key (`key-${key}`)}
              <button
                class="simon-key"
                disabled={simonShowing}
                onclick={() => pressSimonTile(key)}
                aria-label={`Reactor key ${key + 1}`}
              ></button>
            {/each}
          </div>
        </div>
      </div>

    {:else if task.type === 'sequence'}
      <p class="task-hint">
        Clear intake manifold panels in ascending numeric order: next <strong class="mono-hi">#{manifoldNext}</strong> of 10.
      </p>
      <div class="manifold-grid">
        {#each manifoldNumbers as num (num)}
          <button
            class="manifold-tile"
            class:cleared={num < manifoldNext}
            class:bad={manifoldBadTile === num}
            disabled={num < manifoldNext}
            onclick={() => pressManifoldTile(num)}
          >
            {num}
          </button>
        {/each}
      </div>

    {:else if task.type === 'asteroids' || (task.type === 'calibrate' && task.id === 'weapons-calibrate')}
      <p class="task-hint">
        Click asteroids drifting across the radar reticle to clear them ({asteroidsCleared}/{TARGET_ASTEROIDS}).
      </p>
      <div class="hardware-bay weapons-bay">
        <svg viewBox="0 0 360 200" class="weapons-svg">
          <rect x="0" y="0" width="360" height="200" rx="8" fill="#071512" />
          <circle cx="180" cy="100" r="78" fill="none" stroke="#134e4a" stroke-width="1.5" stroke-dasharray="4 4" />
          <circle cx="180" cy="100" r="42" fill="none" stroke="#134e4a" stroke-width="1" />
          <line x1="180" y1="8" x2="180" y2="192" stroke="#134e4a" stroke-width="1" />
          <line x1="20" y1="100" x2="340" y2="100" stroke="#134e4a" stroke-width="1" />

          {#each asteroids as rock (rock.id)}
            <g
              transform={`translate(${rock.x}, ${rock.y}) rotate(${rock.rot})`}
              class="asteroid-target"
              role="button"
              tabindex="0"
              aria-label="Blast asteroid"
              onpointerdown={(e) => {
                e.stopPropagation();
                blastAsteroid(rock.id, rock.x, rock.y);
              }}
              onkeydown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') blastAsteroid(rock.id, rock.x, rock.y);
              }}
            >
              <circle cx="0" cy="0" r={rock.r + 8} fill="transparent" />
              <polygon
                points={`-${rock.r},-${rock.r * 0.3} -${rock.r * 0.4},-${rock.r} ${rock.r * 0.6},-${rock.r * 0.7} ${rock.r},0 ${rock.r * 0.5},${rock.r * 0.8} -${rock.r * 0.6},${rock.r * 0.7}`}
                fill="#57534e"
                stroke="#a8a29e"
                stroke-width="2"
              />
              <circle cx={-rock.r * 0.25} cy={-rock.r * 0.15} r={rock.r * 0.22} fill="#44403c" />
            </g>
          {/each}

          {#if laserShot}
            <line x1="16" y1="196" x2={laserShot.x} y2={laserShot.y} stroke="#4ade80" stroke-width="3" />
            <line x1="344" y1="196" x2={laserShot.x} y2={laserShot.y} stroke="#4ade80" stroke-width="3" />
            <circle cx={laserShot.x} cy={laserShot.y} r="18" fill="#86efac" opacity="0.65" />
          {/if}
        </svg>
      </div>

    {:else if task.type === 'calibrate'}
      <p class="task-hint">Press CALIBRATE when the spinning contact tab aligns with the green relay notch ({distStage + 1}/3).</p>
      <div class="distributor-stack">
        {#each [0, 1, 2] as idx (idx)}
          {@const done = idx < distStage}
          {@const active = idx === distStage}
          <div class="dist-row" class:active class:done>
            <div class="dist-wheel">
              <div class="dist-rotor" style={`transform:rotate(${distAngles[idx]!}deg)`}></div>
              <div class="dist-target" style={`transform:rotate(${distTargets[idx]!}deg)`}></div>
            </div>
            <span>BREAKER 0{idx + 1}</span>
            <button
              class="task-action"
              class:primary-task-btn={active}
              disabled={!active}
              onclick={lockDistributorStage}
            >
              {done ? 'LOCKED' : active ? 'CALIBRATE' : 'WAIT'}
            </button>
          </div>
        {/each}
      </div>

    {:else}
      <p class="task-hint">Grab and swipe your ID badge smoothly across the magnetic reader.</p>
      <div class="hardware-bay card-bay">
        <div class="reader-head">
          <div class="reader-lcd">{cardStatus}</div>
          <div class="reader-leds">
            <span class="led red" class:on={cardLed === 'bad'}></span>
            <span class="led green" class:on={cardLed === 'ok'}></span>
          </div>
        </div>
        <div
          bind:this={cardTrackEl}
          class="card-swipe-track"
          role="group"
          aria-label="Magnetic card reader track"
          onpointermove={moveCardDrag}
          onpointerup={endCardDrag}
          onpointercancel={endCardDrag}
        >
          <div class="card-slot-groove"></div>
          <div
            class="id-badge"
            style={`left:${cardPosPct}%`}
            role="slider"
            aria-label="Crewmate ID card"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(cardPosPct)}
            tabindex="0"
            onpointerdown={startCardDrag}
          >
            <div class="badge-stripe"></div>
            <div class="badge-body">
              <span class="badge-bean" style={`--bean:${playerColor}`}></span>
              <div class="badge-text">
                <strong>{cardBadgeId}</strong>
                <small>{cardIssuedSector}</small>
              </div>
            </div>
          </div>
        </div>
      </div>
    {/if}

    {#if errorMsg}
      <p class="task-hint warning">{errorMsg}</p>
    {/if}

    <button type="button" class="close-task" onclick={onClose}>Cancel</button>
  </div>
</div>

<style>
  .task-backdrop {
    position: fixed;
    inset: 0;
    z-index: 24;
    background: rgba(5, 9, 12, 0.8);
    backdrop-filter: blur(6px);
    display: grid;
    place-items: center;
    padding: 18px;
  }
  .task-card {
    width: min(100%, 490px);
    padding: 22px 24px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 24px 90px rgba(0, 0, 0, 0.58);
    transition: border-color 180ms ease;
  }
  .task-card.task-done {
    border-color: var(--mint);
  }
  .task-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 12px;
  }
  .task-eyebrow {
    display: block;
    font-size: 12px;
    font-weight: 600;
    text-transform: capitalize;
    color: var(--acid);
  }
  .task-card h2 {
    margin: 4px 0 6px;
    font-family: var(--display);
    font-size: 21px;
    font-weight: 800;
    color: var(--text-strong);
  }
  .task-close-icon {
    min-width: 36px;
    min-height: 36px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text-strong);
    font-size: 20px;
    line-height: 1;
  }
  .task-hint {
    margin: 0 0 12px;
    font-size: 13px;
    color: var(--muted);
    line-height: 1.45;
  }
  .mono-hi {
    font-family: var(--mono);
    color: var(--acid);
    font-variant-numeric: tabular-nums;
  }
  .warning {
    margin-top: 10px;
    margin-bottom: 0;
    color: var(--coral);
    font-weight: 500;
  }
  .hardware-bay {
    margin: 10px 0 14px;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
  }
  .breaker-box {
    display: grid;
    gap: 12px;
    background: #141a1e;
  }
  .breaker-hazard {
    height: 10px;
    border-radius: 4px;
    background: repeating-linear-gradient(
      -45deg,
      #facc15 0 10px,
      #18181b 10px 20px
    );
  }
  .breaker-grid {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 10px;
    padding: 8px 4px;
  }
  .breaker-col {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 10px 6px;
    border-radius: 8px;
    border: 1px solid #334155;
    background: #1e293b;
    color: #94a3b8;
    font-family: var(--mono);
  }
  .breaker-col.on {
    border-color: #34d399;
    background: #162e29;
  }
  .breaker-led {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: #991b1b;
    border: 1px solid #090d10;
  }
  .breaker-led.lit {
    background: #34d399;
    box-shadow: 0 0 10px #34d399;
  }
  .breaker-slot {
    position: relative;
    width: 28px;
    height: 54px;
    border-radius: 6px;
    background: #090d10;
    border: 1px solid #475569;
  }
  .breaker-paddle {
    position: absolute;
    left: 3px;
    right: 3px;
    bottom: 4px;
    height: 22px;
    border-radius: 4px;
    background: #e11d48;
    border: 1px solid #fecdd3;
    transition: transform 120ms ease, background 120ms ease;
  }
  .breaker-paddle.up {
    transform: translateY(-24px);
    background: #34d399;
    border-color: #dcfce7;
  }
  .breaker-num {
    font-size: 10px;
    font-weight: 700;
  }
  .breaker-power-bar {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 10px;
    font-family: var(--mono);
    font-size: 10px;
    color: var(--muted);
  }
  .breaker-power-bar strong {
    color: var(--text-strong);
  }
  .task-meter.compact {
    margin: 0;
  }
  .chute-split,
  .engine-split {
    display: grid;
    grid-template-columns: 1fr 64px;
    gap: 12px;
    align-items: stretch;
  }
  .chute-rail {
    background: #0d161b;
  }
  .chute-open-zone {
    position: absolute;
    left: 6px;
    right: 6px;
    bottom: 6px;
    height: 36%;
    border-radius: 6px;
    background: rgba(52, 211, 153, 0.22);
    border: 1px dashed #34d399;
  }
  .fuel-bay {
    padding: 6px;
  }
  .leaf-target {
    cursor: pointer;
  }
  .comms-knobs {
    display: grid;
    gap: 8px;
    margin-bottom: 10px;
  }
  .comms-knobs label {
    display: grid;
    gap: 4px;
    font-family: var(--mono);
    font-size: 10px;
    color: var(--muted);
  }
  .comms-knobs .calibration {
    margin: 0;
  }
  .wires-bay {
    padding: 6px;
  }
  .wires-svg {
    width: 100%;
    height: auto;
    display: block;
    touch-action: none;
    user-select: none;
  }
  .wire-terminal,
  .wire-port {
    cursor: pointer;
  }
  .medbay-chamber {
    display: grid;
    grid-template-columns: 122px 1fr;
    gap: 14px;
    align-items: center;
  }
  .scan-bay {
    position: relative;
    height: 130px;
    border-radius: 8px;
    background: #0a191e;
    border: 1px solid #24505c;
    display: grid;
    place-items: center;
    overflow: hidden;
  }
  .scan-bean {
    width: 96px;
    height: 112px;
  }
  .scan-laser {
    position: absolute;
    left: 6px;
    right: 6px;
    height: 3px;
    background: #34d399;
    box-shadow: 0 0 12px #34d399;
  }
  .scan-readout {
    display: grid;
    gap: 7px;
    font-family: var(--mono);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .scan-readout div {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    border-bottom: 1px solid var(--line);
    padding-bottom: 4px;
  }
  .scan-readout div:last-child {
    border-bottom: 0;
    padding-bottom: 0;
  }
  .scan-readout span {
    color: var(--muted);
    font-size: 10px;
  }
  .scan-readout strong {
    color: var(--text-strong);
  }
  .ecg-strip {
    width: 100%;
    height: 44px;
    display: block;
    margin-bottom: 12px;
  }
  .engine-viewport {
    display: grid;
    gap: 6px;
  }
  .engine-svg {
    width: 100%;
    height: 156px;
    display: block;
    border-radius: 8px;
  }
  .engine-metrics {
    display: flex;
    justify-content: space-between;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .aligned-text {
    color: #34d399;
    font-weight: 700;
  }
  .engine-throttle-rail {
    position: relative;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: var(--input-bg);
    touch-action: none;
    user-select: none;
    cursor: ns-resize;
  }
  .engine-target-notch {
    position: absolute;
    left: 6px;
    right: 6px;
    height: 6px;
    transform: translateY(-50%);
    border-radius: 3px;
    background: rgba(52, 211, 153, 0.35);
    border: 1px solid #34d399;
  }
  .engine-handle {
    position: absolute;
    left: 5px;
    right: 5px;
    height: 28px;
    transform: translateY(-50%);
    border-radius: 6px;
    border: 2px solid #cbd5e1;
    background: #334155;
    color: #f8fafc;
    display: grid;
    place-items: center;
    font-weight: 700;
  }
  .engine-handle.in-zone {
    border-color: #34d399;
    background: #065f46;
  }
  .wave-scope {
    width: 100%;
    height: 82px;
    display: block;
  }
  .transfer-visual {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 12px;
    padding: 16px 14px;
  }
  .folder-node {
    padding: 8px 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--input-bg);
    display: grid;
    gap: 2px;
    text-align: center;
    font-family: var(--mono);
  }
  .folder-node span {
    font-size: 9px;
    color: var(--muted);
  }
  .folder-node strong {
    font-size: 11px;
    color: var(--text-strong);
  }
  .packet-lane {
    position: relative;
    height: 28px;
    display: flex;
    align-items: center;
    overflow: hidden;
  }
  .packet-beam {
    width: 100%;
    height: 3px;
    background: var(--line);
    border-radius: 2px;
  }
  .flying-packet {
    position: absolute;
    top: 50%;
    transform: translate(-50%, -50%);
    font-size: 15px;
    color: var(--acid);
  }
  .flying-packet.second {
    color: var(--mint);
  }
  .simon-console {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
    margin: 12px 0 14px;
  }
  .simon-panel {
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    display: grid;
    gap: 10px;
  }
  .simon-leds {
    display: flex;
    justify-content: center;
    gap: 8px;
  }
  .simon-led {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--input-bg);
    border: 1px solid var(--line);
  }
  .simon-led.on {
    background: #34d399;
    border-color: #6ee7b7;
  }
  .simon-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
  }
  .simon-cell,
  .simon-key {
    aspect-ratio: 1;
    border-radius: 6px;
    border: 1px solid var(--line);
    background: #0d161b;
  }
  .simon-cell.lit {
    background: #38bdf8;
    border-color: #bae6fd;
    box-shadow: 0 0 12px rgba(56, 189, 248, 0.7);
  }
  .simon-key {
    background: var(--surface-alt);
  }
  .simon-key:hover:not(:disabled) {
    border-color: var(--acid);
  }
  .simon-key:active:not(:disabled) {
    background: var(--acid);
  }
  .simon-grid.keypad.bad {
    border-color: var(--coral);
  }
  .manifold-grid {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 8px;
    margin: 14px 0;
  }
  .manifold-tile {
    height: 50px;
    border-radius: 8px;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--text-strong);
    font-family: var(--mono);
    font-size: 16px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .manifold-tile.cleared {
    background: rgba(52, 211, 153, 0.22);
    border-color: #34d399;
    color: #34d399;
  }
  .manifold-tile.bad {
    border-color: var(--coral);
    color: var(--coral);
  }
  .weapons-bay {
    padding: 6px;
  }
  .weapons-svg {
    width: 100%;
    height: auto;
    display: block;
    cursor: crosshair;
  }
  .asteroid-target {
    cursor: crosshair;
  }
  .distributor-stack {
    display: grid;
    gap: 10px;
    margin: 12px 0 14px;
  }
  .dist-row {
    display: grid;
    grid-template-columns: 48px 1fr auto;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    font-family: var(--mono);
    font-size: 11px;
  }
  .dist-row.done {
    border-color: var(--mint);
    color: var(--mint);
  }
  .dist-wheel {
    position: relative;
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: var(--input-bg);
    border: 2px solid var(--line);
  }
  .dist-rotor {
    position: absolute;
    inset: 4px;
    border-radius: 50%;
    border-top: 5px solid var(--acid);
  }
  .dist-target {
    position: absolute;
    inset: -2px;
    border-radius: 50%;
    border-top: 4px solid #34d399;
  }
  .card-bay {
    display: grid;
    gap: 12px;
    padding: 12px;
  }
  .reader-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 12px;
    border-radius: 8px;
    background: #0d161b;
    border: 1px solid var(--line);
  }
  .reader-lcd {
    font-family: var(--mono);
    font-size: 11px;
    color: #34d399;
    letter-spacing: 0.04em;
  }
  .reader-leds {
    display: flex;
    gap: 6px;
  }
  .led {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #1f2937;
  }
  .led.red.on {
    background: #ef4444;
    box-shadow: 0 0 8px #ef4444;
  }
  .led.green.on {
    background: #34d399;
    box-shadow: 0 0 8px #34d399;
  }
  .card-swipe-track {
    position: relative;
    height: 92px;
    border-radius: 8px;
    background: var(--input-bg);
    border: 1px solid var(--line);
    touch-action: none;
    user-select: none;
    overflow: hidden;
  }
  .card-slot-groove {
    position: absolute;
    left: 10px;
    right: 10px;
    top: 14px;
    height: 8px;
    border-radius: 4px;
    background: #090e12;
  }
  .id-badge {
    position: absolute;
    top: 20px;
    transform: translateX(-10%);
    width: 128px;
    height: 64px;
    border-radius: 7px;
    background: #e2ecf2;
    color: #0f172a;
    border: 2px solid #94a3b8;
    cursor: grab;
    overflow: hidden;
    box-shadow: 0 6px 14px rgba(0, 0, 0, 0.45);
  }
  .badge-stripe {
    height: 10px;
    background: #1e293b;
  }
  .badge-body {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px;
  }
  .badge-bean {
    width: 22px;
    height: 28px;
    border-radius: 10px 10px 6px 6px;
    background: var(--bean);
    border: 1.5px solid #0f172a;
    position: relative;
    flex-shrink: 0;
  }
  .badge-bean::after {
    content: '';
    position: absolute;
    top: 5px;
    right: 2px;
    width: 11px;
    height: 6px;
    border-radius: 3px;
    background: #bae6fd;
  }
  .badge-text {
    display: grid;
    font-family: var(--mono);
    line-height: 1.2;
  }
  .badge-text strong {
    font-size: 10px;
  }
  .badge-text small {
    font-size: 8px;
    color: #475569;
  }
  .zone-track {
    position: relative;
    height: 16px;
    border-radius: 8px;
    background: var(--input-bg);
    border: 1px solid var(--line);
    margin: 10px 0 8px;
    overflow: hidden;
  }
  .zone-window {
    position: absolute;
    top: 0;
    bottom: 0;
    background: rgba(52, 211, 153, 0.3);
    border-left: 2px solid #34d399;
    border-right: 2px solid #34d399;
  }
  .zone-cursor {
    position: absolute;
    top: 2px;
    bottom: 2px;
    width: 6px;
    transform: translateX(-50%);
    border-radius: 3px;
    background: var(--coral);
  }
  .zone-cursor.in-zone {
    background: #34d399;
  }
  .task-meter {
    height: 12px;
    border-radius: 6px;
    overflow: hidden;
    background: var(--input-bg);
    border: 1px solid var(--line);
    margin: 12px 0;
  }
  .task-meter i {
    display: block;
    width: var(--progress);
    height: 100%;
    background: var(--acid);
    transition: width 0.08s;
  }
  .calibration {
    width: 100%;
    margin: 10px 0 12px;
    accent-color: var(--acid);
  }
  .task-action,
  .close-task {
    width: 100%;
    min-height: 42px;
    padding: 0 14px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--surface-alt);
    color: var(--text-strong);
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
  }
  .primary-task-btn {
    border-color: var(--acid);
    background: var(--acid);
    color: var(--accent-text);
    font-weight: 700;
  }
  .close-task {
    margin-top: 10px;
    background: transparent;
    color: var(--muted);
  }
  .close-task:hover {
    color: var(--text-strong);
    border-color: var(--text-strong);
  }
  .reactor-bay {
    display: grid;
    grid-template-columns: 150px 1fr;
    gap: 14px;
    align-items: center;
    background: #101820;
  }
  .handprint-pad {
    min-height: 136px;
    border-radius: 12px;
    border: 2px solid #ef4444;
    background: rgba(127, 29, 29, 0.25);
    color: #fca5a5;
    display: grid;
    place-items: center;
    gap: 6px;
    padding: 10px;
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
    touch-action: none;
    user-select: none;
  }
  .handprint-pad.holding {
    border-color: #34d399;
    background: rgba(6, 95, 70, 0.42);
    color: #6ee7b7;
  }
  .handprint-svg {
    width: 58px;
    height: 64px;
  }
  .reactor-readout {
    display: grid;
    gap: 10px;
  }
  .reactor-waves {
    height: 44px;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 6px;
    padding: 6px 10px;
    border-radius: 8px;
    background: #081016;
    border: 1px solid var(--line);
  }
  .reactor-waves span {
    flex: 1;
    height: 28%;
    border-radius: 3px;
    background: #ef4444;
    transition: height 150ms ease, background-color 150ms ease;
  }
  .reactor-waves.active span {
    background: #34d399;
    height: 82%;
  }
  .o2-keypad-bay {
    display: grid;
    grid-template-columns: 128px 1fr;
    gap: 14px;
    align-items: start;
    background: #121a21;
  }
  .o2-sticky {
    padding: 12px 10px;
    border-radius: 4px 4px 12px 4px;
    background: #fef08a;
    color: #1e293b;
    display: grid;
    gap: 4px;
    transform: rotate(-3deg);
    box-shadow: 0 8px 18px rgba(0, 0, 0, 0.35);
    font-family: var(--mono);
  }
  .o2-sticky span {
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.05em;
  }
  .o2-sticky strong {
    font-size: 20px;
    font-weight: 800;
    letter-spacing: 0.14em;
  }
  .o2-keypad-console {
    display: grid;
    gap: 8px;
  }
  .o2-lcd {
    padding: 8px 12px;
    border-radius: 7px;
    background: #071214;
    border: 1px solid #1e3a42;
    color: #34d399;
    font-family: var(--mono);
    font-size: 18px;
    font-weight: 700;
    text-align: center;
    letter-spacing: 0.14em;
  }
  .o2-numpad {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
  }
  .o2-key {
    min-height: 40px;
    border-radius: 7px;
    border: 1px solid var(--line);
    background: var(--surface-alt);
    color: var(--text-strong);
    font-family: var(--mono);
    font-size: 15px;
    font-weight: 700;
  }
  .o2-key:hover {
    border-color: var(--acid);
    color: var(--acid);
  }
  @media (max-width: 480px) {
    .reactor-bay,
    .o2-keypad-bay {
      grid-template-columns: 1fr;
    }
  }
</style>
