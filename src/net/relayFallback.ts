import { schnorr } from '@noble/secp256k1';
import type { JsonValue } from 'trystero';
import {
  decodeMqttPackets,
  encodeMqttConnect,
  encodeMqttDisconnect,
  encodeMqttPingReq,
  encodeMqttPublish,
  encodeMqttSubscribe,
} from './mqttCodec';
import { isMqttRelayUrl } from './networkSettings';

export type FallbackPeerData = { type: string } & Record<string, JsonValue>;

export interface FallbackEnvelope {
  id: string;
  from: string;
  to: string;
  sentAt: number;
  ecdhPub?: string;
  payload: FallbackPeerData;
}

export interface EcdhIdentity {
  publicKeyB64: string;
  privateKey: CryptoKey;
}

export interface RelayEndpointStatus {
  url: string;
  protocol: 'nostr' | 'mqtt';
  state: 'open' | 'connecting' | 'cooldown' | 'closed';
  latencyMs: number | null;
}

export interface RelayFallbackOptions {
  appId: string;
  roomCode: string;
  selfPeerId: string;
  relayUrls: string[];
  onMessage: (message: FallbackPeerData, peerId: string) => void;
  onPeerSeen?: (peerId: string) => void;
  onRelayStatus?: (openCount: number, totalCount: number) => void;
}

export interface RelayFallbackClient {
  send: (message: FallbackPeerData, target?: string) => void;
  getOpenRelayCount: () => number;
  getDiagnostics: () => RelayEndpointStatus[];
  hasPairwiseKey: (peerId: string) => boolean;
  reconnect: () => void;
  close: () => void;
}

const SNAPSHOT_THROTTLE_MS = 65;
const INPUT_THROTTLE_MS = 45;
const BEACON_COOLDOWN_MS = 1_500;
const RELAY_RECONNECT_BASE_MS = 1_500;
const RELAY_RECONNECT_MAX_MS = 15_000;
const RELAY_RATE_LIMIT_COOLDOWN_MS = 5_000;
const MQTT_KEEPALIVE_MS = 18_000;
const MAX_OUTBOUND_QUEUE = 16;
const SUBSCRIBE_CLOCK_SKEW_SEC = 600;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i]!.toString(16).padStart(2, '0');
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(encoded: string): Uint8Array | null {
  try {
    const padded = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function randomId(byteLength = 10): string {
  return toHex(crypto.getRandomValues(new Uint8Array(byteLength)));
}

export class BoundedIdCache {
  private readonly items = new Set<string>();

  constructor(private readonly maxEntries = 512) {}

  has(id: string): boolean {
    return this.items.has(id);
  }

  add(id: string): boolean {
    if (this.items.has(id)) return false;
    this.items.add(id);
    while (this.items.size > this.maxEntries) {
      const oldest = this.items.values().next().value;
      if (oldest === undefined) break;
      this.items.delete(oldest);
    }
    return true;
  }

  get size(): number {
    return this.items.size;
  }
}

export async function deriveRoomTopic(
  appId: string,
  roomCode: string,
): Promise<{ topic: string; kind: number }> {
  const normalized = roomCode.trim().toUpperCase();
  const digest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`fallback-topic-v1:${appId}:${normalized}`),
  );
  const topic = toHex(new Uint8Array(digest)).slice(0, 32);
  let hash = 2166136261;
  for (let i = 0; i < topic.length; i += 1) {
    hash = Math.imul(hash ^ topic.charCodeAt(i), 16777619);
  }
  const kind = 20_000 + ((hash >>> 0) % 10_000);
  return { topic, kind };
}

export async function deriveRoomKey(appId: string, roomCode: string): Promise<CryptoKey> {
  const normalized = roomCode.trim().toUpperCase();
  const digest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(`fallback-aes-v1:${appId}:${normalized}`),
  );
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function generateEcdhIdentity(): Promise<EcdhIdentity> {
  const pair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveBits'],
  );
  const rawPub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  return {
    publicKeyB64: toBase64Url(rawPub),
    privateKey: pair.privateKey,
  };
}

