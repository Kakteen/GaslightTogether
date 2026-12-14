<script lang="ts">
  import {
    DEFAULT_TOUCH_CONFIG,
    THEMES,
    type AppPreferences,
    type ThemeId,
    type TouchControlConfig,
    type TouchControlStyle,
    type TouchHandedness,
    type TouchPadMode,
  } from './themes';
  import { playUiTone } from './sound';
  import type { LobbyDiagnostics } from '../net/lobby';
  import {
    isValidIceUrl,
    isValidRelayUrl,
    loadNetworkSettings,
    normalizeRelayList,
    resetNetworkSettings,
    saveNetworkSettings,
  } from '../net/networkSettings';

  export type SettingsTab = 'themes' | 'audio' | 'controls' | 'network';

  let {
    prefs,
    volume,
    initialTab = 'themes',
    diagnostics = null,
    rttMs = null,
    demoMode = false,
    onReconnect,
    onNetworkSettingsChanged,
    onUpdatePrefs,
    onUpdateVolume,
    onClose,
  }: {
    prefs: AppPreferences;
    volume: number;
    initialTab?: SettingsTab;
    diagnostics?: LobbyDiagnostics | null;
    rttMs?: number | null;
    demoMode?: boolean;
    onReconnect?: () => void;
    onNetworkSettingsChanged?: () => void;
    onUpdatePrefs: (next: AppPreferences) => void;
    onUpdateVolume: (vol: number) => void;
    onClose: () => void;
  } = $props();

  let activeTab = $derived<SettingsTab>(initialTab);
  const themeList = Object.values(THEMES);

  const initialNet = loadNetworkSettings();
  let preferRelay = $state(initialNet.preferRelay);
  let customRelaysText = $state(initialNet.customRelays.join('\n'));
  let turnUrl = $state(initialNet.customTurn?.urls ?? '');
  let turnUsername = $state(initialNet.customTurn?.username ?? '');
  let turnCredential = $state(initialNet.customTurn?.credential ?? '');
  let networkFeedback = $state('');

  function selectTheme(id: ThemeId) {
    playUiTone(620);
    onUpdatePrefs({ ...prefs, theme: id });
  }

  function togglePref(key: 'showRoomLabels' | 'reducedMotion' | 'highContrastOutlines' | 'muted') {
    const next = { ...prefs, [key]: !prefs[key] };
    onUpdatePrefs(next);
    if (!next.muted) playUiTone(540);
  }

  function updateTouch<K extends keyof TouchControlConfig>(key: K, value: TouchControlConfig[K]) {
    const nextTouch = { ...prefs.touch, [key]: value };
    onUpdatePrefs({
      ...prefs,
      touchPadMode: nextTouch.mode,
      touch: nextTouch,
    });
  }

  function resetTouchDefaults() {
    playUiTone(520);
    onUpdatePrefs({
      ...prefs,
      touchPadMode: DEFAULT_TOUCH_CONFIG.mode,
      touch: { ...DEFAULT_TOUCH_CONFIG },
    });
  }

  function saveNetworkForm() {
    const rawLines = customRelaysText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const invalidRelays = rawLines.filter((line) => !isValidRelayUrl(line));
    if (invalidRelays.length > 0) {
      networkFeedback = `Invalid relay URL (must start with wss://): ${invalidRelays[0]}`;
      return;
    }
    const trimmedTurn = turnUrl.trim();
    if (trimmedTurn && !isValidIceUrl(trimmedTurn)) {
      networkFeedback = 'TURN/STUN URL must start with turn:, turns:, stun:, or stuns:.';
      return;
    }
    const saved = saveNetworkSettings({
      customRelays: normalizeRelayList(rawLines),
      customTurn: trimmedTurn
        ? {
            urls: trimmedTurn,
            username: turnUsername.trim(),
            credential: turnCredential,
          }
        : null,
      preferRelay,
    });
    customRelaysText = saved.customRelays.join('\n');
    playUiTone(620);
    networkFeedback = diagnostics
      ? 'Saved locally. Reconnect or rejoin the room to use updated ICE/relay endpoints.'
      : 'Network settings saved locally.';
    onNetworkSettingsChanged?.();
  }

  function resetNetworkForm() {
    const defaults = resetNetworkSettings();
    preferRelay = defaults.preferRelay;
    customRelaysText = '';
    turnUrl = '';
    turnUsername = '';
    turnCredential = '';
    playUiTone(520);
    networkFeedback = 'Network settings reset to built-in defaults.';
    onNetworkSettingsChanged?.();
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
    onkeydown={(event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      event.stopPropagation();
    }}
  >
    <header class="settings-head">
      <div>
        <h3 id="settings-title">Settings</h3>
        <p class="head-sub">Visual themes, audio, touch ergonomics, and network relays</p>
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
        Appearance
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
        Touch & Controls
      </button>
      <button
        role="tab"
        aria-selected={activeTab === 'network'}
        class:active={activeTab === 'network'}
        onclick={() => (activeTab = 'network')}
      >
        Network & TURN
      </button>
    </div>

    <div class="settings-body">
      {#if activeTab === 'themes'}
        <p class="section-note">Choose a palette for both the interface and the station deck.</p>
        <div class="theme-list">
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
              <span class="theme-state">{prefs.theme === theme.id ? 'Active' : 'Apply'}</span>
            </button>
          {/each}
        </div>
      {:else if activeTab === 'audio'}
        <div class="setting-list">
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
              {prefs.muted ? 'Muted' : 'Enabled'}
            </button>
          </div>

          <div class="setting-slider-row">
            <label for="settings-volume">
              <span>Sound Effects Volume</span>
              <strong class="mono-num">{Math.round(volume * 100)}%</strong>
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
              <button class="subtle-btn" onclick={() => playUiTone(660, 0.14)}>Test</button>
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
              {prefs.showRoomLabels ? 'Shown' : 'Hidden'}
            </button>
          </div>

          <div class="setting-row">
            <div>
              <strong>High-Contrast Character Outlines</strong>
              <small>Crisper borders on crewmates and task beacons</small>
            </div>
            <button
              class="toggle-btn"
              class:on={prefs.highContrastOutlines}
              onclick={() => togglePref('highContrastOutlines')}
            >
              {prefs.highContrastOutlines ? 'On' : 'Off'}
            </button>
          </div>

          <div class="setting-row">
            <div>
              <strong>Reduced Motion</strong>
              <small>Minimize walk bobbing, ghost float, and screen animations</small>
            </div>
            <button
              class="toggle-btn"
              class:on={prefs.reducedMotion}
              onclick={() => togglePref('reducedMotion')}
            >
              {prefs.reducedMotion ? 'On' : 'Off'}
            </button>
          </div>
        </div>
      {:else if activeTab === 'controls'}
        <div class="controls-stack">
          <div class="section-header-row">
            <div>
              <h4>Touch Controls</h4>
              <p class="section-note compact">Customize thumbstick layout, size, deadzone, and opacity for phones or tablets.</p>
            </div>
            <button class="subtle-btn" onclick={resetTouchDefaults}>Reset Touch</button>
          </div>

          <div class="touch-preview-stage" aria-label="Live touch layout preview">
            <div class="preview-header-bar">
              <span>Cafeteria</span>
              <span>Tasks 2/5</span>
            </div>
            {#if prefs.touch.mode !== 'off'}
              {@const rightStick = prefs.touch.handedness === 'right-stick'}
              <div
                class="preview-stick"
                class:right-side={rightStick}
                class:is-dpad={prefs.touch.style === 'dpad'}
                style={`transform:scale(${prefs.touch.stickScale});opacity:${prefs.touch.opacity}`}
              >
                {#if prefs.touch.style === 'dpad'}
                  <span>+</span>
                {:else}
                  <i></i>
                {/if}
              </div>
              <div
                class="preview-actions"
                class:left-side={rightStick}
                style={`transform:scale(${prefs.touch.buttonScale});opacity:${prefs.touch.opacity}`}
              >
                <span>Use</span>
                <span>Report</span>
              </div>
            {:else}
              <div class="preview-off-note">On-screen touch controls disabled</div>
            {/if}
          </div>

          <div class="setting-list">
            <div class="setting-row">
              <div>
                <strong>Visibility</strong>
                <small>Auto detects touch screens; Always On shows controls on desktop too</small>
              </div>
              <div class="segmented">
                {#each [['auto', 'Auto'], ['always', 'Always'], ['off', 'Off']] as [val, label] (val)}
                  <button
                    class:active={prefs.touch.mode === val}
                    onclick={() => {
                      playUiTone(520);
                      updateTouch('mode', val as TouchPadMode);
                    }}
                  >
                    {label}
                  </button>
                {/each}
              </div>
            </div>

            <div class="setting-row">
              <div>
                <strong>Movement Input Style</strong>
                <small>Floating anchors wherever your thumb lands; D-Pad snaps 8 ways</small>
              </div>
              <div class="segmented">
                {#each [['dynamic', 'Floating'], ['fixed', 'Fixed'], ['dpad', 'D-Pad']] as [val, label] (val)}
                  <button
                    class:active={prefs.touch.style === val}
                    onclick={() => {
                      playUiTone(520);
                      updateTouch('style', val as TouchControlStyle);
                    }}
                  >
                    {label}
                  </button>
                {/each}
              </div>
            </div>

            <div class="setting-row">
              <div>
                <strong>Handedness Layout</strong>
                <small>Swap movement control and action buttons left or right</small>
              </div>
              <div class="segmented">
                {#each [['left-stick', 'Stick Left'], ['right-stick', 'Stick Right']] as [val, label] (val)}
                  <button
                    class:active={prefs.touch.handedness === val}
                    onclick={() => {
                      playUiTone(520);
                      updateTouch('handedness', val as TouchHandedness);
                    }}
                  >
                    {label}
                  </button>
                {/each}
              </div>
            </div>

            <div class="slider-pair-grid">
              <div class="setting-slider-row">
                <label for="touch-stick-scale">
                  <span>Stick / D-Pad Size</span>
                  <strong class="mono-num">{Math.round(prefs.touch.stickScale * 100)}%</strong>
                </label>
                <input
                  id="touch-stick-scale"
                  type="range"
                  min="0.75"
                  max="1.35"
                  step="0.05"
                  value={prefs.touch.stickScale}
                  oninput={(e) => updateTouch('stickScale', Number((e.target as HTMLInputElement).value))}
                />
              </div>

              <div class="setting-slider-row">
                <label for="touch-btn-scale">
                  <span>Action Buttons Size</span>
                  <strong class="mono-num">{Math.round(prefs.touch.buttonScale * 100)}%</strong>
                </label>
                <input
                  id="touch-btn-scale"
                  type="range"
                  min="0.75"
                  max="1.35"
                  step="0.05"
                  value={prefs.touch.buttonScale}
                  oninput={(e) => updateTouch('buttonScale', Number((e.target as HTMLInputElement).value))}
                />
              </div>

              <div class="setting-slider-row">
                <label for="touch-opacity">
                  <span>Control Opacity</span>
                  <strong class="mono-num">{Math.round(prefs.touch.opacity * 100)}%</strong>
                </label>
                <input
                  id="touch-opacity"
                  type="range"
                  min="0.4"
                  max="1"
                  step="0.05"
                  value={prefs.touch.opacity}
                  oninput={(e) => updateTouch('opacity', Number((e.target as HTMLInputElement).value))}
                />
              </div>

              <div class="setting-slider-row">
                <label for="touch-deadzone">
                  <span>Center Deadzone</span>
                  <strong class="mono-num">{prefs.touch.deadzone} px</strong>
                </label>
                <input
                  id="touch-deadzone"
                  type="range"
                  min="4"
                  max="20"
                  step="1"
                  value={prefs.touch.deadzone}
                  oninput={(e) => updateTouch('deadzone', Number((e.target as HTMLInputElement).value))}
                />
              </div>
            </div>

            <div class="setting-row">
              <div>
                <strong>Haptic Feedback</strong>
                <small>Subtle vibration pulse when engaging touch controls on supported devices</small>
              </div>
              <button
                class="toggle-btn"
                class:on={prefs.touch.haptics}
                onclick={() => updateTouch('haptics', !prefs.touch.haptics)}
              >
                {prefs.touch.haptics ? 'On' : 'Off'}
              </button>
            </div>
          </div>

          <div class="shortcuts-section">
            <h4>Keyboard Shortcuts</h4>
            <div class="shortcuts-grid">
              <div class="shortcut-row">
                <kbd>W A S D</kbd>
                <span>Move crewmate or fly as ghost</span>
              </div>
              <div class="shortcut-row">
                <kbd>E</kbd>
                <span>Use task, cams, admin map, or emergency button</span>
              </div>
              <div class="shortcut-row">
                <kbd>V</kbd>
                <span>Enter or exit vent as Impostor</span>
              </div>
              <div class="shortcut-row">
                <kbd>Tab</kbd>
                <span>Toggle station schematic map</span>
              </div>
              <div class="shortcut-row">
                <kbd>F</kbd>
                <span>Toggle fullscreen view</span>
              </div>
              <div class="shortcut-row">
                <kbd>Esc</kbd>
                <span>Close active panel or modal</span>
              </div>
            </div>
          </div>
        </div>
      {:else}
        <div class="setting-list">
          <div class="setting-row">
            <div>
              <strong>Live Connection</strong>
              <small class="mono-num">
                {#if demoMode}
                  Solo Practice (local simulation · 0 ms)
                {:else if diagnostics}
                  Transport: {diagnostics.mode.toUpperCase()} · Ping: {rttMs !== null ? `${Math.round(rttMs)} ms` : 'Syncing…'} · Open relays: {diagnostics.openRelays}/{diagnostics.endpoints.length}
                {:else}
                  Not currently connected to a multiplayer room
                {/if}
              </small>
            </div>
            {#if diagnostics && !demoMode && onReconnect}
              <button class="subtle-btn" onclick={onReconnect}>Reconnect</button>
            {/if}
          </div>

          {#if diagnostics && diagnostics.endpoints.length > 0}
            <div class="endpoint-list">
              <div class="endpoint-head">
                <span>Relay Endpoint</span>
                <span>Protocol</span>
                <span>State</span>
                <span>RTT</span>
              </div>
              {#each diagnostics.endpoints as ep (ep.url)}
                <div class="endpoint-row">
                  <span class="ep-url" title={ep.url}>{ep.url.replace(/^wss:\/\//, '')}</span>
                  <span>{ep.protocol.toUpperCase()}</span>
                  <span class={`ep-state ${ep.state}`}>{ep.state.toUpperCase()}</span>
                  <span class="ep-rtt">{ep.latencyMs !== null ? `${ep.latencyMs} ms` : '—'}</span>
                </div>
              {/each}
            </div>
          {/if}

          <div class="setting-row">
            <div>
              <strong>Prefer Encrypted Relay Fallback</strong>
              <small>Bypass direct WebRTC P2P when UDP traffic is blocked by Wi-Fi firewalls</small>
            </div>
            <button
              class="toggle-btn"
              class:on={preferRelay}
              onclick={() => (preferRelay = !preferRelay)}
            >
              {preferRelay ? 'Forced On' : 'Auto'}
            </button>
          </div>

          <div class="net-field">
            <label class="net-label" for="custom-relays-input">
              <strong>Custom Relay URLs (optional)</strong>
              <small>One wss:// Nostr relay or MQTT WebSocket broker per line, stored in your browser only.</small>
            </label>
            <textarea
              id="custom-relays-input"
              rows="3"
              placeholder="wss://broker.emqx.io:8084/mqtt"
              bind:value={customRelaysText}
            ></textarea>
          </div>

          <div class="net-field">
            <div class="net-label">
              <strong>Custom TURN / STUN Server (optional)</strong>
              <small>For strict NATs, enter your own TCP/TLS port-443 TURN server (never uploaded or shared).</small>
            </div>
            <div class="turn-grid">
              <input
                type="text"
                placeholder="turn:global.relay.metered.ca:443?transport=tcp"
                aria-label="Custom TURN or STUN URL"
                bind:value={turnUrl}
              />
              <input
                type="text"
                placeholder="Username"
                aria-label="TURN username"
                bind:value={turnUsername}
              />
              <input
                type="password"
                placeholder="Credential"
                aria-label="TURN credential"
                bind:value={turnCredential}
              />
            </div>
          </div>

          {#if networkFeedback}
            <p class="net-feedback">{networkFeedback}</p>
          {/if}

          <div class="net-actions">
            <button class="subtle-btn" onclick={resetNetworkForm}>Reset Defaults</button>
            <button class="toggle-btn on" onclick={saveNetworkForm}>Save & Apply</button>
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
    backdrop-filter: blur(8px);
    display: grid;
    place-items: center;
    padding: 18px;
  }
  .settings-modal {
    width: min(100%, 660px);
    max-height: 88dvh;
    display: flex;
    flex-direction: column;
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--panel);
    color: var(--text);
    box-shadow: 0 24px 80px rgba(0, 0, 0, 0.55);
    overflow: hidden;
  }
  .settings-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    padding: 20px 24px 16px;
    border-bottom: 1px solid var(--line);
  }
  .settings-head h3 {
    margin: 0;
    font-family: var(--display);
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--text-strong);
  }
  .head-sub {
    margin: 4px 0 0;
    font-size: 13px;
    color: var(--muted);
  }
  .close-btn {
    min-width: 40px;
    min-height: 40px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text-strong);
    font-size: 20px;
    line-height: 1;
  }
  .close-btn:hover {
    border-color: var(--acid);
    color: var(--acid);
  }
  .settings-tabs {
    display: flex;
    gap: 6px;
    padding: 10px 24px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
    overflow-x: auto;
  }
  .settings-tabs button {
    min-height: 36px;
    padding: 6px 14px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: transparent;
    color: var(--muted);
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .settings-tabs button:hover:not(.active) {
    color: var(--text-strong);
  }
  .settings-tabs button.active {
    background: var(--acid);
    color: var(--accent-text);
  }
  .settings-body {
    padding: 20px 24px 24px;
    overflow-y: auto;
  }
  .section-note {
    margin: 0 0 14px;
    font-size: 13px;
    color: var(--muted);
    line-height: 1.45;
  }
  .section-note.compact {
    margin: 2px 0 0;
  }
  .theme-list {
    display: grid;
    gap: 8px;
  }
  .theme-card {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    min-height: 58px;
    padding: 12px 14px;
    border: 1px solid var(--line);
    border-radius: 12px;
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
    font-weight: 600;
    color: var(--text-strong);
  }
  .theme-meta small {
    font-size: 12px;
    color: var(--muted);
  }
  .theme-state {
    font-size: 12px;
    font-weight: 600;
    color: var(--acid);
    white-space: nowrap;
  }
  .setting-list {
    display: grid;
    gap: 2px;
  }
  .setting-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 13px 0;
    border-bottom: 1px solid var(--line);
  }
  .setting-row:last-child {
    border-bottom: 0;
  }
  .setting-slider-row {
    padding: 13px 0;
    border-bottom: 1px solid var(--line);
  }
  .setting-row strong,
  .net-label strong {
    display: block;
    font-size: 14px;
    font-weight: 600;
    color: var(--text-strong);
  }
  .setting-row small,
  .net-label small {
    display: block;
    margin-top: 2px;
    font-size: 12px;
    color: var(--muted);
    line-height: 1.4;
  }
  .mono-num {
    font-family: var(--mono);
    font-variant-numeric: tabular-nums;
  }
  .setting-slider-row label {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 13px;
    font-weight: 600;
    color: var(--text-strong);
    margin-bottom: 8px;
  }
  .setting-slider-row label strong {
    font-size: 12px;
    color: var(--acid);
  }
  .setting-slider-row input[type='range'] {
    width: 100%;
    accent-color: var(--acid);
  }
  .slider-controls {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .slider-controls input {
    flex: 1;
  }
  .slider-pair-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0 20px;
  }
  .controls-stack {
    display: grid;
    gap: 16px;
  }
  .section-header-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }
  .section-header-row h4,
  .shortcuts-section h4 {
    margin: 0;
    font-family: var(--display);
    font-size: 15px;
    font-weight: 700;
    color: var(--text-strong);
  }
  .touch-preview-stage {
    position: relative;
    height: 142px;
    border-radius: 12px;
    border: 1px solid var(--line);
    background: var(--input-bg);
    overflow: hidden;
  }
  .preview-header-bar {
    display: flex;
    justify-content: space-between;
    padding: 8px 12px;
    border-bottom: 1px solid var(--line);
    background: var(--surface);
    font-size: 11px;
    font-weight: 600;
    color: var(--muted);
  }
  .preview-stick {
    position: absolute;
    left: 14px;
    bottom: 12px;
    width: 54px;
    height: 54px;
    border-radius: 50%;
    border: 1.5px solid var(--line);
    background: var(--surface);
    display: grid;
    place-items: center;
    transform-origin: bottom left;
    transition: transform 120ms ease, opacity 120ms ease;
  }
  .preview-stick.right-side {
    left: auto;
    right: 14px;
    transform-origin: bottom right;
  }
  .preview-stick.is-dpad {
    border-radius: 14px;
    font-weight: 700;
    font-size: 20px;
    color: var(--acid);
  }
  .preview-stick i {
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--acid);
  }
  .preview-actions {
    position: absolute;
    right: 14px;
    bottom: 12px;
    display: flex;
    gap: 8px;
    transform-origin: bottom right;
    transition: transform 120ms ease, opacity 120ms ease;
  }
  .preview-actions.left-side {
    right: auto;
    left: 14px;
    transform-origin: bottom left;
  }
  .preview-actions span {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    border: 1.5px solid var(--acid);
    background: var(--surface);
    color: var(--text-strong);
    font-size: 11px;
    font-weight: 600;
    display: grid;
    place-items: center;
  }
  .preview-off-note {
    height: calc(100% - 34px);
    display: grid;
    place-items: center;
    font-size: 12px;
    color: var(--muted);
  }
  .shortcuts-section {
    padding-top: 8px;
    border-top: 1px solid var(--line);
    display: grid;
    gap: 10px;
  }
  .shortcuts-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px 16px;
  }
  .shortcut-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 0;
    font-size: 12px;
    color: var(--muted);
  }
  .shortcut-row kbd {
    padding: 3px 8px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--input-bg);
    color: var(--text-strong);
    font-family: var(--mono);
    font-size: 11px;
    white-space: nowrap;
  }
  .net-field {
    padding: 13px 0;
    border-bottom: 1px solid var(--line);
    display: grid;
    gap: 8px;
  }
  .net-field textarea,
  .net-field input {
    width: 100%;
    padding: 9px 12px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--input-bg);
    color: var(--text-strong);
    font-family: var(--mono);
    font-size: 12px;
  }
  .turn-grid {
    display: grid;
    grid-template-columns: 1fr;
    gap: 8px;
  }
  @media (min-width: 560px) {
    .turn-grid {
      grid-template-columns: 1.5fr 1fr 1fr;
    }
  }
  .endpoint-list {
    margin: 8px 0;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    padding: 10px 12px;
    display: grid;
    gap: 6px;
    font-family: var(--mono);
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }
  .endpoint-head,
  .endpoint-row {
    display: grid;
    grid-template-columns: minmax(0, 1.8fr) 64px 86px 60px;
    gap: 8px;
    align-items: center;
  }
  .endpoint-head {
    color: var(--muted);
    font-size: 10px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--line);
  }
  .ep-url {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text);
  }
  .ep-state.open {
    color: var(--mint);
  }
  .ep-state.connecting {
    color: var(--acid);
  }
  .ep-state.cooldown,
  .ep-state.closed {
    color: var(--coral);
  }
  .ep-rtt {
    text-align: right;
    color: var(--text-strong);
  }
  .net-feedback {
    margin: 10px 0 0;
    font-size: 12px;
    color: var(--acid);
  }
  .net-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 14px;
  }
  .toggle-btn,
  .subtle-btn {
    min-height: 36px;
    padding: 7px 14px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text-strong);
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .subtle-btn:hover {
    border-color: var(--acid);
    color: var(--acid);
  }
  .toggle-btn.on {
    border-color: var(--acid);
    background: var(--acid);
    color: var(--accent-text);
  }
  .segmented {
    display: flex;
    gap: 4px;
    background: var(--input-bg);
    padding: 4px;
    border-radius: 8px;
    border: 1px solid var(--line);
    flex-shrink: 0;
  }
  .segmented button {
    min-height: 30px;
    padding: 4px 11px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
  }
  .segmented button.active {
    background: var(--acid);
    color: var(--accent-text);
  }

  @media (max-width: 600px) {
    .settings-head,
    .settings-tabs,
    .settings-body {
      padding-left: 16px;
      padding-right: 16px;
    }
    .setting-row {
      flex-direction: column;
      align-items: flex-start;
      gap: 10px;
    }
    .slider-pair-grid,
    .shortcuts-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
