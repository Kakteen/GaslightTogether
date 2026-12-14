<script lang="ts">
  import type { TransportMode } from '../net/lobby';

  let {
    rttMs = null,
    transportMode = 'connecting',
    demoMode = false,
    isHost = false,
    peerCount = 1,
    onClick,
  }: {
    rttMs?: number | null;
    transportMode?: TransportMode;
    demoMode?: boolean;
    isHost?: boolean;
    peerCount?: number;
    onClick?: () => void;
  } = $props();

  const modeLabel = $derived.by(() => {
    if (demoMode) return 'Local';
    switch (transportMode) {
      case 'p2p':
        return 'P2P';
      case 'mqtt':
        return 'MQTT';
      case 'nostr':
        return 'Nostr';
      case 'relay':
        return 'Relay';
      case 'offline':
        return 'Offline';
      default:
        return 'Sync';
    }
  });

  const quality = $derived.by<'good' | 'fair' | 'poor' | 'offline' | 'pending'>(() => {
    if (demoMode) return 'good';
    if (transportMode === 'offline') return 'offline';
    if (rttMs === null) return isHost && peerCount <= 1 ? 'good' : 'pending';
    if (rttMs < 80) return 'good';
    if (rttMs < 180) return 'fair';
    return 'poor';
  });

  const activeBars = $derived.by(() => {
    if (quality === 'offline') return 0;
    if (quality === 'pending') return 1;
    if (quality === 'good') return 3;
    if (quality === 'fair') return 2;
    return 1;
  });

  const readoutText = $derived.by(() => {
    if (demoMode) return '0 ms · Local';
    if (transportMode === 'offline') return 'Offline';
    if (rttMs !== null) return `${Math.round(rttMs)} ms · ${modeLabel}`;
    if (isHost && peerCount <= 1) return `Host · ${modeLabel}`;
    return `Sync · ${modeLabel}`;
  });
</script>

<button
  type="button"
  class="ping-badge {quality}"
  title="Connection & ping diagnostics — open Network & TURN settings"
  aria-label={`Connection status ${readoutText}. Open network settings`}
  onclick={onClick}
>
  <span class="signal-bars" aria-hidden="true">
    <i class:lit={activeBars >= 1}></i>
    <i class:lit={activeBars >= 2}></i>
    <i class:lit={activeBars >= 3}></i>
  </span>
  <span class="ping-text">{readoutText}</span>
</button>

<style>
  .ping-badge {
    min-height: 36px;
    padding: 0 11px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--surface);
    color: var(--text-strong);
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-family: var(--mono);
    font-size: 11.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    flex-shrink: 0;
    transition: border-color 140ms ease, background 140ms ease;
  }
  .ping-badge:hover {
    border-color: var(--acid);
    background: var(--surface-alt);
  }
  .signal-bars {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    height: 12px;
  }
  .signal-bars i {
    display: block;
    width: 3px;
    border-radius: 1.5px;
    background: var(--line);
  }
  .signal-bars i:nth-child(1) {
    height: 4px;
  }
  .signal-bars i:nth-child(2) {
    height: 8px;
  }
  .signal-bars i:nth-child(3) {
    height: 12px;
  }
  .ping-badge.good {
    color: var(--mint);
    border-color: color-mix(in srgb, var(--mint) 40%, var(--line));
  }
  .ping-badge.good .signal-bars i.lit {
    background: var(--mint);
  }
  .ping-badge.fair {
    color: var(--acid);
    border-color: color-mix(in srgb, var(--acid) 40%, var(--line));
  }
  .ping-badge.fair .signal-bars i.lit {
    background: var(--acid);
  }
  .ping-badge.poor,
  .ping-badge.offline {
    color: var(--coral);
    border-color: color-mix(in srgb, var(--coral) 45%, var(--line));
  }
  .ping-badge.poor .signal-bars i.lit {
    background: var(--coral);
  }
  .ping-badge.pending {
    color: var(--muted);
  }
  .ping-badge.pending .signal-bars i.lit {
    background: var(--muted);
  }
</style>
