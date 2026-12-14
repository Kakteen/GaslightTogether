<script lang="ts">
  import {
    COSMETICS_BY_SLOT,
    getCosmeticItem,
    type CosmeticItem,
  } from '../game/cosmetics';
  import {
    findUnlockSourceForCosmetic,
    getCosmicube,
    isCosmeticUnlocked,
    type ProgressionState,
  } from '../game/cosmicubes';
  import { DEFAULT_SETTINGS, PLAYER_COLORS } from '../game/defaults';
  import { MAP_OPTIONS, MAPS } from '../game/map';
  import type { CosmeticLoadout, CosmeticSlot, GameSettings, MapId } from '../game/types';
  import type { LobbyPlayer } from '../net/protocol';
  import CrewAvatar from './CrewAvatar.svelte';
  import NameplateBadge from './NameplateBadge.svelte';
  import { playUiTone } from './sound';

  export type CustomizeTab = 'color' | 'hat' | 'visor' | 'skin' | 'pet' | 'nameplate' | 'game';

  let {
    playerName = 'Pilot',
    color,
    cosmetics,
    progression,
    players = [],
    me = '',
    isHost = true,
    gameSettings,
    privateRoom = false,
    initialTab = 'color',
    onChooseColor,
    onChooseCosmetic,
    onUpdateGameSettings,
    onOpenCosmicubes,
    onClose,
  }: {
    playerName?: string;
    color: string;
    cosmetics: CosmeticLoadout;
    progression: ProgressionState;
    players?: LobbyPlayer[];
    me?: string;
    isHost?: boolean;
    gameSettings?: GameSettings;
    privateRoom?: boolean;
    initialTab?: CustomizeTab;
    onChooseColor: (swatch: string) => void;
    onChooseCosmetic: (slot: CosmeticSlot, itemId: string) => void;
    onUpdateGameSettings?: (next: GameSettings, nextPrivate?: boolean) => void;
    onOpenCosmicubes: (cubeId?: string | null) => void;
    onClose: () => void;
  } = $props();

  let activeTab = $state<CustomizeTab>('color');
  let lockedHint = $state<{ item: CosmeticItem; cubeId: string; cubeName: string; costPods: number } | null>(null);

  $effect(() => {
    activeTab = initialTab;
    lockedHint = null;
  });

  const activeCube = $derived(getCosmicube(progression.activeCubeId));
  const activePods = $derived(
    activeCube ? (progression.podsByCube[activeCube.id] ?? 0) : 0,
  );
  const selectedMapId = $derived<MapId>(gameSettings?.mapId ?? 'skeld');

  const TABS: Array<{ id: CustomizeTab; label: string }> = $derived([
    { id: 'color', label: 'Color' },
    { id: 'hat', label: 'Hats' },
    { id: 'visor', label: 'Visors' },
    { id: 'skin', label: 'Skins' },
    { id: 'pet', label: 'Pets' },
    { id: 'nameplate', label: 'Plates' },
    ...(gameSettings ? [{ id: 'game' as const, label: 'Map & Rules' }] : []),
  ]);

  function selectTab(tab: CustomizeTab) {
    playUiTone(540, 0.05);
    activeTab = tab;
    lockedHint = null;
  }

  function handleCosmeticPick(slot: CosmeticSlot, item: CosmeticItem) {
    if (isCosmeticUnlocked(progression, slot, item.id)) {
      lockedHint = null;
      playUiTone(640, 0.06);
      onChooseCosmetic(slot, item.id);
    } else {
      playUiTone(280, 0.06);
      const source = findUnlockSourceForCosmetic(slot, item.id);
      if (source) {
        lockedHint = { item, ...source };
      }
    }
  }

  function previewLoadoutFor(slot: CosmeticSlot, itemId: string): CosmeticLoadout {
    return {
      ...cosmetics,
      [slot]: itemId,
    };
  }

  function updateSetting<K extends keyof GameSettings>(key: K, value: GameSettings[K]) {
    if (!gameSettings || !isHost || !onUpdateGameSettings) return;
    playUiTone(590, 0.05);
    onUpdateGameSettings({ ...gameSettings, [key]: value }, privateRoom);
  }

  function togglePrivate(checked: boolean) {
    if (!gameSettings || !isHost || !onUpdateGameSettings) return;
    playUiTone(590, 0.05);
    onUpdateGameSettings({ ...gameSettings }, checked);
  }
