<script lang="ts">
  import { THEMES, type AppPreferences, type ThemeId, type TouchPadMode } from './themes';
  import { playUiTone } from './sound';

  let {
    prefs,
    volume,
    onUpdatePrefs,
    onUpdateVolume,
    onClose,
  }: {
    prefs: AppPreferences;
    volume: number;
    onUpdatePrefs: (next: AppPreferences) => void;
    onUpdateVolume: (vol: number) => void;
    onClose: () => void;
  } = $props();

  let activeTab = $state<'themes' | 'audio' | 'controls'>('themes');
  const themeList = Object.values(THEMES);

  function selectTheme(id: ThemeId) {
    playUiTone(620);
    onUpdatePrefs({ ...prefs, theme: id });
  }

  function togglePref(key: 'showRoomLabels' | 'reducedMotion' | 'highContrastOutlines' | 'muted') {
    const next = { ...prefs, [key]: !prefs[key] };
    onUpdatePrefs(next);
    if (!next.muted) playUiTone(540);
  }

  function setTouchMode(mode: TouchPadMode) {
    playUiTone(520);
    onUpdatePrefs({ ...prefs, touchPadMode: mode });
  }
</script>

<div
  class="settings-backdrop"
  role="presentation"
  onclick={onClose}
  onkeydown={(event) => event.key === 'Escape' && onClose()}
