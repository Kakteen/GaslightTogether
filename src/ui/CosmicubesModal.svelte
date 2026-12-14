<script lang="ts">
  import { getCosmeticItem } from '../game/cosmetics';
  import {
    canUnlockCube,
    canUnlockCubeNode,
    COSMICUBES,
    getCosmicube,
    type CosmicubeDefinition,
    type CosmicubeNode,
    type ProgressionState,
  } from '../game/cosmicubes';
  import type { CosmeticLoadout, CosmeticSlot } from '../game/types';
  import CrewAvatar from './CrewAvatar.svelte';
  import { playUiTone } from './sound';

  let {
    playerName = 'Pilot',
    color,
    cosmetics,
    progression,
    initialCubeId = null,
    onUnlockCube,
    onActivateCube,
    onUnlockNode,
    onEquipCosmetic,
    onClose,
  }: {
    playerName?: string;
    color: string;
    cosmetics: CosmeticLoadout;
    progression: ProgressionState;
    initialCubeId?: string | null;
    onUnlockCube: (cubeId: string) => void;
    onActivateCube: (cubeId: string) => void;
    onUnlockNode: (cubeId: string, nodeId: string, slot: CosmeticSlot, itemId: string) => void;
    onEquipCosmetic: (slot: CosmeticSlot, itemId: string) => void;
    onClose: () => void;
  } = $props();

  let selectedCubeId = $state<string>('skeld-recruit');
  let focusedNodeId = $state<string | null>(null);

  $effect(() => {
    if (initialCubeId && getCosmicube(initialCubeId)) {
      selectedCubeId = initialCubeId;
    } else if (progression.activeCubeId && getCosmicube(progression.activeCubeId)) {
      selectedCubeId = progression.activeCubeId;
    }
  });

  const cube: CosmicubeDefinition = $derived(
    getCosmicube(selectedCubeId) ?? COSMICUBES[0]!,
  );
  const cubeUnlocked = $derived(progression.unlockedCubes.includes(cube.id));
  const cubeActive = $derived(progression.activeCubeId === cube.id);
  const cubePods = $derived(progression.podsByCube[cube.id] ?? 0);
  const unlockedNodeIds = $derived(progression.unlockedNodesByCube[cube.id] ?? []);
  const unlockedCount = $derived(unlockedNodeIds.length);
  const totalCount = $derived(cube.nodes.length);

  const focusedNode: CosmicubeNode | null = $derived(
    cube.nodes.find((n) => n.id === focusedNodeId) ?? cube.nodes[0] ?? null,
  );

  function isNodeUnlocked(nodeId: string): boolean {
    return unlockedNodeIds.includes(nodeId);
  }

  function isNodeEquipped(node: CosmicubeNode): boolean {
    return cosmetics[node.slot] === node.itemId;
  }

  function hasParentAccess(node: CosmicubeNode): boolean {
    if (node.parentIds.length === 0) return true;
    return node.parentIds.some((pid) => unlockedNodeIds.includes(pid));
  }

  function handleNodeClick(node: CosmicubeNode) {
    focusedNodeId = node.id;
    if (isNodeUnlocked(node.id)) {
      playUiTone(650, 0.06);
      onEquipCosmetic(node.slot, node.itemId);
      return;
    }
    if (canUnlockCubeNode(progression, cube.id, node.id)) {
      playUiTone(760, 0.09);
      onUnlockNode(cube.id, node.id, node.slot, node.itemId);
    } else {
      playUiTone(300, 0.06);
    }
  }

  function previewCosmeticsFor(node: CosmicubeNode): CosmeticLoadout {
    return {
      ...cosmetics,
      [node.slot]: node.itemId,
    };
  }
</script>

<div
  class="cube-backdrop"
  role="presentation"
  onclick={onClose}
  onkeydown={(event) => event.key === 'Escape' && onClose()}