</script>

<div
  class="custom-backdrop"
  role="presentation"
  onclick={onClose}
  onkeydown={(event) => event.key === 'Escape' && onClose()}
>
  <div
    class="custom-terminal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="custom-title"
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
    <header class="terminal-head">
      <div class="terminal-brand">
        <span class="terminal-led" aria-hidden="true"></span>
        <div>
          <p class="terminal-eyebrow">
            {activeTab === 'game' ? 'Dropship Terminal · Match Setup' : 'Dropship Laptop · Wardrobe & Match Setup'}
          </p>
          <h2 id="custom-title">
            {activeTab === 'game' ? 'Map & Match Rules' : 'Customize Crewmate'}
          </h2>
        </div>
      </div>

      <div class="terminal-meta">
        <div class="currency-pill" title="Beans earned from matches">
          <span class="bean-dot" aria-hidden="true"></span>
          <strong>{progression.beans}</strong>
          <small>Beans</small>
        </div>
        {#if activeCube}
          <div class="currency-pill pods" style={`--cube-accent:${activeCube.accent}`}>
            <span class="pod-dot" aria-hidden="true"></span>
            <strong>{activePods}</strong>
            <small>{activeCube.podName}</small>
          </div>
        {/if}
        <button type="button" class="cube-shortcut-btn" onclick={() => onOpenCosmicubes(progression.activeCubeId)}>
          Cosmicubes
        </button>
        <button type="button" class="close-btn" aria-label="Close customize terminal" onclick={onClose}>
          ×
        </button>
      </div>
    </header>

    <div class="terminal-body" class:game-tab-open={activeTab === 'game'}>
      <aside class="preview-pane">
        <div class="preview-stage">
          <div class="stage-spotlight" style={`--suit:${color}`}></div>
          <CrewAvatar {color} {cosmetics} alive={true} size={92} />
        </div>

        <NameplateBadge
          name={playerName}
          {color}
          {cosmetics}
          subtitle={gameSettings ? `Map · ${MAPS[selectedMapId].name}` : 'Ready for launch'}
          size={28}
        />

        <dl class="loadout-summary">
          <div>
            <dt>Hat</dt>
            <dd>{getCosmeticItem('hat', cosmetics.hat).name}</dd>
          </div>
          <div>
            <dt>Visor</dt>
            <dd>{getCosmeticItem('visor', cosmetics.visor).name}</dd>
          </div>
          <div>
            <dt>Skin</dt>
            <dd>{getCosmeticItem('skin', cosmetics.skin).name}</dd>
          </div>
          <div>
            <dt>Pet</dt>
            <dd>{getCosmeticItem('pet', cosmetics.pet).name}</dd>
          </div>
          <div>
            <dt>Plate</dt>
            <dd>{getCosmeticItem('nameplate', cosmetics.nameplate).name}</dd>
          </div>
        </dl>
      </aside>

      <div class="catalog-pane">
        <nav class="terminal-tabs" role="tablist" aria-label="Customization categories">
          {#each TABS as tab (tab.id)}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              class="tab-btn"
              class:active={activeTab === tab.id}
              onclick={() => selectTab(tab.id)}
            >
              {tab.label}
            </button>
          {/each}
        </nav>

        <div class="catalog-scroll">
          {#if activeTab === 'color'}
            <div class="section-intro">
              <strong>Suit Color</strong>
              <span>{players.length > 0 ? 'Claimed colors lock automatically in room' : 'Saved across all rooms'}</span>
            </div>
            <div class="color-grid">
              {#each PLAYER_COLORS as swatch (swatch)}
                {@const owner = players.find((p) => p.color === swatch)}
                {@const isMine = owner ? owner.id === me : color === swatch}
                {@const isTaken = Boolean(owner && owner.id !== me)}
                <button
                  type="button"
                  class="suit-btn"
                  class:selected={isMine}
                  class:taken={isTaken}
                  disabled={isTaken}
                  style={`--swatch:${swatch}`}
                  aria-label={isTaken ? `Used by ${owner?.name}` : `Select color ${swatch}`}
                  onclick={() => {
                    playUiTone(620, 0.06);
                    onChooseColor(swatch);
                  }}
                >
                  <span class="suit-chip"></span>
                  {#if isMine}
                    <span class="suit-tag">Equipped</span>
                  {:else if isTaken}
                    <span class="suit-tag taken-tag">{owner?.name}</span>
                  {/if}
                </button>
              {/each}
            </div>
          {:else if activeTab === 'game' && gameSettings}
            <div class="section-intro">
              <strong>Select Map</strong>
              <span>{isHost ? 'Host chooses arena before launch' : 'Controlled by host'}</span>
            </div>

            <div class="map-cards">
              {#each MAP_OPTIONS as option (option.id)}
                {@const mapObj = MAPS[option.id]}
                {@const isSelected = selectedMapId === option.id}
                <button
                  type="button"
                  class="map-card"
                  class:selected={isSelected}
                  disabled={!isHost}
                  style={`--map-accent:${option.accent}`}
                  onclick={() => updateSetting('mapId', option.id)}
                >
                  <svg class="map-thumb" viewBox={`0 0 ${mapObj.width} ${mapObj.height}`} aria-hidden="true">
                    {#if mapObj.hullPolygon}
                      <polygon
                        points={mapObj.hullPolygon.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                        fill="rgba(15,23,42,0.72)"
                        stroke={option.accent}
                        stroke-width="0.6"
                      />
                    {/if}
                    {#each mapObj.walkable as rect, idx (`mw-${idx}`)}
                      <rect
                        x={rect.x}
                        y={rect.y}
                        width={rect.w}
                        height={rect.h}
                        fill={option.accent}
                        fill-opacity="0.22"
                      />
                    {/each}
                  </svg>
                  <div class="map-card-copy">
                    <div class="map-card-title">
                      <strong>{option.name}</strong>
                      <small>{option.roomCount} rooms</small>
                    </div>
                    <p>{option.subtitle}</p>
                  </div>
                </button>
              {/each}
            </div>

            <div class="section-intro rules-head">
              <strong>Match Rules</strong>
              <span>{isHost ? 'Host editable' : 'Read only'}</span>
            </div>

            <div class="rules-grid">
              <label>
                <span>Max Crew</span>
                <select
                  value={gameSettings.maxPlayers}
                  disabled={!isHost}
                  onchange={(e) => updateSetting('maxPlayers', Number(e.currentTarget.value))}
                >
                  {#each [4, 5, 6, 7, 8, 9, 10] as n (n)}
                    <option value={n} disabled={n < Math.max(4, players.length)}>{n}</option>
                  {/each}
                </select>
              </label>
              <label>
                <span>Impostors</span>
                <select
                  value={gameSettings.impostors}
                  disabled={!isHost}
                  onchange={(e) => updateSetting('impostors', Number(e.currentTarget.value))}
                >
                  {#each [1, 2, 3] as n (n)}
                    <option value={n} disabled={n >= gameSettings.maxPlayers}>{n}</option>
                  {/each}
                </select>
              </label>
              <label>
                <span>Kill Cooldown</span>
                <select
                  value={gameSettings.killCooldown}
                  disabled={!isHost}
                  onchange={(e) => updateSetting('killCooldown', Number(e.currentTarget.value))}
                >
                  {#each [15, 20, 24, 30, 40] as n (n)}<option value={n}>{n}s</option>{/each}
                </select>
              </label>
              <label>
                <span>Vent Duration</span>
                <select
                  value={gameSettings.ventSeconds}
                  disabled={!isHost}
                  onchange={(e) => updateSetting('ventSeconds', Number(e.currentTarget.value))}
                >
                  {#each [10, 15, 20, 30, 45] as n (n)}<option value={n}>{n}s</option>{/each}
                </select>
              </label>
              <label>
                <span>Move Speed</span>
                <select
                  value={gameSettings.speed}
                  disabled={!isHost}
                  onchange={(e) => updateSetting('speed', Number(e.currentTarget.value))}
                >
                  {#each [120, 150, 165, 185, 210] as n (n)}<option value={n}>{n}</option>{/each}
                </select>
              </label>
              <label>
                <span>Vision</span>
                <select
                  value={gameSettings.vision}
                  disabled={!isHost}
                  onchange={(e) => updateSetting('vision', Number(e.currentTarget.value))}
                >
                  {#each [160, 210, 240, 300, 340] as n (n)}<option value={n}>{n}</option>{/each}
                </select>
              </label>
              <label>
                <span>Tasks Each</span>
                <select
                  value={gameSettings.taskCount}
                  disabled={!isHost}
                  onchange={(e) => updateSetting('taskCount', Number(e.currentTarget.value))}
                >
                  {#each [3, 4, 5, 6, 7] as n (n)}<option value={n}>{n}</option>{/each}
                </select>
              </label>
              <label>
                <span>Discussion</span>
                <select
                  value={gameSettings.discussionSeconds}
                  disabled={!isHost}
                  onchange={(e) => updateSetting('discussionSeconds', Number(e.currentTarget.value))}
                >
                  {#each [15, 30, 45, 60] as n (n)}<option value={n}>{n}s</option>{/each}
                </select>
              </label>
              <label>
                <span>Voting</span>
                <select
                  value={gameSettings.votingSeconds}
                  disabled={!isHost}
                  onchange={(e) => updateSetting('votingSeconds', Number(e.currentTarget.value))}
                >
                  {#each [20, 30, 45, 60] as n (n)}<option value={n}>{n}s</option>{/each}
                </select>
              </label>
            </div>

            <div class="rules-toggles">
              <label class="toggle-check">
                <input
                  type="checkbox"
                  checked={privateRoom}
                  disabled={!isHost}
                  onchange={(e) => togglePrivate(e.currentTarget.checked)}
                />
                <span>Private Room</span>
              </label>
              <label class="toggle-check">
                <input
                  type="checkbox"
                  checked={gameSettings.visionSabotage}
                  disabled={!isHost}
                  onchange={(e) => updateSetting('visionSabotage', e.currentTarget.checked)}
                />
                <span>Lights Sabotage</span>
              </label>
              {#if isHost && onUpdateGameSettings}
                <button
                  type="button"
                  class="reset-rules-btn"
                  onclick={() => {
                    playUiTone(520, 0.05);
                    onUpdateGameSettings({ ...DEFAULT_SETTINGS, mapId: selectedMapId }, privateRoom);
                  }}
                >
                  Reset Defaults
                </button>
              {/if}
            </div>
          {:else}
            {@const slot = activeTab as CosmeticSlot}
            {@const items = COSMETICS_BY_SLOT[slot]}
            <div class="section-intro">
              <strong>{TABS.find((t) => t.id === activeTab)?.label}</strong>
              <span>Unlock more nodes inside Cosmicubes</span>
            </div>

            {#if lockedHint}
              <div class="locked-banner" role="status">
                <div>
                  <strong>{lockedHint.item.name}</strong> is inside <em>{lockedHint.cubeName}</em> ({lockedHint.costPods} Pods)
                </div>
                <button
                  type="button"
                  class="unlock-jump-btn"
                  onclick={() => onOpenCosmicubes(lockedHint?.cubeId)}
                >
                  Open Cube →
                </button>
              </div>
            {/if}

            <div class="cosmetic-grid" class:nameplate-grid={slot === 'nameplate'}>
              {#each items as item (item.id)}
                {@const unlocked = isCosmeticUnlocked(progression, slot, item.id)}
                {@const equipped = cosmetics[slot] === item.id}
                <button
                  type="button"
                  class="cosmetic-card"
                  class:equipped
                  class:locked={!unlocked}
                  onclick={() => handleCosmeticPick(slot, item)}
                >
                  <div class="cosmetic-thumb">
                    {#if slot === 'nameplate'}
                      <div
                        class="plate-swatch"
                        style={`background: linear-gradient(125deg, ${item.accent ?? '#1e293b'}, ${item.secondary ?? '#475569'})`}
                      >
                        <span>{playerName}</span>
                      </div>
                    {:else}
                      <CrewAvatar
                        {color}
                        cosmetics={previewLoadoutFor(slot, item.id)}
                        alive={true}
                        size={42}
                      />
                    {/if}
                  </div>
                  <div class="cosmetic-info">
                    <strong>{item.name}</strong>
                    <small>
                      {#if equipped}
                        Equipped
                      {:else if unlocked}
                        {item.description}
                      {:else}
                        Locked · Cube
                      {/if}
                    </small>
                  </div>
                </button>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>
</div>

<style>
  .custom-backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
    background: rgba(4, 8, 12, 0.8);
    backdrop-filter: blur(6px);
    display: grid;
    place-items: center;
    padding: 16px;
  }
  .custom-terminal {
    width: min(100%, 960px);
    max-width: 100%;
    min-width: 0;
    height: min(650px, 92vh);
    display: flex;
    flex-direction: column;
    border: 2px solid color-mix(in srgb, var(--acid) 36%, var(--line));
    border-radius: 16px;
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 28px 90px rgba(0, 0, 0, 0.72);
    overflow: hidden;
  }
  .terminal-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
    padding: 14px 18px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
  }
  .terminal-brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .terminal-led {
    width: 11px;
    height: 11px;
    border-radius: 999px;
    background: var(--mint);
    box-shadow: 0 0 10px var(--mint);
  }
  .terminal-eyebrow {
    margin: 0 0 2px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--acid);
  }
  .terminal-head h2 {
    margin: 0;
    font-family: var(--display);
    font-size: 20px;
    font-weight: 800;
    color: var(--text-strong);
  }
  .terminal-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .currency-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
    padding: 0 11px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--input-bg);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }
  .currency-pill strong {
    font-family: var(--mono);
    color: var(--text-strong);
  }
  .currency-pill small {
    color: var(--muted);
    font-size: 11px;
  }
  .bean-dot {
    width: 9px;
    height: 11px;
    border-radius: 50%;
    background: #fbbf24;
    border: 1.5px solid #0b1014;
  }
  .pod-dot {
    width: 10px;
    height: 10px;
    border-radius: 3px;
    background: var(--cube-accent, var(--acid));
    border: 1.5px solid #0b1014;
  }
  .cube-shortcut-btn {
    min-height: 36px;
    padding: 0 14px;
    border: 1px solid var(--acid);
    border-radius: 9px;
    background: color-mix(in srgb, var(--acid) 16%, var(--surface));
    color: var(--acid);
    font-size: 12.5px;
    font-weight: 700;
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
  .terminal-body {
    flex: 1;
    min-height: 0;
    min-width: 0;
    display: grid;
    grid-template-columns: 270px minmax(0, 1fr);
  }
  .preview-pane {
    padding: 18px;
    border-right: 1px solid var(--line);
    background: var(--surface);
    display: flex;
    flex-direction: column;
    gap: 14px;
    overflow-y: auto;
  }
  .preview-stage {
    position: relative;
    height: 168px;
    border: 1px solid var(--line);
    border-radius: 13px;
    background: radial-gradient(circle at 50% 60%, #172736 0%, #090f15 80%);
    display: grid;
    place-items: center;
    overflow: hidden;
  }
  .stage-spotlight {
    position: absolute;
    bottom: 18px;
    width: 110px;
    height: 22px;
    border-radius: 50%;
    background: color-mix(in srgb, var(--suit) 38%, transparent);
    filter: blur(8px);
  }
  .loadout-summary {
    margin: 0;
    display: grid;
    gap: 6px;
    padding-top: 6px;
    border-top: 1px solid var(--line);
  }
  .loadout-summary > div {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    font-size: 12px;
  }
  .loadout-summary dt {
    color: var(--muted);
    font-weight: 600;
  }
  .loadout-summary dd {
    margin: 0;
    color: var(--text-strong);
    font-weight: 700;
    text-align: right;
  }
  .catalog-pane {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
  }
  .terminal-tabs {
    display: flex;
    gap: 6px;
    padding: 12px 16px 0;
    border-bottom: 1px solid var(--line);
    overflow-x: auto;
  }
  .tab-btn {
    min-height: 38px;
    padding: 0 13px;
    border: 1px solid transparent;
    border-bottom: 0;
    border-radius: 9px 9px 0 0;
    background: transparent;
    color: var(--muted);
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
  }
  .tab-btn.active {
    background: var(--surface-alt);
    border-color: var(--line);
    color: var(--acid);
  }
  .catalog-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 16px 18px 20px;
    display: grid;
    gap: 14px;
    align-content: start;
  }
  .section-intro {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 10px;
    flex-wrap: wrap;
  }
  .section-intro strong {
    font-family: var(--display);
    font-size: 15px;
    color: var(--text-strong);
  }
  .section-intro span {
    font-size: 12px;
    color: var(--muted);
  }
  .color-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
    gap: 10px;
  }
  .suit-btn {
    min-height: 62px;
    padding: 8px;
    border: 1.5px solid var(--line);
    border-radius: 11px;
    background: var(--surface);
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 5px;
  }
  .suit-btn.selected {
    border-color: var(--acid);
    box-shadow: inset 0 0 0 1px var(--acid);
  }
  .suit-btn.taken {
    opacity: 0.42;
    cursor: not-allowed;
  }
  .suit-chip {
    width: 30px;
    height: 30px;
    border-radius: 999px;
    background: var(--swatch);
    border: 2px solid #0b1014;
  }
  .suit-tag {
    font-size: 11px;
    font-weight: 700;
    color: var(--acid);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .suit-tag.taken-tag {
    color: var(--muted);
  }
  .locked-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 10px 12px;
    border: 1px solid var(--acid);
    border-radius: 10px;
    background: color-mix(in srgb, var(--acid) 12%, var(--surface));
    font-size: 12.5px;
  }
  .locked-banner em {
    font-style: normal;
    font-weight: 700;
    color: var(--acid);
  }
  .unlock-jump-btn {
    min-height: 32px;
    padding: 0 12px;
    border: 0;
    border-radius: 8px;
    background: var(--acid);
    color: var(--accent-text);
    font-size: 12px;
    font-weight: 700;
  }
  .cosmetic-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 10px;
  }
  .cosmetic-grid.nameplate-grid {
    grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
  }
  .cosmetic-card {
    padding: 10px;
    border: 1.5px solid var(--line);
    border-radius: 11px;
    background: var(--surface);
    color: var(--text-strong);
    display: grid;
    gap: 8px;
    text-align: left;
  }
  .cosmetic-card:hover {
    border-color: var(--acid);
  }
  .cosmetic-card.equipped {
    border-color: var(--mint);
    box-shadow: inset 0 0 0 1px var(--mint);
  }
  .cosmetic-card.locked {
    opacity: 0.72;
    border-style: dashed;
  }
  .cosmetic-thumb {
    min-height: 60px;
    border-radius: 8px;
    background: var(--input-bg);
    display: grid;
    place-items: center;
    padding: 6px;
  }
  .plate-swatch {
    width: 100%;
    height: 40px;
    border-radius: 7px;
    border: 1.5px solid rgba(255, 255, 255, 0.2);
    display: flex;
    align-items: center;
    padding: 0 10px;
    font-size: 12.5px;
    font-weight: 800;
    color: #f8fafc;
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
  }
  .cosmetic-info {
    display: grid;
    gap: 2px;
  }
  .cosmetic-info strong {
    font-size: 13px;
  }
  .cosmetic-info small {
    font-size: 11.5px;
    color: var(--muted);
  }
  .cosmetic-card.equipped .cosmetic-info small {
    color: var(--mint);
    font-weight: 700;
  }
  .map-cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .map-card {
    padding: 10px;
    border: 1.5px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
    color: var(--text-strong);
    display: flex;
    align-items: center;
    gap: 10px;
    text-align: left;
  }
  .map-card.selected {
    border-color: var(--map-accent, var(--acid));
    box-shadow: inset 0 0 0 1px var(--map-accent, var(--acid));
    background: var(--surface-alt);
  }
  .map-card:disabled {
    cursor: default;
  }
  .map-thumb {
    width: 78px;
    height: 52px;
    flex-shrink: 0;
    border-radius: 8px;
    border: 1px solid var(--line);
    background: var(--input-bg);
  }
  .map-card-copy {
    min-width: 0;
    display: grid;
    gap: 3px;
  }
  .map-card-title {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 6px;
  }
  .map-card-title strong {
    font-size: 13.5px;
  }
  .map-card-title small {
    font-family: var(--mono);
    font-size: 11px;
    color: var(--map-accent, var(--acid));
  }
  .map-card-copy p {
    margin: 0;
    font-size: 11.5px;
    color: var(--muted);
    line-height: 1.35;
  }
  .rules-head {
    padding-top: 4px;
    border-top: 1px solid var(--line);
  }
  .rules-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }
  .rules-grid label {
    display: grid;
    gap: 4px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--muted);
  }
  .rules-grid select {
    width: 100%;
    padding: 7px 9px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--input-bg);
    color: var(--text-strong);
    font-family: var(--mono);
    font-size: 12px;
    font-weight: 600;
  }
  .rules-toggles {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 16px;
  }
  .toggle-check {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-strong);
  }
  .toggle-check input {
    width: 16px;
    height: 16px;
    accent-color: var(--acid);
  }
  .reset-rules-btn {
    margin-left: auto;
    min-height: 32px;
    padding: 0 11px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
  }
  @media (max-width: 780px) {
    .custom-backdrop {
      padding: 8px;
    }
    .custom-terminal {
      height: min(760px, 94vh);
    }
    .terminal-head {
      padding: 10px 12px;
      gap: 8px;
    }
    .terminal-body {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
    }
    .terminal-body.game-tab-open .preview-pane {
      display: none;
    }
    .preview-pane {
      border-right: 0;
      border-bottom: 1px solid var(--line);
      padding: 10px 12px;
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px;
    }
    .preview-stage {
      width: 82px;
      height: 82px;
    }
    .loadout-summary {
      display: none;
    }
    .terminal-tabs {
      flex-wrap: wrap;
      padding: 8px 12px 6px;
      gap: 5px;
    }
    .tab-btn {
      min-height: 32px;
      padding: 0 10px;
      border-radius: 8px;
      border: 1px solid var(--line);
      font-size: 12px;
    }
    .tab-btn.active {
      border-color: var(--acid);
    }
    .catalog-scroll {
      padding: 12px;
    }
    .map-cards,
    .rules-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