export async function derivePairwiseAesKey(
  privateKey: CryptoKey,
  peerPublicKeyB64: string,
  appId: string,
  roomCode: string,
): Promise<CryptoKey | null> {
  const rawBytes = fromBase64Url(peerPublicKeyB64);
  if (!rawBytes || rawBytes.byteLength !== 65) return null;
  try {
    const peerKey = await crypto.subtle.importKey(
      'raw',
      rawBytes.buffer.slice(rawBytes.byteOffset, rawBytes.byteOffset + rawBytes.byteLength) as ArrayBuffer,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      [],
    );
    const sharedBits = new Uint8Array(
      await crypto.subtle.deriveBits({ name: 'ECDH', public: peerKey }, privateKey, 256),
    );
    const context = textEncoder.encode(`fallback-pairwise-v1:${appId}:${roomCode.trim().toUpperCase()}:`);
    const material = new Uint8Array(context.length + sharedBits.length);
    material.set(context, 0);
    material.set(sharedBits, context.length);
    const derived = await crypto.subtle.digest('SHA-256', material);
    return crypto.subtle.importKey('raw', derived, { name: 'AES-GCM' }, false, [
      'encrypt',
      'decrypt',
    ]);
  } catch {
    return null;
  }
}

async function encryptWithAesGcm(
  key: CryptoKey,
  plaintext: string,
  aadLabel: string,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: textEncoder.encode(aadLabel) },
      key,
      textEncoder.encode(plaintext),
    ),
  );
  const combined = new Uint8Array(iv.length + encrypted.length);
  combined.set(iv, 0);
  combined.set(encrypted, iv.length);
  return toBase64Url(combined);
}

async function decryptWithAesGcm(
  key: CryptoKey,
  cipherB64: string,
  aadLabel: string,
): Promise<string | null> {
  const combined = fromBase64Url(cipherB64);
  if (!combined || combined.length <= 12) return null;
  const iv = new Uint8Array(combined.subarray(0, 12));
  const ciphertext = new Uint8Array(combined.subarray(12));
  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: textEncoder.encode(aadLabel) },
      key,
      ciphertext,
    );
    return textDecoder.decode(decrypted);
  } catch {
    return null;
  }
}

function isValidEnvelope(parsed: unknown): parsed is FallbackEnvelope {
  if (!parsed || typeof parsed !== 'object') return false;
  const obj = parsed as Record<string, unknown>;
  return (
    typeof obj.id === 'string' &&
    obj.id.length > 0 &&
    typeof obj.from === 'string' &&
    obj.from.length > 0 &&
    typeof obj.to === 'string' &&
    obj.to.length > 0 &&
    typeof obj.sentAt === 'number' &&
    Number.isFinite(obj.sentAt) &&
    Boolean(obj.payload && typeof obj.payload === 'object' && 'type' in obj.payload) &&
    typeof (obj.payload as Record<string, unknown>).type === 'string'
  );
}

export async function encodeRoomEnvelope(
  roomKey: CryptoKey,
  envelope: FallbackEnvelope,
): Promise<string> {
  const cipher = await encryptWithAesGcm(roomKey, JSON.stringify(envelope), 'r1');
  return `r1:${cipher}`;
}

export async function encodePairwiseEnvelope(
  pairwiseKey: CryptoKey,
  envelope: FallbackEnvelope,
): Promise<string> {
  const aad = `p1:${envelope.from}:${envelope.to}`;
  const cipher = await encryptWithAesGcm(pairwiseKey, JSON.stringify(envelope), aad);
  return `p1:${envelope.from}:${envelope.to}:${cipher}`;
}

