<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { TaskPoint } from '../game/map';

  let {
    task,
    onComplete,
    onClose,
  }: { task: TaskPoint; onComplete: (id: string) => void; onClose: () => void } = $props();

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

  const WIRE_DEFS = [
    { id: 0, label: 'CORAL', color: '#f06b55' },
    { id: 1, label: 'MINT', color: '#4cc9a5' },
    { id: 2, label: 'GOLD', color: '#f3bd55' },
    { id: 3, label: 'VIOLET', color: '#8e83f5' },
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
  const wireChannels = [
    `CH-${randInt(12, 39)}`,
    `CH-${randInt(41, 64)}`,
    `CH-${randInt(66, 84)}`,
    `CH-${randInt(86, 99)}`,
  ];

  // Randomized Sequence
  const sequenceAnswer = Array.from({ length: 4 }, () => randInt(1, 9));

  // Randomized Calibration
  const calibTarget = randInt(18, 82);
  const calibStart = calibTarget > 50 ? randInt(6, 26) : randInt(74, 94);
  const calibFreq = randInt(140, 890);

  // Randomized Download / Comms
  const dlTargetChannel = randInt(18, 82);
  const dlStartChannel = dlTargetChannel > 50 ? randInt(8, 25) : randInt(75, 92);
  const dlPacketId = randInt(100, 999);
  const dlSizeMb = randInt(28, 64);

  // Randomized Card Swipe
  const cardBadgeId = `CRW-${randInt(1000, 9999)}`;
  const cardTargetZone = randInt(58, 88);

  // Randomized MedBay Scan
  const scanBioId = `SK-${randInt(1000, 9999)}`;
  const scanHeight = `3'${randInt(3, 9)}"`;
  const scanWeight = randInt(84, 108);
  const scanBlood = ['O+', 'O-', 'A+', 'A-', 'B+', 'AB+'][randInt(0, 5)]!;
  const scanTargetPulse = randInt(58, 90);

  // Randomized Engine Alignment
  const engineTargetAngle = randInt(-14, 14);
  const engineStartAngle = engineTargetAngle >= 0 ? randInt(-44, -24) : randInt(24, 44);
  const engineFuelPsi = randInt(72, 96);

  // Interactive State
  let amount = $state(0);
  let wireIndex = $state<number | null>(null);
  let linked = $state<number[]>([]);
  let sequence = $state<number[]>([]);
  let error = $state(false);
  let errorMsg = $state('');

  let calibValue = $state(calibStart);
  let dlChannel = $state(dlStartChannel);
  let dlLocked = $state(false);

  let scanStage = $state<'idle' | 'sweeping' | 'pulse'>('idle');
  let scanSweepPct = $state(0);
  let livePulse = $state(48);
  let engineAngle = $state(engineStartAngle);

  let holdTimer: number | undefined;
  let scanTimer: number | undefined;
  let scanDir = 1;

  onMount(() => {
    if (task.type === 'scan') {
      scanTimer = window.setInterval(() => {
        if (scanStage === 'sweeping') {
          scanSweepPct = Math.min(100, scanSweepPct + 4);
          if (scanSweepPct >= 100) scanStage = 'pulse';
        }
        livePulse += scanDir * 1.4;
        if (livePulse >= 104) {
          livePulse = 104;
          scanDir = -1;
        } else if (livePulse <= 44) {
          livePulse = 44;
          scanDir = 1;
        }
      }, 45);
    }
  });

  function holdStart() {
    if (holdTimer !== undefined || !dlLocked) return;
    holdTimer = window.setInterval(() => {
      amount = Math.min(amount + 4, 100);
      if (amount === 100) finish();
    }, 55);
  }

  function holdEnd() {
    if (holdTimer !== undefined) window.clearInterval(holdTimer);
    holdTimer = undefined;
  }

  function pressNumber(value: number) {
    const next = [...sequence, value];
    const stepIdx = next.length - 1;
    if (value !== sequenceAnswer[stepIdx]) {
      sequence = [];
      error = true;
      errorMsg = 'Incorrect digit — sequence reset.';
      return;
    }
    error = false;
    errorMsg = '';
    sequence = next;
    if (sequence.length === sequenceAnswer.length) finish();
  }

  function lockChannel() {
    if (Math.abs(dlChannel - dlTargetChannel) <= 5) {
      dlLocked = true;
      error = false;
      errorMsg = '';
    } else {
      error = true;
      errorMsg = `Tune within ±5 MHz of ${dlTargetChannel} MHz first.`;
    }
  }

  function verifyScanPulse() {
    if (Math.abs(livePulse - scanTargetPulse) <= 10) {
      finish();
    } else {
      error = true;
      errorMsg = `Pulse out of range (${Math.round(livePulse)} BPM). Aim for ${scanTargetPulse} ± 10 BPM.`;
    }
  }

  function lockEngine() {
    if (Math.abs(engineAngle - engineTargetAngle) <= 3) {
      finish();
    } else {
      error = true;
      errorMsg = `Nozzle off-axis (${engineAngle > 0 ? '+' : ''}${engineAngle}°). Align to ${engineTargetAngle > 0 ? '+' : ''}${engineTargetAngle}° ± 3°.`;
    }
  }

  function confirmCard() {
    if (Math.abs(amount - cardTargetZone) <= 7) {
      finish();
    } else {
      error = true;
      errorMsg = `Position card inside the ${cardTargetZone - 7}–${cardTargetZone + 7}% reader window.`;
    }
  }

  function finish() {
    holdEnd();
    if (scanTimer !== undefined) window.clearInterval(scanTimer);
    onComplete(task.id);
    onClose();
  }

  onDestroy(() => {
    holdEnd();
    if (scanTimer !== undefined) window.clearInterval(scanTimer);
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
    role="dialog"
    aria-modal="true"
    aria-labelledby="task-title"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => event.stopPropagation()}
  >
    <header>
      <span class="eyebrow">SYSTEMS CHECK · {task.room.toUpperCase()}</span>
      <button aria-label="Close task" onclick={onClose}>×</button>
    </header>
    <h2 id="task-title">{task.name}</h2>

    {#if task.type === 'wires'}
      <p class="task-hint">Match each energized wire to its randomized conduit port.</p>
      <div class="wires">
        <div>
          {#each leftWires as wireId, idx (wireId)}
            {@const wire = WIRE_DEFS[wireId]!}
            <button
              class:linked={linked.includes(wireId)}
              class:active-wire={wireIndex === wireId}
              style={`--wire:${wire.color}`}
              disabled={linked.includes(wireId)}
              onclick={() => {
                wireIndex = wireId;
                error = false;
              }}
            >
              {wireIndex === wireId ? '● ' : ''}{wire.label} · {wireChannels[idx]}
            </button>
          {/each}
        </div>
        <div>
          {#each rightPorts as slot, i (`${slot}-${i}`)}
            {@const wire = WIRE_DEFS[slot]!}
            <button
              class:linked={linked.includes(slot)}
              style={`--wire:${wire.color}`}
              disabled={linked.includes(slot)}
              onclick={() => {
                if (wireIndex === slot && !linked.includes(slot)) {
                  linked = [...linked, slot];
                  wireIndex = null;
                  error = false;
                  errorMsg = '';
                  if (linked.length === 4) finish();
                } else {
                  wireIndex = null;
                  error = true;
                  errorMsg = 'Crossed conduit mismatch. Select matching wire color.';
                }
              }}
            >
              PORT {i + 1} · {linked.includes(slot) ? 'OK' : wire.label}
            </button>
          {/each}
        </div>
      </div>
      {#if error}<p class="task-hint warning">{errorMsg}</p>{/if}
    {:else if task.type === 'scan'}
      <p class="task-hint">
        Run biometric laser sweep, then lock vitals inside the randomized pulse window.
      </p>
      <div class="medbay-chamber">
        <div class="scan-bay">
          <svg viewBox="0 0 90 110" class="scan-bean" aria-hidden="true">
            <ellipse cx="45" cy="96" rx="28" ry="6" fill="#0d2a33" stroke="#34d399" stroke-width="1.5" />
            <rect x="20" y="38" width="12" height="30" rx="5" fill="#2c6f7a" />
            <rect x="29" y="18" width="34" height="58" rx="16" fill="#4cc9a5" stroke="#0d2228" stroke-width="2" />
            <rect x="33" y="70" width="11" height="20" rx="4" fill="#379b80" />
            <rect x="48" y="70" width="11" height="20" rx="4" fill="#379b80" />
            <rect x="42" y="28" width="22" height="13" rx="6" fill="#bae6fd" stroke="#0d2228" stroke-width="1.5" />
          </svg>
          {#if scanStage !== 'idle'}
            <div
              class="scan-laser"
              style={`top:${scanStage === 'sweeping' ? 10 + scanSweepPct * 0.78 : 50}%`}
            ></div>
          {/if}
        </div>
        <div class="scan-readout">
          <div><span>PATIENT ID</span><strong>{scanBioId}</strong></div>
          <div><span>HEIGHT / MASS</span><strong>{scanStage === 'idle' ? '---' : `${scanHeight} · ${scanWeight} lb`}</strong></div>
          <div><span>BLOOD TYPE</span><strong>{scanStage === 'idle' ? '---' : scanBlood}</strong></div>
          <div><span>TARGET PULSE</span><strong>{scanTargetPulse} ± 10 BPM</strong></div>
        </div>
      </div>

      {#if scanStage === 'idle'}
        <button class="task-action primary-task-btn" onclick={() => (scanStage = 'sweeping')}>
          STEP ON SCANNER
        </button>
      {:else if scanStage === 'sweeping'}
        <div class="task-meter"><i style={`--progress:${scanSweepPct}%`}></i></div>
        <p class="task-hint">Scanning DNA & mass… {scanSweepPct}%</p>
      {:else}
        <div class="zone-track">
          <div
            class="zone-window"
            style={`left:${((scanTargetPulse - 10 - 44) / 60) * 100}%;width:${(20 / 60) * 100}%`}
          ></div>
          <div
            class="zone-cursor"
            class:in-zone={Math.abs(livePulse - scanTargetPulse) <= 10}
            style={`left:${((livePulse - 44) / 60) * 100}%`}
          ></div>
        </div>
        <button class="task-action primary-task-btn" onclick={verifyScanPulse}>
          LOCK BIO-PULSE ({Math.round(livePulse)} BPM)
        </button>
      {/if}
      {#if error}<p class="task-hint warning">{errorMsg}</p>{/if}
    {:else if task.type === 'engine'}
      {@const engineAligned = Math.abs(engineAngle - engineTargetAngle) <= 3}
      <p class="task-hint">
        Gimbal the thruster nozzle to target vector <strong class="mono-hi">{engineTargetAngle > 0 ? '+' : ''}{engineTargetAngle}°</strong> ({engineFuelPsi} PSI).
      </p>
      <div class="engine-bay">
        <svg viewBox="0 0 220 120" class="engine-svg" aria-hidden="true">
          <line
            x1="40"
            y1="60"
            x2="205"
            y2={60 + Math.sin((engineTargetAngle * Math.PI) / 180) * 145}
            stroke="#34d399"
            stroke-width="2"
            stroke-dasharray="5 5"
            opacity="0.7"
          />
          <g transform={`translate(76, 60) rotate(${engineAngle})`}>
            <rect x="-36" y="-22" width="54" height="44" rx="8" fill="#2d3944" stroke="#94a3b8" stroke-width="2" />
            <polygon points="18,-18 46,-26 46,26 18,18" fill="#475569" stroke="#cbd5e1" stroke-width="2" />
            <line
              x1="46"
              y1="0"
              x2="132"
              y2="0"
              stroke={engineAligned ? '#34d399' : '#f59e0b'}
              stroke-width="3"
            />
          </g>
          <circle cx="76" cy="60" r="8" fill="#fbbf24" stroke="#0f172a" stroke-width="2" />
        </svg>
        <div class="engine-metrics">
          <span>CURRENT: <b>{engineAngle > 0 ? '+' : ''}{engineAngle}°</b></span>
          <span class:aligned-text={engineAligned}>
            TARGET: <b>{engineTargetAngle > 0 ? '+' : ''}{engineTargetAngle}° ± 3°</b>
          </span>
        </div>
      </div>
      <input
        class="calibration"
        aria-label="Engine nozzle gimbal angle"
        type="range"
        min="-45"
        max="45"
        bind:value={engineAngle}
      />
      <button
        class="task-action"
        class:primary-task-btn={engineAligned}
        onclick={lockEngine}
      >
        {engineAligned ? 'IGNITE & LOCK THRUSTER' : `ALIGN THRUSTER (${engineAngle > 0 ? '+' : ''}${engineAngle}°)`}
      </button>
      {#if error}<p class="task-hint warning">{errorMsg}</p>{/if}
    {:else if task.type === 'download'}
      {@const inTune = Math.abs(dlChannel - dlTargetChannel) <= 5}
      <p class="task-hint">
        Tune Packet #{dlPacketId} ({dlSizeMb} MB) to <strong class="mono-hi">{dlTargetChannel} MHz</strong>, then hold to transfer.
      </p>
      <div class="zone-track">
        <div
          class="zone-window"
          style={`left:${dlTargetChannel - 5}%;width:10%`}
        ></div>
        <div class="zone-cursor" class:in-zone={inTune} style={`left:${dlChannel}%`}></div>
      </div>
      {#if !dlLocked}
        <input
          class="calibration"
          aria-label="Frequency tuner"
          type="range"
          min="0"
          max="100"
          bind:value={dlChannel}
        />
        <button class="task-action" class:primary-task-btn={inTune} onclick={lockChannel}>
          {inTune ? `LOCK FREQUENCY (${dlChannel} MHz)` : `TUNE TO ${dlTargetChannel} MHz (${dlChannel})`}
        </button>
      {:else}
        <div class="task-meter"><i style={`--progress:${amount}%`}></i></div>
        <button
          class="task-action primary-task-btn"
          onpointerdown={holdStart}
          onpointerup={holdEnd}
          onpointerleave={holdEnd}
          onpointercancel={holdEnd}
        >
          HOLD TO TRANSFER ({Math.round((amount / 100) * dlSizeMb)} / {dlSizeMb} MB · {amount}%)
        </button>
      {/if}
      {#if error}<p class="task-hint warning">{errorMsg}</p>{/if}
    {:else if task.type === 'sequence'}
      <p class="task-hint">
        Enter randomized override code:
        <strong class="mono-hi">{sequenceAnswer.join(' · ')}</strong>
      </p>
      <div class="sequence">
        {#each [1, 2, 3, 4, 5, 6, 7, 8, 9] as digit (digit)}
          <button onclick={() => pressNumber(digit)}>{digit}</button>
        {/each}
      </div>
      <p class="task-hint" class:warning={error}>
        {error ? errorMsg : `INPUT ${sequence.length} / ${sequenceAnswer.length}`}
      </p>
    {:else if task.type === 'calibrate'}
      {@const calibMatched = Math.abs(calibValue - calibTarget) <= 4}
      <p class="task-hint">
        Stabilize optic ({calibFreq} THz) inside randomized zone <strong class="mono-hi">{calibTarget - 4}–{calibTarget + 4}</strong>.
      </p>
      <div class="zone-track">
        <div class="zone-window" style={`left:${calibTarget - 4}%;width:8%`}></div>
        <div class="zone-cursor" class:in-zone={calibMatched} style={`left:${calibValue}%`}></div>
      </div>
      <input
        class="calibration"
        aria-label="Optic phase calibration"
        type="range"
        min="0"
        max="100"
        bind:value={calibValue}
      />
      <button
        class="task-action"
        class:primary-task-btn={calibMatched}
        onclick={() =>
          calibMatched
            ? finish()
            : ((error = true), (errorMsg = `Out of phase (${calibValue}). Target is ${calibTarget} ± 4.`))}
      >
        LOCK CALIBRATION ({calibValue})
      </button>
      {#if error}<p class="task-hint warning">{errorMsg}</p>{/if}
    {:else}
      {@const cardInZone = Math.abs(amount - cardTargetZone) <= 7}
      <p class="task-hint">
        Badge <strong class="mono-hi">{cardBadgeId}</strong>: slide card into the green optical zone ({cardTargetZone - 7}–{cardTargetZone + 7}%) and confirm.
      </p>
      <div class="reader">
        <span>{cardBadgeId}</span>
        <div class="reader-slot">
          <div class="reader-zone" style={`left:${cardTargetZone - 7}%;width:14%`}></div>
          <div class="reader-card" class:in-zone={cardInZone} style={`left:${amount}%`}></div>
        </div>
      </div>
      <input
        class="card-swipe"
        aria-label="Slide access card"
        type="range"
        min="0"
        max="100"
        bind:value={amount}
      />
      <button class="task-action" class:primary-task-btn={cardInZone} onclick={confirmCard}>
        {cardInZone ? `CONFIRM SWIPE (${amount}%)` : `ALIGN TO READER SLOT (${amount}%)`}
      </button>
      {#if error}<p class="task-hint warning">{errorMsg}</p>{/if}
    {/if}

    <button class="close-task" onclick={onClose}>CLOSE</button>
  </div>
</div>

<style>
  .task-backdrop {
    position: fixed;
    inset: 0;
    z-index: 20;
    background: rgba(5, 10, 11, 0.78);
    backdrop-filter: blur(4px);
    display: grid;
    place-items: center;
    padding: 18px;
  }
  .task-card {
    width: min(100%, 460px);
    padding: 24px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 20px 80px rgba(0, 0, 0, 0.55);
  }
  .task-card header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .task-card header .eyebrow {
    margin: 0;
  }
  .task-card header button {
    min-width: 36px;
    min-height: 36px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text-strong);
    font-size: 20px;
  }
  .task-card h2 {
    margin: 14px 0 6px;
    font-size: 22px;
    color: var(--text-strong);
  }
  .task-hint {
    font-size: 13px;
    color: var(--muted);
    line-height: 1.5;
  }
  .mono-hi {
    font-family: var(--mono);
    color: var(--acid);
  }
  .warning {
    color: var(--coral);
  }
  .wires {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 14px;
    margin: 18px 0;
  }
  .wires > div {
    display: grid;
    gap: 9px;
  }
  .wires button {
    min-height: 40px;
    padding: 9px 10px;
    border: 1.5px solid var(--wire);
    border-radius: 8px;
    background: var(--surface);
    color: var(--wire);
    font: 11px var(--mono);
    text-align: left;
  }
  .wires button.active-wire {
    box-shadow: 0 0 0 2px var(--wire);
  }
  .wires button.linked {
    opacity: 0.36;
  }
  .medbay-chamber {
    display: grid;
    grid-template-columns: 110px 1fr;
    gap: 14px;
    margin: 14px 0;
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    align-items: center;
  }
  .scan-bay {
    position: relative;
    height: 112px;
    border-radius: 8px;
    background: #0d181e;
    border: 1px solid #264852;
    display: grid;
    place-items: center;
    overflow: hidden;
  }
  .scan-bean {
    width: 82px;
    height: 100px;
  }
  .scan-laser {
    position: absolute;
    left: 6px;
    right: 6px;
    height: 3px;
    background: #34d399;
    box-shadow: 0 0 10px #34d399;
  }
  .scan-readout {
    display: grid;
    gap: 6px;
    font-family: var(--mono);
    font-size: 11px;
  }
  .scan-readout div {
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .scan-readout span {
    color: var(--muted);
    font-size: 10px;
  }
  .scan-readout strong {
    color: var(--text-strong);
  }
  .engine-bay {
    margin: 14px 0 8px;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: #0d141a;
  }
  .engine-svg {
    width: 100%;
    height: 118px;
    display: block;
  }
  .engine-metrics {
    display: flex;
    justify-content: space-between;
    font-family: var(--mono);
    font-size: 11px;
    color: var(--muted);
    margin-top: 6px;
  }
  .engine-metrics b {
    color: var(--text-strong);
  }
  .aligned-text b {
    color: #34d399;
  }
  .zone-track {
    position: relative;
    height: 18px;
    border-radius: 9px;
    background: var(--input-bg);
    border: 1px solid var(--line);
    margin: 14px 0 6px;
    overflow: hidden;
  }
  .zone-window {
    position: absolute;
    top: 0;
    bottom: 0;
    background: rgba(52, 211, 153, 0.32);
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
    margin: 16px 0 14px;
  }
  .task-meter i {
    display: block;
    width: var(--progress);
    height: 100%;
    background: var(--acid);
    transition: width 0.08s;
  }
  .task-action,
  .close-task {
    width: 100%;
    min-height: 42px;
    padding: 10px 14px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface-alt);
    color: var(--text-strong);
    font: 11px var(--mono);
    letter-spacing: 0.06em;
  }
  .primary-task-btn {
    border-color: var(--acid);
    background: var(--acid);
    color: var(--accent-text);
    font-weight: 700;
  }
  .sequence {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    margin: 16px 0;
  }
  .sequence button {
    height: 46px;
    border-radius: 8px;
    background: var(--surface);
    border: 1px solid var(--line);
    color: var(--text-strong);
    font-size: 18px;
  }
  .sequence button:hover {
    border-color: var(--acid);
  }
  .calibration {
    width: 100%;
    margin: 14px 0 14px;
    accent-color: var(--acid);
  }
  .reader {
    margin: 14px 0 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    padding: 12px;
    display: grid;
    gap: 8px;
    color: var(--acid);
    font: 11px var(--mono);
  }
  .reader-slot {
    position: relative;
    height: 28px;
    border-radius: 6px;
    background: var(--input-bg);
    border: 1px solid var(--line);
    overflow: hidden;
  }
  .reader-zone {
    position: absolute;
    top: 0;
    bottom: 0;
    background: rgba(52, 211, 153, 0.28);
    border-left: 2px solid #34d399;
    border-right: 2px solid #34d399;
  }
  .reader-card {
    position: absolute;
    top: 4px;
    bottom: 4px;
    width: 12px;
    transform: translateX(-50%);
    border-radius: 3px;
    background: #e2ecf2;
  }
  .reader-card.in-zone {
    background: #34d399;
  }
  .card-swipe {
    width: 100%;
    margin-bottom: 12px;
    accent-color: var(--acid);
  }
  .close-task {
    margin-top: 10px;
    background: transparent;
    color: var(--muted);
  }
</style>
