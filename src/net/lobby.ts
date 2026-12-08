import { joinRoom, type JsonValue, type Room } from 'trystero';
import {
  buildEffectiveRelayUrls,
  getEffectiveTrysteroConfig,
  APP_ID,
} from './config';
import { loadNetworkSettings } from './networkSettings';
import { createRelayFallback, type RelayEndpointStatus } from './relayFallback';

export type PeerData = { type: string } & Record<string, JsonValue>;
export type TransportMode = 'connecting' | 'p2p' | 'nostr' | 'mqtt' | 'relay' | 'offline';

export interface LobbyDiagnostics {
  mode: TransportMode;
  openRelays: number;
  webrtcPeers: number;
  fallbackPeers: number;
  endpoints: RelayEndpointStatus[];
}

export type LobbyConnection = {
  room: Room;
  id: string;
  send: (message: PeerData, target?: string) => void;
  onMessage: (callback: (message: PeerData, peerId: string) => void) => void;
  onPeerJoin: (callback: (peerId: string) => void) => void;
  onPeerLeave: (callback: (peerId: string) => void) => void;
  onError: (callback: (message: string) => void) => void;
  onTransportChange?: (callback: (mode: TransportMode, openRelays: number) => void) => void;
  getTransportMode: () => TransportMode;
  getDiagnostics: () => LobbyDiagnostics;
  getPeerIds: () => string[];
  reconnect: () => void;
  leave: () => Promise<void>;
};

const FALLBACK_PEER_TTL_MS = 18_000;
const FALLBACK_PING_INTERVAL_MS = 3_000;
const RELAY_CONNECT_GRACE_MS = 6_000;

export function createRoomCode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(
    crypto.getRandomValues(new Uint8Array(5)),
    (n) => letters[n % letters.length],
  ).join('');
}

