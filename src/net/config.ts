import type { NostrRoomConfig } from 'trystero';

export const APP_ID = 'kakteen/gaslight-together';
export const CLIENT_VERSION = '0.1.0';

// Trystero configures peer ICE servers. Includes port-3478 and port-80 STUN endpoints
// alongside port-19302 so networks blocking UDP 19302 can still gather reflexive candidates.
// Operators can add a TURN relay here if strict symmetric NATs require WebRTC media/data relay.
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.relay.metered.ca:80' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

// Curated free public Nostr signaling relays for WebRTC peer discovery & encrypted relay fallback.
// Public relays and STUN rely on third-party uptime; open Wi-Fi networks that isolate clients
// or block UDP peer-to-peer traffic automatically fall back to encrypted Nostr relay transport.
export const SIGNALING_RELAYS: string[] = [
  'wss://nos.lol',
  'wss://relay.snort.social',
  'wss://relay.nostr.net',
  'wss://relay.primal.net',
  'wss://bucket.coracle.social',
  'wss://yabu.me',
];

export const RELAY_FALLBACK_URLS: string[] = [
  'wss://nos.lol',
  'wss://relay.snort.social',
  'wss://relay.nostr.net',
  'wss://relay.primal.net',
];

export const TRYSTERO_CONFIG: NostrRoomConfig = {
  appId: APP_ID,
  relayConfig: {
    urls: SIGNALING_RELAYS,
    warnOnRelayFailure: false,
    redundancy: SIGNALING_RELAYS.length,
  },
  rtcConfig: {
    iceServers: ICE_SERVERS,
    iceCandidatePoolSize: 2,
  },
};
