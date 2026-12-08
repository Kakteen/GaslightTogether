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
    if (demoMode) return 'LOCAL';
    switch (transportMode) {
      case 'p2p':
        return 'P2P';
      case 'mqtt':
        return 'MQTT';
      case 'nostr':
        return 'NOSTR';
      case 'relay':
        return 'RELAY';
      case 'offline':
        return 'OFFLINE';
      default:
        return 'SYNC';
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
    if (demoMode) return '0 ms · LOCAL';
    if (transportMode === 'offline') return 'OFFLINE';
    if (rttMs !== null) return `${Math.round(rttMs)} ms · ${modeLabel}`;
    if (isHost && peerCount <= 1) return `HOST · ${modeLabel}`;
    return `SYNC · ${modeLabel}`;
  });
</script>

<button
  type="button"
  class="ping-badge {quality}"
  title="Connection & ping diagnostics — click to open Network settings"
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
    min-height: 34px;
    padding: 6px 10px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text-strong);
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-family: var(--mono);
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.05em;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    flex-shrink: 0;
  }
  .ping-badge:hover {
    border-color: var(--acid);
  }
  .signal-bars {
    display: inline-flex;
    align-items: flex-end;
    gap: 2px;
    height: 11px;
  }
  .signal-bars i {
    display: block;
    width: 3px;
    border-radius: 1px;
    background: var(--line);
  }
  .signal-bars i:nth-child(1) {
    height: 4px;
  }
  .signal-bars i:nth-child(2) {
    height: 7px;
  }
  .signal-bars i:nth-child(3) {
    height: 11px;
  }
  .ping-badge.good {
    color: var(--mint);
    border-color: color-mix(in srgb, var(--mint) 42%, var(--line));
  }
  .ping-badge.good .signal-bars i.lit {
    background: var(--mint);
  }
  .ping-badge.fair {
    color: var(--acid);
    border-color: color-mix(in srgb, var(--acid) 42%, var(--line));
  }
  .ping-badge.fair .signal-bars i.lit {
    background: var(--acid);
  }
  .ping-badge.poor,
  .ping-badge.offline {
    color: var(--coral);
    border-color: color-mix(in srgb, var(--coral) 50%, var(--line));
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
