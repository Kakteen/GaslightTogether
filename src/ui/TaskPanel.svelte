<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { TaskPoint } from '../game/map';

  let { task, onComplete, onClose }: { task: TaskPoint; onComplete: (id: string) => void; onClose: () => void } = $props();
  let amount = $state(0);
  let wireIndex = $state<number | null>(null);
  let linked = $state<number[]>([]);
  let sequence = $state<number[]>([]);
  let error = $state(false);
  const sequenceAnswer = [2, 4, 1];
  let holdTimer: number | undefined;

  function holdStart() {
    if (holdTimer !== undefined) return;
    holdTimer = window.setInterval(() => {
      amount = Math.min(amount + 3, 100);
      if (amount === 100) finish();
    }, 65);
  }
  function holdEnd() {
    if (holdTimer !== undefined) window.clearInterval(holdTimer);
    holdTimer = undefined;
  }
  function pressNumber(value: number) {
    sequence = [...sequence, value];
    error = sequence.some((item, index) => item !== sequenceAnswer[index]);
    if (error) sequence = [];
    if (sequence.length === sequenceAnswer.length) finish();
  }
  function finish() {
    holdEnd();
    onComplete(task.id);
    onClose();
  }

  onDestroy(() => holdEnd());
</script>

<div class="task-backdrop" role="presentation" onclick={onClose} onkeydown={(event) => event.key === 'Escape' && onClose()}>
  <div class="task-card" role="dialog" aria-modal="true" aria-labelledby="task-title" tabindex="-1" onclick={(event) => event.stopPropagation()} onkeydown={(event) => event.stopPropagation()}>
    <header><span class="eyebrow">SYSTEMS CHECK · {task.room.toUpperCase()}</span><button aria-label="Close task" onclick={onClose}>×</button></header>
    <h2 id="task-title">{task.name}</h2>
    {#if task.type === 'wires'}
      <p class="task-hint">Reconnect each matching circuit pair.</p>
      <div class="wires"><div>{#each ['CORAL', 'MINT', 'GOLD', 'VIOLET'] as label, i (label)}<button class:linked={linked.includes(i)} style={`--wire:${['#f06b55','#4cc9a5','#f3bd55','#8e83f5'][i]}`} onclick={() => (wireIndex = i)}>{wireIndex === i ? '● ' : ''}{label}</button>{/each}</div><div>{#each [2, 0, 3, 1] as slot, i (`${slot}-${i}`)}<button class:linked={linked.includes(slot)} style={`--wire:${['#f06b55','#4cc9a5','#f3bd55','#8e83f5'][slot]}`} onclick={() => { if (wireIndex === slot && !linked.includes(slot)) { linked = [...linked, slot]; wireIndex = null; error = false; if (linked.length === 4) finish(); } else { wireIndex = null; error = true; } }}>{['PORT A','PORT B','PORT C','PORT D'][i]}</button>{/each}</div></div>
      {#if error}<p class="task-hint warning">That circuit does not match. Try again.</p>{/if}
    {:else if task.type === 'download'}
      <p class="task-hint">Hold to route the data packet.</p><div class="task-meter"><i style={`--progress:${amount}%`}></i></div><button class="task-action" onpointerdown={holdStart} onpointerup={holdEnd} onpointerleave={holdEnd} onpointercancel={holdEnd}>HOLD TO TRANSFER · {amount}%</button>
    {:else if task.type === 'sequence'}
      <p class="task-hint">Enter the access sequence: 2 · 4 · 1</p><div class="sequence">{#each [1,2,3,4,5,6,7,8,9] as digit (digit)}<button onclick={() => pressNumber(digit)}>{digit}</button>{/each}</div><p class="task-hint">{error ? 'Sequence reset.' : `INPUT ${sequence.length} / 3`}</p>
    {:else if task.type === 'calibrate'}
      <p class="task-hint">Stabilize the optic at the target zone (70–75).</p><input class="calibration" type="range" min="0" max="100" bind:value={amount} style={`--value:${amount}%`} /><button class="task-action" onclick={() => Math.abs(amount - 72) <= 4 ? finish() : (error = true)}>LOCK CALIBRATION ({amount})</button>{#if error}<p class="task-hint warning">Signal is out of phase.</p>{/if}
    {:else}
      <p class="task-hint">Swipe the access card all the way to the right.</p><div class="reader"><span>ACCESS CARD</span><i style={`--progress:${amount}%`}></i></div><input class="card-swipe" aria-label="Swipe card" type="range" min="0" max="100" bind:value={amount} oninput={() => amount > 95 && finish()} />
    {/if}
    <button class="close-task" onclick={onClose}>CLOSE</button>
  </div>
</div>

<style>
  .task-backdrop{position:fixed;inset:0;z-index:20;background:rgba(5,10,11,.86);display:grid;place-items:center;padding:18px}
  .task-card{width:min(100%,440px);padding:24px;border:1px solid #4e6158;border-radius:12px;background:#162121;box-shadow:0 20px 80px rgba(0,0,0,.7)}
  .task-card header{display:flex;justify-content:space-between;align-items:center}
  .task-card header .eyebrow{margin:0}
  .task-card header button{min-width:36px;min-height:36px;border:0;background:transparent;color:#dfe8df;font-size:24px}
  .task-card h2{margin:16px 0 6px;font-size:24px}
  .task-hint{font-size:13px;color:#a9b5ad;line-height:1.5}
  .warning{color:#ff987c}
  .wires{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:20px 0}
  .wires>div{display:grid;gap:9px}
  .wires button{min-height:40px;padding:10px;border:1px solid var(--wire);border-radius:6px;background:#1c2927;color:var(--wire);font:11px var(--mono);text-align:left}
  .wires button.linked{opacity:.38}
  .task-meter{height:12px;border-radius:6px;overflow:hidden;background:#0b1112;margin:20px 0 16px}
  .task-meter i{display:block;width:var(--progress);height:100%;background:#c3ef79;transition:width .08s}
  .task-action,.close-task{width:100%;min-height:42px;padding:10px 14px;border:1px solid #5d7264;border-radius:8px;background:#22312d;color:#e5eee4;font:11px var(--mono);letter-spacing:.06em}
  .sequence{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:18px 0}
  .sequence button{height:48px;border-radius:8px;background:#22312e;border:1px solid #4d6156;color:#e5eee4;font-size:18px}
  .calibration{width:100%;margin:22px 0;accent-color:#c3ef79}
  .reader{height:72px;margin:20px 0 14px;border:1px solid #56685e;border-radius:8px;display:flex;align-items:center;justify-content:space-between;padding:15px;color:#c3ef79;font:11px var(--mono)}
  .reader i{width:10px;height:40px;background:#c3ef79;transform:translateX(calc(var(--progress) * -1));opacity:.35}
  .card-swipe{width:100%;accent-color:#c3ef79}
  .close-task{margin-top:12px;background:transparent}
</style>
