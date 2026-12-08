import type { NostrRoomConfig } from 'trystero';
import { isMqttRelayUrl, loadNetworkSettings, type NetworkSettings } from './networkSettings';

export const APP_ID = 'kakteen/gaslight-together';
export const CLIENT_VERSION = '0.1.0';

// Trystero configures peer ICE servers. Includes port-3478 and port-80 STUN endpoints
// alongside port-19302 so networks blocking UDP 19302 can still gather reflexive candidates.
// Players behind symmetric NATs can also supply custom TURN credentials in Settings -> Network.
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.relay.metered.ca:80' },
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

// Curated free public Nostr signaling relays for WebRTC peer discovery & encrypted relay fallback.
export const SIGNALING_RELAYS: string[] = [
  'wss://nos.lol',
  'wss://relay.snort.social',
  'wss://relay.nostr.net',
  'wss://relay.primal.net',
  'wss://relay.damus.io',
  'wss://bucket.coracle.social',
];

// Port-443 MQTT-over-WSS public brokers for networks that block Nostr relay domains.
export const MQTT_FALLBACK_BROKERS: string[] = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

export const RELAY_FALLBACK_URLS: string[] = [
  'wss://nos.lol',
  'wss://relay.snort.social',
  'wss://relay.nostr.net',
  'wss://relay.primal.net',
  'wss://relay.damus.io',
  ...MQTT_FALLBACK_BROKERS,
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

export function buildEffectiveIceServers(netSettings: NetworkSettings): RTCIceServer[] {
  const servers: RTCIceServer[] = [...ICE_SERVERS];
  if (netSettings.customTurn?.urls) {
    const custom: RTCIceServer = { urls: netSettings.customTurn.urls };
    if (netSettings.customTurn.username) custom.username = netSettings.customTurn.username;
    if (netSettings.customTurn.credential) custom.credential = netSettings.customTurn.credential;
    servers.unshift(custom);
  }
  return servers;
}

export function buildEffectiveRelayUrls(netSettings: NetworkSettings): {
  signalingRelays: string[];
  fallbackRelays: string[];
} {
  const customNostr = netSettings.customRelays.filter((url) => !isMqttRelayUrl(url));
  const customAll = netSettings.customRelays;
  const dedupe = (list: string[]) => Array.from(new Set(list));
  return {
    signalingRelays: dedupe([...customNostr, ...SIGNALING_RELAYS]),
    fallbackRelays: dedupe([...customAll, ...RELAY_FALLBACK_URLS]),
  };
}

export function getEffectiveTrysteroConfig(): NostrRoomConfig {
  const netSettings = loadNetworkSettings();
  const { signalingRelays } = buildEffectiveRelayUrls(netSettings);
  return {
    appId: APP_ID,
    relayConfig: {
      urls: signalingRelays,
      warnOnRelayFailure: false,
      redundancy: Math.min(signalingRelays.length, 8),
    },
    rtcConfig: {
      iceServers: buildEffectiveIceServers(netSettings),
      iceCandidatePoolSize: 2,
    },
  };
}
