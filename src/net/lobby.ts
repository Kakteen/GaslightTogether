import { joinRoom, type JsonValue, type Room } from 'trystero';
import { APP_ID, RELAY_FALLBACK_URLS, TRYSTERO_CONFIG } from './config';
import { createRelayFallback } from './relayFallback';

export type PeerData = { type: string } & Record<string, JsonValue>;
export type TransportMode = 'connecting' | 'p2p' | 'relay' | 'offline';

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
  getPeerIds: () => string[];
  reconnect: () => void;
  leave: () => Promise<void>;
};

const FALLBACK_PEER_TTL_MS = 18_000;
const FALLBACK_PING_INTERVAL_MS = 4_000;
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
  const room = joinRoom(TRYSTERO_CONFIG, normalizedCode);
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

  const computeTransportMode = (): TransportMode => {
    if (webrtcPeers.size > 0) return 'p2p';
    if (fallbackPeers.size > 0 && openRelays > 0) return 'relay';
    if (openRelays === 0 && !sawAnyRelayOpen && Date.now() - startedAt > RELAY_CONNECT_GRACE_MS) {
      return 'offline';
    }
    return 'connecting';
  };

  const emitTransport = () => {
    transportCallback?.(computeTransportMode(), openRelays);
  };

  const emitError = (detail: string) => {
    if (errorCallback) errorCallback(detail);
    else queuedErrors.push(detail);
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

  const deliverMessage = (message: PeerData, peerId: string) => {
    if (closed) return;
    if (messageCallback) messageCallback(message, peerId);
    else queuedMessages.push([message, peerId]);
  };

  const fallback = await createRelayFallback({
    appId: APP_ID,
    roomCode: normalizedCode,
    selfPeerId: selfId,
    relayUrls: RELAY_FALLBACK_URLS,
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
      // Direct WebRTC ICE failed (common on open Wi-Fi), keep encrypted relay fallback active quietly.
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
      emitError('Unable to reach WebSocket relays — this Wi-Fi network may block connections.');
    }
  }, 5_000);

  return {
    room,
    id: selfId,
    send: (message, target) => {
      if (closed) return;

      if (target) {
        if (webrtcPeers.has(target)) {
          void action.send(message, { target }).catch(() => {
            if (!closed) fallback.send(message, target);
          });
          return;
        }
        fallback.send(message, target);
        return;
      }

      if (webrtcPeers.size > 0) {
        void action.send(message).catch(() => {});
      }

      if (message.type === 'ping') {
        const now = Date.now();
        if (
          (fallbackPeers.size > 0 || webrtcPeers.size === 0) &&
          now - lastFallbackPingAt >= FALLBACK_PING_INTERVAL_MS
        ) {
          lastFallbackPingAt = now;
          fallback.send(message);
        }
        return;
      }

      const discoveryBroadcast =
        message.type === 'hello' ||
        message.type === 'lobby' ||
        message.type === 'host-left' ||
        message.type === 'host-migrated';

      if (discoveryBroadcast && (webrtcPeers.size === 0 || fallbackPeers.size > 0 || message.type === 'hello' || message.type === 'lobby')) {
        fallback.send(message);
        return;
      }

      // Send targeted fallback copies only to peers without an open WebRTC DataChannel,
      // preventing duplicate chat/control deliveries to peers already connected over P2P.
      for (const peerId of fallbackPeers.keys()) {
        if (!webrtcPeers.has(peerId)) {
          fallback.send(message, peerId);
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
    getPeerIds: () => Array.from(knownPeers),
    reconnect: () => {
      fallback.reconnect();
    },
    leave: async () => {
      if (closed) return;
      closed = true;
      globalThis.clearInterval(reaperTimer);
      fallback.close();
      await room.leave();
    },
  };
}
