import { joinRoom, type JsonValue, type Room } from 'trystero';
import { TRYSTERO_CONFIG } from './config';

export type PeerData = { type: string } & Record<string, JsonValue>;
export type LobbyConnection = {
  room: Room;
  id: string;
  send: (message: PeerData, target?: string) => void;
  onMessage: (callback: (message: PeerData, peerId: string) => void) => void;
  onPeerJoin: (callback: (peerId: string) => void) => void;
  onPeerLeave: (callback: (peerId: string) => void) => void;
  onError: (callback: (message: string) => void) => void;
  getPeerIds: () => string[];
  leave: () => Promise<void>;
};

export function createRoomCode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(
    crypto.getRandomValues(new Uint8Array(5)),
    (n) => letters[n % letters.length],
  ).join('');
}

export async function connectLobby(code: string): Promise<LobbyConnection> {
  const room = joinRoom(TRYSTERO_CONFIG, code.trim().toUpperCase());
  const action = room.makeAction<PeerData>('protocol');

  let messageCallback: ((message: PeerData, peerId: string) => void) | undefined;
  let joinCallback: ((peerId: string) => void) | undefined;
  let leaveCallback: ((peerId: string) => void) | undefined;
  let errorCallback: ((message: string) => void) | undefined;

  const queuedMessages: Array<[PeerData, string]> = [];
  const queuedJoins: string[] = [];
  const queuedLeaves: string[] = [];
  const queuedErrors: string[] = [];

  action.onMessage((message, context) => {
    if (messageCallback) messageCallback(message, context.peerId);
    else queuedMessages.push([message, context.peerId]);
  });
  room.onPeerJoin(
    ({ peerId }) => {
      if (joinCallback) joinCallback(peerId);
      else if (!queuedJoins.includes(peerId)) queuedJoins.push(peerId);
    },
    { replay: true },
  );
  room.onPeerLeave(({ peerId }) => {
    if (leaveCallback) leaveCallback(peerId);
    else queuedLeaves.push(peerId);
  });
  room.onError((error) => {
    const detail = `${error.code}: ${error.message}`;
    if (errorCallback) errorCallback(detail);
    else queuedErrors.push(detail);
  });

  const self = await room.getSelf();

  return {
    room,
    id: self.peerId,
    send: (message, target) => {
      void action.send(message, target ? { target } : undefined).catch(() => {});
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
    getPeerIds: () => Object.keys(room.getPeers()),
    leave: () => room.leave(),
  };
}
