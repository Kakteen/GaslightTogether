export const APP_ID = 'kakteen/gaslight-together';
export const CLIENT_VERSION = '0.1.0';

// Trystero configures peer ICE servers. Keep this central so operators can add TURN later.
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export const TRYSTERO_CONFIG = {
  appId: APP_ID,
  relayConfig: { warnOnRelayFailure: true },
  rtcConfig: { iceServers: ICE_SERVERS },
} as const;