>
  <div
    class="cube-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="cosmicubes-title"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
      event.stopPropagation();
    }}
  >
    <header class="cube-head">
      <div>
        <p class="cube-eyebrow">Cosmicubes · Earn Beans &amp; Pods in Matches</p>
        <h2 id="cosmicubes-title">Cosmicube Progression</h2>
      </div>

      <div class="cube-currencies">
        <span class="balance-badge">
          <i class="bean-icon" aria-hidden="true"></i>
          <strong>{progression.beans}</strong> Beans
        </span>
        <span class="balance-badge pods" style={`--accent:${cube.accent}`}>
          <i class="pod-icon" aria-hidden="true"></i>
          <strong>{cubePods}</strong> {cube.podName}
        </span>
        <button type="button" class="close-btn" aria-label="Close Cosmicubes" onclick={onClose}>
          ×
        </button>
      </div>
    </header>

    <div class="cube-tabs" role="tablist" aria-label="Available Cosmicubes">
      {#each COSMICUBES as entry (entry.id)}
        {@const owned = progression.unlockedCubes.includes(entry.id)}
        {@const active = progression.activeCubeId === entry.id}
        {@const done = (progression.unlockedNodesByCube[entry.id] ?? []).length}
        <button
          type="button"
          role="tab"
          aria-selected={cube.id === entry.id}
          class="cube-tab"
          class:selected={cube.id === entry.id}
          style={`--accent:${entry.accent}`}
          onclick={() => {
            playUiTone(540, 0.05);
            selectedCubeId = entry.id;
            focusedNodeId = entry.nodes[0]?.id ?? null;
          }}
        >
          <span class="cube-tab-top">
            <strong>{entry.name}</strong>
            {#if active}
              <em class="active-chip">Active</em>
            {:else if !owned}
              <em class="cost-chip">{entry.unlockCostBeans} Beans</em>
            {/if}
          </span>
          <small>{done}/{entry.nodes.length} unlocked · {progression.podsByCube[entry.id] ?? 0} Pods</small>
        </button>
      {/each}
    </div>

    <div class="cube-banner" style={`--accent:${cube.accent}`}>
      <div class="cube-banner-copy">
        <strong>{cube.name}</strong>
        <span>{cube.subtitle} · {unlockedCount}/{totalCount} nodes unlocked</span>
      </div>
      <div class="cube-banner-actions">
        {#if !cubeUnlocked}
          <button
            type="button"
            class="cube-action-btn primary"
            disabled={!canUnlockCube(progression, cube.id)}
            onclick={() => {
              playUiTone(740, 0.08);
              onUnlockCube(cube.id);
            }}
          >
            Unlock Cube ({cube.unlockCostBeans} Beans)
          </button>
        {:else if !cubeActive}
          <button
            type="button"
            class="cube-action-btn"
            onclick={() => {
              playUiTone(620, 0.06);
              onActivateCube(cube.id);
            }}
          >
            Activate for Matches
          </button>
        {:else}
          <span class="active-indicator">Active Cube · Earning {cube.podName}</span>
        {/if}
      </div>
    </div>

    <div class="cube-workspace">
      <div class="graph-scroll">
        <div class="graph-canvas" style={`--accent:${cube.accent}`}>
          <svg class="graph-edges" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {#each cube.nodes as node (node.id)}
              {#each node.parentIds as parentId (parentId)}
                {@const parent = cube.nodes.find((n) => n.id === parentId)}
                {#if parent}
                  {@const edgeLit = isNodeUnlocked(parent.id) && isNodeUnlocked(node.id)}
                  {@const edgeReady = isNodeUnlocked(parent.id) && !isNodeUnlocked(node.id)}
                  <line
                    x1={parent.x}
                    y1={parent.y}
                    x2={node.x}
                    y2={node.y}
                    stroke={edgeLit ? cube.accent : edgeReady ? '#94a3b8' : '#334155'}
                    stroke-width={edgeLit ? '0.9' : '0.55'}
                    stroke-dasharray={edgeReady ? '1.6 1.2' : undefined}
                    stroke-opacity={edgeLit ? '0.95' : '0.65'}
                  />
                {/if}
              {/each}
            {/each}
          </svg>

          {#each cube.nodes as node (node.id)}
            {@const item = getCosmeticItem(node.slot, node.itemId)}
            {@const unlocked = isNodeUnlocked(node.id)}
            {@const equipped = isNodeEquipped(node)}
            {@const canUnlock = canUnlockCubeNode(progression, cube.id, node.id)}
            {@const reachable = cubeUnlocked && hasParentAccess(node)}
            <button
              type="button"
              class="dag-node"
              class:unlocked
              class:equipped
              class:can-unlock={canUnlock}
              class:reachable
              class:focused={focusedNode?.id === node.id}
              style={`left:${node.x}%;top:${node.y}%;--accent:${cube.accent}`}
              title={`${item.name} (${node.costPods} ${cube.podName})`}
              onclick={() => handleNodeClick(node)}
            >
              {#if node.slot === 'nameplate'}
                <span
                  class="node-plate-chip"
                  style={`background: linear-gradient(125deg, ${item.accent ?? '#1e293b'}, ${item.secondary ?? '#475569'})`}
                >
                  Plate
                </span>
              {:else}
                <CrewAvatar {color} cosmetics={previewCosmeticsFor(node)} alive={true} size={28} />
              {/if}
              <span class="node-cost">
                {#if equipped}
                  Equipped
                {:else if unlocked}
                  Owned
                {:else}
                  {node.costPods}
                {/if}
              </span>
            </button>
          {/each}
        </div>
      </div>

      {#if focusedNode}
        {@const item = getCosmeticItem(focusedNode.slot, focusedNode.itemId)}
        {@const unlocked = isNodeUnlocked(focusedNode.id)}
        {@const equipped = isNodeEquipped(focusedNode)}
        {@const canUnlock = canUnlockCubeNode(progression, cube.id, focusedNode.id)}
        {@const reachable = cubeUnlocked && hasParentAccess(focusedNode)}
        <aside class="node-inspector">
          <div class="inspector-preview">
            {#if focusedNode.slot === 'nameplate'}
              <div
                class="inspector-plate"
                style={`background: linear-gradient(125deg, ${item.accent ?? '#1e293b'}, ${item.secondary ?? '#475569'})`}
              >
                <span>{playerName}</span>
              </div>
            {:else}
              <CrewAvatar
                {color}
                cosmetics={previewCosmeticsFor(focusedNode)}
                alive={true}
                size={68}
              />
            {/if}
          </div>

          <div class="inspector-meta">
            <span class="slot-label">{focusedNode.slot}</span>
            <h3>{item.name}</h3>
            <p>{item.description}</p>
          </div>

          <div class="inspector-foot">
            {#if equipped}
              <span class="status-pill equipped">Currently Equipped</span>
            {:else if unlocked}
              <button
                type="button"
                class="inspect-btn primary"
                onclick={() => {
                  playUiTone(640, 0.06);
                  onEquipCosmetic(focusedNode.slot, focusedNode.itemId);
                }}
              >
                Equip Now
              </button>
            {:else if !cubeUnlocked}
              <span class="status-pill locked">Unlock {cube.name} first</span>
            {:else if !reachable}
              <span class="status-pill locked">Unlock a connected previous node first</span>
            {:else}
              <button
                type="button"
                class="inspect-btn primary"
                disabled={!canUnlock}
                onclick={() => {
                  playUiTone(760, 0.09);
                  onUnlockNode(cube.id, focusedNode.id, focusedNode.slot, focusedNode.itemId);
                }}
              >
                {canUnlock
                  ? `Unlock & Equip (${focusedNode.costPods} Pods)`
                  : `Need ${focusedNode.costPods} ${cube.podName}`}
              </button>
            {/if}
          </div>
        </aside>
      {/if}
    </div>
  </div>
</div>

<style>
  .cube-backdrop {
    position: fixed;
    inset: 0;
    z-index: 42;
    background: rgba(3, 6, 11, 0.84);
    backdrop-filter: blur(7px);
    display: grid;
    place-items: center;
    padding: 16px;
  }
  .cube-modal {
    width: min(100%, 980px);
    height: min(670px, 93vh);
    display: flex;
    flex-direction: column;
    border: 2px solid color-mix(in srgb, var(--acid) 34%, var(--line));
    border-radius: 16px;
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 30px 95px rgba(0, 0, 0, 0.75);
    overflow: hidden;
  }
  .cube-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    padding: 14px 18px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
  }
  .cube-eyebrow {
    margin: 0 0 2px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--acid);
  }
  .cube-head h2 {
    margin: 0;
    font-family: var(--display);
    font-size: 20px;
    font-weight: 800;
    color: var(--text-strong);
  }
  .cube-currencies {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .balance-badge {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding: 0 11px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--input-bg);
    font-size: 12px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .balance-badge strong {
    font-family: var(--mono);
    color: var(--text-strong);
  }
  .bean-icon {
    width: 9px;
    height: 11px;
    border-radius: 50%;
    background: #fbbf24;
    border: 1.5px solid #0b1014;
  }
  .pod-icon {
    width: 10px;
    height: 10px;
    border-radius: 3px;
    background: var(--accent, var(--acid));
    border: 1.5px solid #0b1014;
  }
  .close-btn {
    min-width: 36px;
    min-height: 36px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--input-bg);
    color: var(--text-strong);
    font-size: 20px;
    line-height: 1;
  }
  .cube-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
    padding: 10px 16px;
    border-bottom: 1px solid var(--line);
    background: var(--surface-alt);
  }
  .cube-tab {
    padding: 9px 12px;
    border: 1.5px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text-strong);
    text-align: left;
    display: grid;
    gap: 3px;
  }
  .cube-tab.selected {
    border-color: var(--accent, var(--acid));
    box-shadow: inset 0 0 0 1px var(--accent, var(--acid));
  }
  .cube-tab-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 13px;
  }
  .cube-tab small {
    font-size: 11px;
    color: var(--muted);
  }
  .active-chip,
  .cost-chip {
    font-style: normal;
    font-size: 10.5px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 6px;
  }
  .active-chip {
    background: color-mix(in srgb, var(--mint) 20%, transparent);
    color: var(--mint);
  }
  .cost-chip {
    background: color-mix(in srgb, #fbbf24 18%, transparent);
    color: #fbbf24;
  }
  .cube-banner {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    padding: 10px 18px;
    border-bottom: 1px solid var(--line);
    background: color-mix(in srgb, var(--accent, var(--acid)) 10%, var(--surface));
  }
  .cube-banner-copy {
    display: grid;
    gap: 2px;
  }
  .cube-banner-copy strong {
    font-size: 14px;
    color: var(--text-strong);
  }
  .cube-banner-copy span {
    font-size: 12px;
    color: var(--muted);
  }
  .cube-action-btn {
    min-height: 36px;
    padding: 0 14px;
    border: 1px solid var(--accent, var(--acid));
    border-radius: 9px;
    background: var(--surface);
    color: var(--text-strong);
    font-size: 12.5px;
    font-weight: 700;
  }
  .cube-action-btn.primary {
    background: var(--accent, var(--acid));
    color: #091015;
    border: 0;
  }
  .cube-action-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .active-indicator {
    font-size: 12px;
    font-weight: 700;
    color: var(--mint);
  }
  .cube-workspace {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 1fr 250px;
  }
  .graph-scroll {
    overflow: auto;
    padding: 16px;
    background: radial-gradient(circle at 50% 45%, #111c29 0%, #070b10 85%);
  }
  .graph-canvas {
    position: relative;
    width: 100%;
    min-width: 560px;
    height: 100%;
    min-height: 350px;
  }
  .graph-edges {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .dag-node {
    position: absolute;
    transform: translate(-50%, -50%);
    width: 68px;
    padding: 6px 4px 5px;
    border: 2px solid #334155;
    border-radius: 12px;
    background: #101923;
    color: #e2e8f0;
    display: grid;
    justify-items: center;
    gap: 4px;
    transition: transform 120ms ease, border-color 140ms ease, box-shadow 140ms ease;
  }
  .dag-node:hover {
    transform: translate(-50%, -50%) scale(1.06);
  }
  .dag-node.focused {
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.22);
  }
  .dag-node.can-unlock {
    border-color: var(--accent, #38bdf8);
    box-shadow: 0 0 18px color-mix(in srgb, var(--accent, #38bdf8) 38%, transparent);
  }
  .dag-node.unlocked {
    border-color: #4ade80;
    background: #0d2219;
  }
  .dag-node.equipped {
    border-color: #facc15;
    box-shadow: 0 0 16px rgba(250, 204, 21, 0.32);
  }
  .dag-node:not(.reachable):not(.unlocked) {
    opacity: 0.52;
  }
  .node-plate-chip {
    width: 48px;
    height: 26px;
    border-radius: 6px;
    border: 1px solid rgba(255, 255, 255, 0.25);
    display: grid;
    place-items: center;
    font-size: 10px;
    font-weight: 800;
    color: #fff;
  }
  .node-cost {
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 700;
    color: #cbd5e1;
  }
  .dag-node.unlocked .node-cost {
    color: #86efac;
  }
  .dag-node.equipped .node-cost {
    color: #fde047;
  }
  .node-inspector {
    border-left: 1px solid var(--line);
    background: var(--surface);
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .inspector-preview {
    height: 144px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: radial-gradient(circle at 50% 60%, #172736 0%, #090f15 80%);
    display: grid;
    place-items: center;
    padding: 12px;
  }
  .inspector-plate {
    width: 100%;
    height: 52px;
    border-radius: 9px;
    border: 2px solid rgba(255, 255, 255, 0.22);
    display: flex;
    align-items: center;
    padding: 0 12px;
    font-weight: 800;
    font-size: 14px;
    color: #f8fafc;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.85);
  }
  .inspector-meta {
    display: grid;
    gap: 4px;
  }
  .slot-label {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--acid);
  }
  .inspector-meta h3 {
    margin: 0;
    font-family: var(--display);
    font-size: 18px;
    color: var(--text-strong);
  }
  .inspector-meta p {
    margin: 0;
    font-size: 12.5px;
    color: var(--muted);
    line-height: 1.45;
  }
  .inspector-foot {
    margin-top: auto;
  }
  .inspect-btn {
    width: 100%;
    min-height: 42px;
    padding: 0 12px;
    border: 0;
    border-radius: 10px;
    background: var(--acid);
    color: var(--accent-text);
    font-size: 13px;
    font-weight: 700;
  }
  .inspect-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .status-pill {
    display: block;
    text-align: center;
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: var(--input-bg);
    font-size: 12px;
    font-weight: 700;
  }
  .status-pill.equipped {
    border-color: var(--mint);
    color: var(--mint);
  }
  .status-pill.locked {
    color: var(--muted);
  }
  @media (max-width: 780px) {
    .cube-tabs {
      grid-template-columns: 1fr;
    }
    .cube-workspace {
      grid-template-columns: 1fr;
      grid-template-rows: 1fr auto;
    }
    .node-inspector {
      border-left: 0;
      border-top: 1px solid var(--line);
      flex-direction: row;
      align-items: center;
      flex-wrap: wrap;
    }
    .inspector-preview {
      width: 92px;
      height: 92px;
    }
    .inspector-foot {
      width: 100%;
    }
  }
</style>