export async function decodeEnvelope(
  encoded: string,
  selfPeerId: string,
  roomKey: CryptoKey,
  getPairwiseKey: (peerId: string) => Promise<CryptoKey | null> | CryptoKey | null,
): Promise<FallbackEnvelope | null> {
  if (encoded.startsWith('r1:')) {
    const raw = await decryptWithAesGcm(roomKey, encoded.slice(3), 'r1');
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isValidEnvelope(parsed)) return null;
      if (parsed.from === selfPeerId) return null;
      if (parsed.to !== '*' && parsed.to !== selfPeerId) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  if (encoded.startsWith('p1:')) {
    const parts = encoded.split(':');
    if (parts.length !== 4) return null;
    const [, from, to, cipherB64] = parts;
    if (!from || !to || !cipherB64) return null;
    if (from === selfPeerId || to !== selfPeerId) return null;
    const pairwiseKey = await getPairwiseKey(from);
    if (!pairwiseKey) return null;
    const raw = await decryptWithAesGcm(pairwiseKey, cipherB64, `p1:${from}:${to}`);
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isValidEnvelope(parsed)) return null;
      if (parsed.from !== from || parsed.to !== to) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  return null;
}

export function shouldBypassFallbackThrottle(message: FallbackPeerData): boolean {
  if (message.type === 'input') {
    return Number(message.dx) === 0 && Number(message.dy) === 0;
  }
  return message.type !== 'snapshot';
}

export function selectTopRelaySlots<
  T extends { protocol: 'nostr' | 'mqtt'; latencyMs: number | null },
>(healthy: T[], highFrequency: boolean): T[] {
  if (healthy.length === 0) return [];
  const ranked = [...healthy].sort(
    (a, b) => (a.latencyMs ?? 1_500) - (b.latencyMs ?? 1_500),
  );
  if (highFrequency) {
    return ranked.slice(0, Math.min(2, ranked.length));
  }
  const picked: T[] = [];
  const fastestNostr = ranked.find((slot) => slot.protocol === 'nostr');
  const fastestMqtt = ranked.find((slot) => slot.protocol === 'mqtt');
  if (fastestNostr) picked.push(fastestNostr);
  if (fastestMqtt && !picked.includes(fastestMqtt)) picked.push(fastestMqtt);
  for (const slot of ranked) {
    if (picked.length >= 3) break;
    if (!picked.includes(slot)) picked.push(slot);
  }
  return picked;
}

function snapshotTransitionSignature(message: FallbackPeerData): string {
  const meeting = message.meeting as Record<string, unknown> | null | undefined;
  const killEvent = message.killEvent as Record<string, unknown> | null | undefined;
  return [
    String(message.phase ?? ''),
    String(message.winner ?? ''),
    String(meeting?.phase ?? ''),
    String(killEvent?.id ?? ''),
    String(message.sabotageActive ?? ''),
  ].join('|');
}

