import type { NostrRoomConfig } from 'trystero';

export const APP_ID = 'kakteen/gaslight-together';
export const CLIENT_VERSION = '0.1.0';

// Trystero configures peer ICE servers. Keep this central so operators can add TURN later.
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

// Curated free public Nostr signaling relays for WebRTC peer discovery (no backend server).
// Excludes paywalled/rate-limited default relays such as wss://nostr.azzamo.net; public relays
// and STUN still rely on third-party uptime and direct UDP traversal across peers' networks.
export const SIGNALING_RELAYS: string[] = [
  'wss://relay.primal.net',
  'wss://relay.snort.social',
  'wss://relay.nostr.net',
  'wss://nostr-pub.wellorder.net',
  'wss://relay.ditto.pub',
  'wss://bucket.coracle.social',
  'wss://yabu.me',
];

export const TRYSTERO_CONFIG: NostrRoomConfig = {
  appId: APP_ID,
  relayConfig: {
    urls: SIGNALING_RELAYS,
    warnOnRelayFailure: false,
    redundancy: SIGNALING_RELAYS.length,
  },
  rtcConfig: { iceServers: ICE_SERVERS },
};