>
  <div
    class="settings-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="settings-title"
    tabindex="-1"
    onclick={(event) => event.stopPropagation()}
    onkeydown={(event) => event.stopPropagation()}
  >
    <header class="settings-head">
      <div>
        <p class="eyebrow">PREFERENCES</p>
        <h3 id="settings-title">Settings & Themes</h3>
      </div>
      <button class="close-btn" aria-label="Close settings" onclick={onClose}>×</button>
    </header>

    <div class="settings-tabs" role="tablist" aria-label="Settings sections">
      <button
        role="tab"
        aria-selected={activeTab === 'themes'}
        class:active={activeTab === 'themes'}
        onclick={() => (activeTab = 'themes')}
      >
        Themes
      </button>
      <button
        role="tab"
        aria-selected={activeTab === 'audio'}
        class:active={activeTab === 'audio'}
        onclick={() => (activeTab = 'audio')}
      >
        Audio & Display
      </button>
      <button
        role="tab"
        aria-selected={activeTab === 'controls'}
        class:active={activeTab === 'controls'}
        onclick={() => (activeTab = 'controls')}
      >
        Controls
      </button>
    </div>

    <div class="settings-body">
      {#if activeTab === 'themes'}
        <p class="section-note">Select a visual theme applied to both the interface and station deck.</p>
        <div class="theme-grid">
          {#each themeList as theme (theme.id)}
            <button
              class="theme-card"
              class:selected={prefs.theme === theme.id}
              onclick={() => selectTheme(theme.id)}
            >
              <div class="theme-preview" style={`background:${theme.ui.bg}`}>
                <span style={`background:${theme.ui.surface};border-color:${theme.ui.line}`}></span>
                <i style={`background:${theme.ui.accent}`}></i>
                <i style={`background:${theme.ui.danger}`}></i>
              </div>
              <div class="theme-meta">
                <strong>{theme.name}</strong>
                <small>{theme.subtitle}</small>
              </div>
              <span class="theme-state">{prefs.theme === theme.id ? 'ACTIVE' : 'SELECT'}</span>
            </button>
          {/each}
        </div>
      {:else if activeTab === 'audio'}
        <div class="setting-group">
          <div class="setting-row">
            <div>
              <strong>Master Audio</strong>
              <small>Toggle all sound cues and interface chimes</small>
            </div>
            <button
              class="toggle-btn"
              class:on={!prefs.muted}
              onclick={() => togglePref('muted')}
            >
              {prefs.muted ? 'MUTED' : 'ENABLED'}
            </button>
          </div>

          <div class="setting-slider-row">
            <label for="settings-volume">
              <span>SFX & UI Volume</span>
              <strong>{Math.round(volume * 100)}%</strong>
            </label>
            <div class="slider-controls">
              <input
                id="settings-volume"
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={volume}
                oninput={(e) => onUpdateVolume(Number((e.target as HTMLInputElement).value))}
              />
              <button class="test-tone" onclick={() => playUiTone(660, 0.14)}>Test</button>
            </div>
          </div>

          <div class="setting-row">
            <div>
              <strong>Station Room Labels</strong>
              <small>Display room names above each sector on the deck</small>
            </div>
            <button
              class="toggle-btn"
              class:on={prefs.showRoomLabels}
              onclick={() => togglePref('showRoomLabels')}
            >
              {prefs.showRoomLabels ? 'SHOWN' : 'HIDDEN'}
            </button>
          </div>

          <div class="setting-row">
            <div>
              <strong>High-Contrast Character Outlines</strong>
              <small>Thicker crisp borders on crewmates and task beacons</small>
            </div>
            <button
              class="toggle-btn"
              class:on={prefs.highContrastOutlines}
              onclick={() => togglePref('highContrastOutlines')}
            >
              {prefs.highContrastOutlines ? 'ON' : 'OFF'}
            </button>
          </div>

          <div class="setting-row">
            <div>
              <strong>Reduced Motion</strong>
              <small>Minimize walk bobbing, ghost float, and task pulse</small>
            </div>
            <button
              class="toggle-btn"
              class:on={prefs.reducedMotion}
              onclick={() => togglePref('reducedMotion')}
            >
              {prefs.reducedMotion ? 'ON' : 'OFF'}
            </button>
          </div>

          <div class="setting-row">
            <div>
              <strong>Virtual Joystick</strong>
              <small>Floating analog thumbstick in the bottom-left corner</small>
            </div>
            <div class="segmented">
              {#each ['auto', 'always', 'off'] as mode (mode)}
                <button
                  class:active={prefs.touchPadMode === mode}
                  onclick={() => setTouchMode(mode as TouchPadMode)}
                >
                  {mode.toUpperCase()}
                </button>
              {/each}
            </div>
          </div>
        </div>
      {:else}
        <div class="controls-list">
          <div class="control-item">
            <kbd>W A S D</kbd> / <kbd>Arrows</kbd>
            <span>Move crewmate or fly as a ghost</span>
          </div>
          <div class="control-item">
            <kbd>Touch Joystick</kbd>
            <span>Drag the analog thumbstick to steer on touch screens</span>
          </div>
          <div class="control-item">
            <kbd>E</kbd>
            <span>Use tasks, vents, Security Cams, Admin tracker, or Emergency button</span>
          </div>
          <div class="control-item">
            <kbd>V</kbd>
            <span>Quick-toggle vents as Impostor when near a grate</span>
          </div>
          <div class="control-item">
            <kbd>Tab</kbd>
            <span>Toggle the 14-room interactive Station Map</span>
          </div>
          <div class="control-item">
            <kbd>F</kbd>
            <span>Toggle Fullscreen Mission Mode</span>
          </div>
          <div class="control-item">
            <kbd>Esc</kbd>
            <span>Close active task, map, or settings modal</span>
          </div>
          <div class="control-item">
            <kbd>Cafeteria Table</kbd>
            <span>Stand near the central button to call an emergency meeting</span>
          </div>
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .settings-backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
    background: rgba(5, 9, 11, 0.78);
    backdrop-filter: blur(6px);
    display: grid;
    place-items: center;
    padding: 18px;
  }
  .settings-modal {
    width: min(100%, 620px);
    max-height: 88vh;
    display: flex;
    flex-direction: column;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 24px 90px rgba(0, 0, 0, 0.55);
    overflow: hidden;
  }
  .settings-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    padding: 18px 22px 14px;
    border-bottom: 1px solid var(--line);
  }
  .settings-head h3 {
    margin: 0;
    font-family: var(--display);
    font-size: 22px;
    color: var(--text-strong);
  }
  .close-btn {
    min-width: 40px;
    min-height: 40px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    font-size: 20px;
  }
  .settings-tabs {
    display: flex;
    gap: 6px;
    padding: 10px 22px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
  }
  .settings-tabs button {
    min-height: 36px;
    padding: 6px 14px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
    color: var(--muted);
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 500;
  }
  .settings-tabs button.active {
    background: var(--acid);
    color: var(--accent-text);
    font-weight: 600;
  }
  .settings-body {
    padding: 18px 22px 22px;
    overflow-y: auto;
  }
  .section-note {
    margin: 0 0 14px;
    font-size: 13px;
    color: var(--muted);
  }
  .theme-grid {
    display: grid;
    gap: 10px;
  }
  .theme-card {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    padding: 12px 14px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text);
    text-align: left;
  }
  .theme-card.selected {
    border-color: var(--acid);
    background: var(--surface-alt);
  }
  .theme-preview {
    flex: 0 0 54px;
    height: 36px;
    border-radius: 6px;
    border: 1px solid var(--line);
    padding: 5px;
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .theme-preview span {
    flex: 1;
    height: 100%;
    border-radius: 3px;
    border: 1px solid;
  }
  .theme-preview i {
    width: 8px;
    height: 22px;
    border-radius: 3px;
  }
  .theme-meta {
    flex: 1;
    display: grid;
    gap: 2px;
  }
  .theme-meta strong {
    font-size: 14px;
    color: var(--text-strong);
  }
  .theme-meta small {
    font-size: 12px;
    color: var(--muted);
  }
  .theme-state {
    font-family: var(--mono);
    font-size: 10px;
    color: var(--acid);
  }
  .setting-group {
    display: grid;
    gap: 12px;
  }
  .setting-row,
  .setting-slider-row {
    padding: 12px 14px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
  }
  .setting-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
  }
  .setting-row strong {
    display: block;
    font-size: 13px;
    color: var(--text-strong);
  }
  .setting-row small {
    font-size: 12px;
    color: var(--muted);
  }
  .toggle-btn {
    min-width: 88px;
    min-height: 36px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface-alt);
    color: var(--muted);
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
  }
  .toggle-btn.on {
    border-color: var(--acid);
    background: var(--acid);
    color: var(--accent-text);
  }
  .setting-slider-row label {
    display: flex;
    justify-content: space-between;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-strong);
    margin-bottom: 8px;
  }
  .setting-slider-row label strong {
    font-family: var(--mono);
    color: var(--acid);
    font-variant-numeric: tabular-nums;
  }
  .slider-controls {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .slider-controls input {
    flex: 1;
    accent-color: var(--acid);
  }
  .test-tone {
    min-height: 36px;
    padding: 6px 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface-alt);
    color: var(--text);
    font-family: var(--mono);
    font-size: 11px;
  }
  .segmented {
    display: flex;
    gap: 4px;
    background: var(--input-bg);
    padding: 4px;
    border-radius: 8px;
    border: 1px solid var(--line);
  }
  .segmented button {
    min-height: 30px;
    padding: 4px 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    font-family: var(--mono);
    font-size: 10px;
  }
  .segmented button.active {
    background: var(--acid);
    color: var(--accent-text);
    font-weight: 600;
  }
  .controls-list {
    display: grid;
    gap: 10px;
  }
  .control-item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    font-size: 13px;
  }
  .control-item kbd {
    padding: 4px 8px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--input-bg);
    color: var(--acid);
    font-family: var(--mono);
    font-size: 11px;
    white-space: nowrap;
  }
</style>
