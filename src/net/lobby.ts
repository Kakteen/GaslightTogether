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
  const room = joinRoom(TRYSTERO_CONFIG, code.toUpperCase());
  const action = room.makeAction<PeerData>('protocol');
  const self = await room.getSelf();
  let messageCallback: ((message: PeerData, peerId: string) => void) | undefined;
  let joinCallback: ((peerId: string) => void) | undefined;
  let leaveCallback: ((peerId: string) => void) | undefined;
  let errorCallback: ((message: string) => void) | undefined;
  action.onMessage((message, context) => messageCallback?.(message, context.peerId));
  room.onPeerJoin(({ peerId }) => joinCallback?.(peerId));
  room.onPeerLeave(({ peerId }) => leaveCallback?.(peerId));
  room.onError((error) => errorCallback?.(`${error.code}: ${error.message}`));
  return {
    room,
    id: self.peerId,
    send: (message, target) => void action.send(message, { target }),
    onMessage: (callback) => (messageCallback = callback),
    onPeerJoin: (callback) => (joinCallback = callback),
    onPeerLeave: (callback) => (leaveCallback = callback),
    onError: (callback) => (errorCallback = callback),
    getPeerIds: () => Object.keys(room.getPeers()),
    leave: () => room.leave(),
  };
}