export async function createRelayFallback(
  options: RelayFallbackOptions,
): Promise<RelayFallbackClient> {
  const { appId, roomCode, selfPeerId, relayUrls, onMessage, onPeerSeen, onRelayStatus } = options;

  const [{ topic, kind }, roomKey, ecdh] = await Promise.all([
    deriveRoomTopic(appId, roomCode),
    deriveRoomKey(appId, roomCode),
    generateEcdhIdentity(),
  ]);
  const mqttTopic = `gaslighttogether/v1/${topic}`;

  const { secretKey, publicKey } = schnorr.keygen();
  const nostrPubkey = toHex(publicKey);

  const seenEventIds = new BoundedIdCache(768);
  const seenEnvelopeIds = new BoundedIdCache(768);
  const peerPubB64 = new Map<string, string>();
  const pairwiseKeys = new Map<string, Promise<CryptoKey | null>>();

  const getPairwiseKey = (peerId: string): Promise<CryptoKey | null> | null => {
    const existing = pairwiseKeys.get(peerId);
    if (existing) return existing;
    const raw = peerPubB64.get(peerId);
    if (!raw) return null;
    const derived = derivePairwiseAesKey(ecdh.privateKey, raw, appId, roomCode);
    pairwiseKeys.set(peerId, derived);
    return derived;
  };

  interface RelaySlot {
    url: string;
    protocol: 'nostr' | 'mqtt';
    ws: WebSocket | null;
    subId: string;
    retryMs: number;
    retryTimer: ReturnType<typeof setTimeout> | null;
    keepaliveTimer: ReturnType<typeof setInterval> | null;
    cooldownUntil: number;
    isOpen: boolean;
    connecting: boolean;
    latencyMs: number | null;
    pendingHandshakeAt: number;
    pendingEventAt: number;
    mqttRxBuf: Uint8Array;
    mqttPacketId: number;
  }

  let closed = false;
  let lastBeaconAt = 0;
  let beaconTimer: ReturnType<typeof setTimeout> | null = null;
  const outboundQueue: Array<{ encoded: string; highFrequency: boolean }> = [];

  const snapshotTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const pendingSnapshots = new Map<string, FallbackPeerData>();
  const lastSnapshotAt = new Map<string, number>();
  const lastSnapshotSig = new Map<string, string>();
  const latestSnapshotGen = new Map<string, number>();

  let inputTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingInput: { message: FallbackPeerData; target?: string } | null = null;
  let lastInputAt = 0;
  let latestInputGen = 0;

  const slots: RelaySlot[] = relayUrls.map((url) => ({
    url,
    protocol: isMqttRelayUrl(url) ? 'mqtt' : 'nostr',
    ws: null,
    subId: `gt-${randomId(6)}`,
    retryMs: RELAY_RECONNECT_BASE_MS,
    retryTimer: null,
    keepaliveTimer: null,
    cooldownUntil: 0,
    isOpen: false,
    connecting: false,
    latencyMs: null,
    pendingHandshakeAt: 0,
    pendingEventAt: 0,
    mqttRxBuf: new Uint8Array(0),
    mqttPacketId: 1,
  }));

  const getHealthySlots = () =>
    slots.filter(
      (slot) =>
        slot.isOpen &&
        slot.ws &&
        slot.ws.readyState === WebSocket.OPEN &&
        Date.now() >= slot.cooldownUntil,
    );

  const notifyStatus = () => {
    const openCount = slots.filter(
      (slot) => slot.isOpen && slot.ws && slot.ws.readyState === WebSocket.OPEN,
    ).length;
    onRelayStatus?.(openCount, slots.length);
  };

  function updateSlotLatency(slot: RelaySlot, sampleMs: number) {
    const clamped = Math.max(1, Math.min(10_000, Math.round(sampleMs)));
    slot.latencyMs =
      slot.latencyMs === null ? clamped : Math.round(slot.latencyMs * 0.65 + clamped * 0.35);
  }

  async function signAndSerializeNostr(content: string): Promise<string> {
    const createdAt = Math.floor(Date.now() / 1000);
    const payload = {
      kind,
      tags: [['t', topic]],
      created_at: createdAt,
      content,
      pubkey: nostrPubkey,
    };
    const serialized = JSON.stringify([
      0,
      payload.pubkey,
      payload.created_at,
      payload.kind,
      payload.tags,
      payload.content,
    ]);
    const idBytes = new Uint8Array(await crypto.subtle.digest('SHA-256', textEncoder.encode(serialized)));
    const sigBytes = await schnorr.signAsync(idBytes, secretKey);
    return JSON.stringify([
      'EVENT',
      {
        ...payload,
        id: toHex(idBytes),
        sig: toHex(sigBytes),
      },
    ]);
  }

  async function dispatchEncoded(encoded: string, highFrequency: boolean, isStale?: () => boolean) {
    if (closed || isStale?.()) return;
    const healthy = getHealthySlots();
    if (healthy.length === 0) {
      if (outboundQueue.length >= MAX_OUTBOUND_QUEUE) outboundQueue.shift();
      outboundQueue.push({ encoded, highFrequency });
      return;
    }

    const targets = selectTopRelaySlots(healthy, highFrequency);
    const needsNostr = targets.some((slot) => slot.protocol === 'nostr');
    let nostrEventJson: string | null = null;
    if (needsNostr) {
      nostrEventJson = await signAndSerializeNostr(encoded);
      if (closed || isStale?.()) return;
    }
    const needsMqtt = targets.some((slot) => slot.protocol === 'mqtt');
    const mqttFrame = needsMqtt ? encodeMqttPublish(mqttTopic, encoded) : null;

    for (const slot of targets) {
      if (!slot.ws || slot.ws.readyState !== WebSocket.OPEN) continue;
      try {
        if (slot.protocol === 'mqtt' && mqttFrame) {
          slot.ws.send(mqttFrame);
        } else if (slot.protocol === 'nostr' && nostrEventJson) {
          if (slot.pendingEventAt === 0) slot.pendingEventAt = performance.now();
          slot.ws.send(nostrEventJson);
        }
      } catch {
        // socket close/error handler will trigger reconnect
      }
    }
  }

  function flushQueue() {
    if (outboundQueue.length === 0) return;
    const healthy = getHealthySlots();
    if (healthy.length === 0) return;
    while (outboundQueue.length > 0) {
      const next = outboundQueue.shift()!;
      void dispatchEncoded(next.encoded, next.highFrequency);
    }
  }

  async function publishEnvelope(
    payload: FallbackPeerData,
    target = '*',
    genSnapshot?: { kind: 'snapshot'; targetKey: string; gen: number } | { kind: 'input'; gen: number },
  ) {
    if (closed) return;
    const isStale = () => {
      if (!genSnapshot) return false;
      if (genSnapshot.kind === 'snapshot') {
        return latestSnapshotGen.get(genSnapshot.targetKey) !== genSnapshot.gen;
      }
      return latestInputGen !== genSnapshot.gen;
    };

    if (isStale()) return;

    const envelope: FallbackEnvelope = {
      id: randomId(8),
      from: selfPeerId,
      to: target,
      sentAt: Date.now(),
      ecdhPub: ecdh.publicKeyB64,
      payload,
    };

    const sensitive =
      payload.type === 'role' ||
      payload.type === 'snapshot' ||
      payload.type === 'host-transfer' ||
      payload.type === 'host-migrated';

    let encoded: string | null = null;
    if (target !== '*' && sensitive) {
      const pairwise = await getPairwiseKey(target);
      if (isStale()) return;
      if (pairwise) {
        encoded = await encodePairwiseEnvelope(pairwise, envelope);
      } else if (payload.type === 'role') {
        // Never leak private role assignments in a room-key broadcast if pairwise ECDH isn't ready yet.
        return;
      }
    } else if (target !== '*' && peerPubB64.has(target)) {
      const pairwise = await getPairwiseKey(target);
      if (isStale()) return;
      if (pairwise) {
        encoded = await encodePairwiseEnvelope(pairwise, envelope);
      }
    }

    if (isStale()) return;
    if (!encoded) {
      encoded = await encodeRoomEnvelope(roomKey, envelope);
    }
    if (isStale()) return;

    const highFrequency = payload.type === 'input' || payload.type === 'snapshot';
    await dispatchEncoded(encoded, highFrequency, isStale);
  }

  function scheduleBeacon() {
    if (closed) return;
    const elapsed = Date.now() - lastBeaconAt;
    if (elapsed >= BEACON_COOLDOWN_MS) {
      lastBeaconAt = Date.now();
      void publishEnvelope({ type: '__beacon' }, '*');
      return;
    }
    if (beaconTimer !== null) return;
    beaconTimer = setTimeout(() => {
      beaconTimer = null;
      if (closed) return;
      lastBeaconAt = Date.now();
      void publishEnvelope({ type: '__beacon' }, '*');
    }, BEACON_COOLDOWN_MS - elapsed);
  }

  async function handleDecodedString(encoded: string) {
    const envelope = await decodeEnvelope(encoded, selfPeerId, roomKey, getPairwiseKey);
    if (!envelope || closed) return;
    if (!seenEnvelopeIds.add(envelope.id)) return;

    if (envelope.ecdhPub && peerPubB64.get(envelope.from) !== envelope.ecdhPub) {
      peerPubB64.set(envelope.from, envelope.ecdhPub);
      pairwiseKeys.delete(envelope.from);
    }

    onPeerSeen?.(envelope.from);
    if (envelope.payload.type === '__beacon') {
      return;
    }
    onMessage(envelope.payload, envelope.from);
  }

  async function handleNostrMessage(slot: RelaySlot, rawData: string) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      return;
    }
    if (!Array.isArray(parsed)) return;

    const msgType = parsed[0];
    if (msgType === 'EOSE') {
      if (slot.pendingHandshakeAt > 0) {
        updateSlotLatency(slot, performance.now() - slot.pendingHandshakeAt);
        slot.pendingHandshakeAt = 0;
        notifyStatus();
      }
      return;
    }
    if (msgType === 'OK') {
      if (slot.pendingEventAt > 0) {
        updateSlotLatency(slot, performance.now() - slot.pendingEventAt);
        slot.pendingEventAt = 0;
      }
      const ok = parsed[2];
      const reason = typeof parsed[3] === 'string' ? parsed[3] : '';
      if (ok === false && reason.startsWith('rate-limited:')) {
        slot.cooldownUntil = Date.now() + RELAY_RATE_LIMIT_COOLDOWN_MS;
      }
      return;
    }

    if (msgType !== 'EVENT') return;
    const ev = parsed[2] as Record<string, unknown> | undefined;
    if (!ev || typeof ev !== 'object') return;
    if (typeof ev.id !== 'string' || typeof ev.content !== 'string' || ev.kind !== kind) return;
    if (!seenEventIds.add(ev.id)) return;

    await handleDecodedString(ev.content);
  }

  async function handleMqttBytes(slot: RelaySlot, chunk: Uint8Array) {
    const merged = new Uint8Array(slot.mqttRxBuf.length + chunk.length);
    merged.set(slot.mqttRxBuf, 0);
    merged.set(chunk, slot.mqttRxBuf.length);

    const { packets, rest } = decodeMqttPackets(merged);
    slot.mqttRxBuf = rest;

    for (const pkt of packets) {
      if (closed) return;
      if (pkt.type === 'connack') {
        if (pkt.returnCode !== 0) {
          slot.ws?.close();
          return;
        }
        if (slot.pendingHandshakeAt > 0) {
          updateSlotLatency(slot, performance.now() - slot.pendingHandshakeAt);
          slot.pendingHandshakeAt = 0;
        }
        slot.isOpen = true;
        slot.connecting = false;
        slot.retryMs = RELAY_RECONNECT_BASE_MS;
        slot.mqttPacketId = (slot.mqttPacketId % 65_000) + 1;
        try {
          slot.ws?.send(encodeMqttSubscribe(slot.mqttPacketId, mqttTopic));
        } catch {
          // ignore send errors
        }
        if (!slot.keepaliveTimer) {
          slot.keepaliveTimer = setInterval(() => {
            if (!slot.isOpen || !slot.ws || slot.ws.readyState !== WebSocket.OPEN) return;
            try {
              slot.pendingEventAt = performance.now();
              slot.ws.send(encodeMqttPingReq());
            } catch {
              // handled on close
            }
          }, MQTT_KEEPALIVE_MS);
        }
        flushQueue();
        scheduleBeacon();
        notifyStatus();
      } else if (pkt.type === 'pingresp') {
        if (slot.pendingEventAt > 0) {
          updateSlotLatency(slot, performance.now() - slot.pendingEventAt);
          slot.pendingEventAt = 0;
          notifyStatus();
        }
      } else if (pkt.type === 'publish') {
        if (pkt.topic !== mqttTopic) continue;
        const encoded = textDecoder.decode(pkt.payload);
        await handleDecodedString(encoded);
      }
    }
  }

  function connectSlot(slot: RelaySlot) {
    if (closed) return;
    if (slot.retryTimer !== null) {
      clearTimeout(slot.retryTimer);
      slot.retryTimer = null;
    }
    if (slot.ws && (slot.ws.readyState === WebSocket.OPEN || slot.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    let ws: WebSocket;
    try {
      ws = slot.protocol === 'mqtt' ? new WebSocket(slot.url, 'mqtt') : new WebSocket(slot.url);
      if (slot.protocol === 'mqtt') ws.binaryType = 'arraybuffer';
    } catch {
      scheduleReconnect(slot);
      return;
    }
    slot.ws = ws;
    slot.connecting = true;
    slot.mqttRxBuf = new Uint8Array(0);
    notifyStatus();

    ws.onopen = () => {
      if (closed || slot.ws !== ws) return;
      slot.pendingHandshakeAt = performance.now();
      if (slot.protocol === 'mqtt') {
        try {
          ws.send(encodeMqttConnect(`gt-${selfPeerId.slice(0, 12)}-${randomId(4)}`, 30));
        } catch {
          // handled by close
        }
        return;
      }

      slot.isOpen = true;
      slot.connecting = false;
      slot.retryMs = RELAY_RECONNECT_BASE_MS;
      slot.subId = `gt-${randomId(6)}`;
      const since = Math.max(0, Math.floor(Date.now() / 1000) - SUBSCRIBE_CLOCK_SKEW_SEC);
      try {
        ws.send(
          JSON.stringify([
            'REQ',
            slot.subId,
            {
              kinds: [kind],
              '#t': [topic],
              since,
            },
          ]),
        );
      } catch {
        // handled by close
      }
      flushQueue();
      scheduleBeacon();
      notifyStatus();
    };

    ws.onmessage = (event) => {
      if (closed || slot.ws !== ws) return;
      if (slot.protocol === 'mqtt') {
        if (event.data instanceof ArrayBuffer) {
          void handleMqttBytes(slot, new Uint8Array(event.data));
        } else if (event.data instanceof Blob) {
          void event.data.arrayBuffer().then((buf) => {
            if (!closed && slot.ws === ws) void handleMqttBytes(slot, new Uint8Array(buf));
          });
        }
        return;
      }
      void handleNostrMessage(slot, String(event.data));
    };

    ws.onerror = () => {
      // onclose handles backoff & reconnect
    };

    ws.onclose = () => {
      if (slot.ws !== ws) return;
      slot.ws = null;
      slot.isOpen = false;
      slot.connecting = false;
      if (slot.keepaliveTimer) {
        clearInterval(slot.keepaliveTimer);
        slot.keepaliveTimer = null;
      }
      notifyStatus();
      if (!closed) scheduleReconnect(slot);
    };
  }

  function scheduleReconnect(slot: RelaySlot) {
    if (closed || slot.retryTimer !== null) return;
    const delay = slot.retryMs;
    slot.retryMs = Math.min(slot.retryMs * 2, RELAY_RECONNECT_MAX_MS);
    slot.retryTimer = setTimeout(() => {
      slot.retryTimer = null;
      connectSlot(slot);
    }, delay);
  }

  for (const slot of slots) {
    connectSlot(slot);
  }

  return {
    send(message, target) {
      if (closed) return;
      const normalizedTarget = target ?? '*';

      if (message.type === 'snapshot') {
        const sig = snapshotTransitionSignature(message);
        const prevSig = lastSnapshotSig.get(normalizedTarget);
        lastSnapshotSig.set(normalizedTarget, sig);

        const now = Date.now();
        const prevAt = lastSnapshotAt.get(normalizedTarget) ?? 0;
        const mustFlushImmediately = prevSig !== undefined && prevSig !== sig;

        if (mustFlushImmediately || now - prevAt >= SNAPSHOT_THROTTLE_MS) {
          const timer = snapshotTimers.get(normalizedTarget);
          if (timer) {
            clearTimeout(timer);
            snapshotTimers.delete(normalizedTarget);
          }
          pendingSnapshots.delete(normalizedTarget);
          lastSnapshotAt.set(normalizedTarget, now);
          const nextGen = (latestSnapshotGen.get(normalizedTarget) ?? 0) + 1;
          latestSnapshotGen.set(normalizedTarget, nextGen);
          void publishEnvelope(message, normalizedTarget, {
            kind: 'snapshot',
            targetKey: normalizedTarget,
            gen: nextGen,
          });
          return;
        }

        pendingSnapshots.set(normalizedTarget, message);
        if (!snapshotTimers.has(normalizedTarget)) {
          const timer = setTimeout(() => {
            snapshotTimers.delete(normalizedTarget);
            const queued = pendingSnapshots.get(normalizedTarget);
            pendingSnapshots.delete(normalizedTarget);
            if (!queued || closed) return;
            lastSnapshotAt.set(normalizedTarget, Date.now());
            const nextGen = (latestSnapshotGen.get(normalizedTarget) ?? 0) + 1;
            latestSnapshotGen.set(normalizedTarget, nextGen);
            void publishEnvelope(queued, normalizedTarget, {
              kind: 'snapshot',
              targetKey: normalizedTarget,
              gen: nextGen,
            });
          }, Math.max(15, SNAPSHOT_THROTTLE_MS - (now - prevAt)));
          snapshotTimers.set(normalizedTarget, timer);
        }
        return;
      }

      if (message.type === 'input') {
        const now = Date.now();
        if (shouldBypassFallbackThrottle(message) || now - lastInputAt >= INPUT_THROTTLE_MS) {
          if (inputTimer) {
            clearTimeout(inputTimer);
            inputTimer = null;
          }
          pendingInput = null;
          lastInputAt = now;
          latestInputGen += 1;
          void publishEnvelope(message, normalizedTarget, { kind: 'input', gen: latestInputGen });
          return;
        }

        pendingInput = { message, target: normalizedTarget };
        if (!inputTimer) {
          inputTimer = setTimeout(() => {
            inputTimer = null;
            const queued = pendingInput;
            pendingInput = null;
            if (!queued || closed) return;
            lastInputAt = Date.now();
            latestInputGen += 1;
            void publishEnvelope(queued.message, queued.target ?? '*', {
              kind: 'input',
              gen: latestInputGen,
            });
          }, Math.max(15, INPUT_THROTTLE_MS - (now - lastInputAt)));
        }
        return;
      }

      void publishEnvelope(message, normalizedTarget);
    },

    getOpenRelayCount() {
      return slots.filter(
        (slot) => slot.isOpen && slot.ws && slot.ws.readyState === WebSocket.OPEN,
      ).length;
    },

    getDiagnostics() {
      const now = Date.now();
      return slots.map((slot) => ({
        url: slot.url,
        protocol: slot.protocol,
        state:
          slot.isOpen && slot.ws?.readyState === WebSocket.OPEN
            ? now < slot.cooldownUntil
              ? 'cooldown'
              : 'open'
            : slot.connecting
              ? 'connecting'
              : 'closed',
        latencyMs: slot.latencyMs,
      }));
    },

    hasPairwiseKey(peerId) {
      return peerPubB64.has(peerId);
    },

    reconnect() {
      if (closed) return;
      for (const slot of slots) {
        slot.retryMs = RELAY_RECONNECT_BASE_MS;
        connectSlot(slot);
      }
    },

    close() {
      if (closed) return;
      closed = true;
      if (beaconTimer) {
        clearTimeout(beaconTimer);
        beaconTimer = null;
      }
      if (inputTimer) {
        clearTimeout(inputTimer);
        inputTimer = null;
      }
      for (const timer of snapshotTimers.values()) clearTimeout(timer);
      snapshotTimers.clear();
      pendingSnapshots.clear();
      outboundQueue.length = 0;
      for (const slot of slots) {
        if (slot.retryTimer) {
          clearTimeout(slot.retryTimer);
          slot.retryTimer = null;
        }
        if (slot.keepaliveTimer) {
          clearInterval(slot.keepaliveTimer);
          slot.keepaliveTimer = null;
        }
        if (slot.ws) {
          try {
            if (slot.ws.readyState === WebSocket.OPEN) {
              if (slot.protocol === 'mqtt') {
                slot.ws.send(encodeMqttDisconnect());
              } else {
                slot.ws.send(JSON.stringify(['CLOSE', slot.subId]));
              }
            }
          } catch {
            // ignore close write errors
          }
          slot.ws.onopen = null;
          slot.ws.onmessage = null;
          slot.ws.onerror = null;
          slot.ws.onclose = null;
          try {
            slot.ws.close();
          } catch {
            // ignore close error
          }
          slot.ws = null;
        }
        slot.isOpen = false;
        slot.connecting = false;
      }
    },
  };
}