export async function connectLobby(code: string): Promise<LobbyConnection> {
  const normalizedCode = code.trim().toUpperCase();
  const netSettings = loadNetworkSettings();
  const { fallbackRelays } = buildEffectiveRelayUrls(netSettings);
  const room = joinRoom(getEffectiveTrysteroConfig(), normalizedCode);
  const action = room.makeAction<PeerData>('protocol');

  let messageCallback: ((message: PeerData, peerId: string) => void) | undefined;
  let joinCallback: ((peerId: string) => void) | undefined;
  let leaveCallback: ((peerId: string) => void) | undefined;
  let errorCallback: ((message: string) => void) | undefined;
  let transportCallback: ((mode: TransportMode, openRelays: number) => void) | undefined;

  const queuedMessages: Array<[PeerData, string]> = [];
  const queuedJoins: string[] = [];
  const queuedLeaves: string[] = [];
  const queuedErrors: string[] = [];

  const webrtcPeers = new Set<string>();
  const fallbackPeers = new Map<string, number>();
  const knownPeers = new Set<string>();

  let closed = false;
  let openRelays = 0;
  let sawAnyRelayOpen = false;
  let reportedOffline = false;
  let lastFallbackPingAt = 0;
  const startedAt = Date.now();

  const self = await room.getSelf();
  const selfId = self.peerId;

  const emitError = (detail: string) => {
    if (errorCallback) errorCallback(detail);
    else queuedErrors.push(detail);
  };

  const deliverMessage = (message: PeerData, peerId: string) => {
    if (closed) return;
    if (messageCallback) messageCallback(message, peerId);
    else queuedMessages.push([message, peerId]);
  };

  let fallback: Awaited<ReturnType<typeof createRelayFallback>> | null = null;

  const computeTransportMode = (): TransportMode => {
    if (!netSettings.preferRelay && webrtcPeers.size > 0) return 'p2p';
    if (openRelays > 0 && (fallbackPeers.size > 0 || netSettings.preferRelay)) {
      const endpoints = fallback?.getDiagnostics().filter((e) => e.state === 'open') ?? [];
      const hasNostr = endpoints.some((e) => e.protocol === 'nostr');
      const hasMqtt = endpoints.some((e) => e.protocol === 'mqtt');
      if (hasNostr && hasMqtt) return 'relay';
      if (hasMqtt) return 'mqtt';
      if (hasNostr) return 'nostr';
      return 'relay';
    }
    if (webrtcPeers.size > 0) return 'p2p';
    if (openRelays === 0 && !sawAnyRelayOpen && Date.now() - startedAt > RELAY_CONNECT_GRACE_MS) {
      return 'offline';
    }
    return 'connecting';
  };

  const emitTransport = () => {
    transportCallback?.(computeTransportMode(), openRelays);
  };

  const notifyJoin = (peerId: string) => {
    if (!peerId || peerId === selfId || knownPeers.has(peerId)) return;
    knownPeers.add(peerId);
    if (joinCallback) joinCallback(peerId);
    else if (!queuedJoins.includes(peerId)) queuedJoins.push(peerId);
    emitTransport();
  };

  const notifyLeave = (peerId: string) => {
    if (!knownPeers.has(peerId)) return;
    knownPeers.delete(peerId);
    if (leaveCallback) leaveCallback(peerId);
    else queuedLeaves.push(peerId);
    emitTransport();
  };

  fallback = await createRelayFallback({
    appId: APP_ID,
    roomCode: normalizedCode,
    selfPeerId: selfId,
    relayUrls: fallbackRelays,
    onPeerSeen: (peerId) => {
      if (closed) return;
      fallbackPeers.set(peerId, Date.now());
      notifyJoin(peerId);
    },
    onMessage: (message, peerId) => {
      if (closed) return;
      fallbackPeers.set(peerId, Date.now());
      notifyJoin(peerId);
      deliverMessage(message, peerId);
      if (message.type === 'leave') {
        fallbackPeers.delete(peerId);
        if (!webrtcPeers.has(peerId)) notifyLeave(peerId);
      }
    },
    onRelayStatus: (open) => {
      if (closed) return;
      openRelays = open;
      if (open > 0) {
        sawAnyRelayOpen = true;
        reportedOffline = false;
      }
      emitTransport();
    },
  });

  action.onMessage((message, context) => {
    if (closed) return;
    webrtcPeers.add(context.peerId);
    notifyJoin(context.peerId);
    deliverMessage(message, context.peerId);
  });

  room.onPeerJoin(
    ({ peerId }) => {
      if (closed) return;
      webrtcPeers.add(peerId);
      notifyJoin(peerId);
      emitTransport();
    },
    { replay: true },
  );

  room.onPeerLeave(({ peerId }) => {
    if (closed) return;
    webrtcPeers.delete(peerId);
    const lastFallbackSeen = fallbackPeers.get(peerId) ?? 0;
    const aliveViaFallback =
      openRelays > 0 && Date.now() - lastFallbackSeen < FALLBACK_PEER_TTL_MS;
    if (!aliveViaFallback) {
      fallbackPeers.delete(peerId);
      notifyLeave(peerId);
    } else {
      emitTransport();
    }
  });

  room.onError((error) => {
    if (closed) return;
    if (error.code === 'peer-connect-failed' && (openRelays > 0 || fallbackPeers.size > 0)) {
      emitTransport();
      return;
    }
    emitError(`${error.code}: ${error.message}`);
  });

  const reaperTimer = globalThis.setInterval(() => {
    if (closed) return;
    const now = Date.now();
    for (const [peerId, seenAt] of fallbackPeers) {
      if (now - seenAt > FALLBACK_PEER_TTL_MS) {
        fallbackPeers.delete(peerId);
        if (!webrtcPeers.has(peerId)) {
          notifyLeave(peerId);
        }
      }
    }
    if (
      !reportedOffline &&
      now - startedAt > RELAY_CONNECT_GRACE_MS &&
      openRelays === 0 &&
      webrtcPeers.size === 0
    ) {
      reportedOffline = true;
      emitTransport();
      emitError('Unable to reach WebSocket relays — check Settings → Network or custom TURN.');
    }
  }, 5_000);

  return {
    room,
    id: selfId,
    send: (message, target) => {
      if (closed) return;

      if (target) {
        if (!netSettings.preferRelay && webrtcPeers.has(target)) {
          void action.send(message, { target }).catch(() => {
            if (!closed) fallback?.send(message, target);
          });
          return;
        }
        fallback?.send(message, target);
        return;
      }

      if (!netSettings.preferRelay && webrtcPeers.size > 0) {
        void action.send(message).catch(() => {});
      }

      if (message.type === 'ping') {
        const now = Date.now();
        if (
          (fallbackPeers.size > 0 || webrtcPeers.size === 0 || netSettings.preferRelay) &&
          now - lastFallbackPingAt >= FALLBACK_PING_INTERVAL_MS
        ) {
          lastFallbackPingAt = now;
          fallback?.send(message);
        }
        return;
      }

      const discoveryBroadcast =
        message.type === 'hello' ||
        message.type === 'lobby' ||
        message.type === 'host-left' ||
        message.type === 'host-migrated';

      if (
        discoveryBroadcast &&
        (netSettings.preferRelay ||
          webrtcPeers.size === 0 ||
          fallbackPeers.size > 0 ||
          message.type === 'hello' ||
          message.type === 'lobby')
      ) {
        fallback?.send(message);
        return;
      }

      for (const peerId of fallbackPeers.keys()) {
        if (netSettings.preferRelay || !webrtcPeers.has(peerId)) {
          fallback?.send(message, peerId);
        }
      }
    },
    onMessage: (callback) => {
      messageCallback = callback;
      while (queuedMessages.length > 0) {
        const [msg, peerId] = queuedMessages.shift()!;
        callback(msg, peerId);
      }
    },
    onPeerJoin: (callback) => {
      joinCallback = callback;
      const seen = new Set<string>();
      while (queuedJoins.length > 0) {
        const peerId = queuedJoins.shift()!;
        if (!seen.has(peerId)) {
          seen.add(peerId);
          callback(peerId);
        }
      }
      for (const peerId of Object.keys(room.getPeers())) {
        webrtcPeers.add(peerId);
        knownPeers.add(peerId);
        if (!seen.has(peerId)) {
          seen.add(peerId);
          callback(peerId);
        }
      }
      for (const peerId of knownPeers) {
        if (!seen.has(peerId)) {
          seen.add(peerId);
          callback(peerId);
        }
      }
    },
    onPeerLeave: (callback) => {
      leaveCallback = callback;
      while (queuedLeaves.length > 0) {
        callback(queuedLeaves.shift()!);
      }
    },
    onError: (callback) => {
      errorCallback = callback;
      while (queuedErrors.length > 0) {
        callback(queuedErrors.shift()!);
      }
    },
    onTransportChange: (callback) => {
      transportCallback = callback;
      callback(computeTransportMode(), openRelays);
    },
    getTransportMode: () => computeTransportMode(),
    getDiagnostics: () => ({
      mode: computeTransportMode(),
      openRelays,
      webrtcPeers: webrtcPeers.size,
      fallbackPeers: fallbackPeers.size,
      endpoints: fallback?.getDiagnostics() ?? [],
    }),
    getPeerIds: () => Array.from(knownPeers),
    reconnect: () => {
      fallback?.reconnect();
    },
    leave: async () => {
      if (closed) return;
      closed = true;
      globalThis.clearInterval(reaperTimer);
      fallback?.close();
      await room.leave();
    },
  };
}
