import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../game/defaults';
import { createGameState } from '../game/rules';
import { SIGNALING_RELAYS, TRYSTERO_CONFIG } from './config';
import { GameHost } from './gameHost';
import { applyHostPromotion, electFallbackHost, pickRandomNextHost } from './hostMigration';
import {
  buildInviteShareData,
  buildInviteUrl,
  CANONICAL_GAME_URL,
  extractInviteCode,
} from './invite';
import { createRoomCode } from './lobby';
import { isClientMessage, isServerMessage, type LobbyPlayer } from './protocol';
import {
  loadCareerStats,
  loadSavedColor,
  loadSavedName,
  PLAYER_COLOR_STORAGE_KEY,
  PLAYER_NAME_STORAGE_KEY,
  recordCareerMatch,
  savePlayerColor,
  savePlayerName,
  type StorageLike,
} from '../ui/profile';

describe('room codes', () => {
  it('creates five uppercase characters from the room-code alphabet', () => {
    const code = createRoomCode();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{5}$/);
    expect(SIGNALING_RELAYS.some((url) => url.includes('azzamo'))).toBe(false);
    expect(TRYSTERO_CONFIG.relayConfig?.warnOnRelayFailure).toBe(false);
  });

  it('builds canonical GitHub Pages invite links and parses invite codes cleanly', () => {
    expect(CANONICAL_GAME_URL).toBe('https://kakteen.github.io/GaslightTogether');
    expect(buildInviteUrl('ab3cd')).toBe('https://kakteen.github.io/GaslightTogether/#/join/AB3CD');
    expect(extractInviteCode('https://kakteen.github.io/GaslightTogether/#/join/ab3cd')).toBe(
      'AB3CD',
    );
    expect(extractInviteCode('https://kakteen.github.io/GaslightTogether#/join/x9y2z')).toBe(
      'X9Y2Z',
    );
    expect(extractInviteCode('https://kakteen.github.io/GaslightTogether?room=k7m4p')).toBe(
      'K7M4P',
    );
    expect(extractInviteCode({ hash: '#/join/q8w4r', search: '' })).toBe('Q8W4R');
    expect(extractInviteCode({ hash: '', search: '?join=m2n9v' })).toBe('M2N9V');
    expect(extractInviteCode('https://kakteen.github.io/GaslightTogether')).toBe('');
    expect(buildInviteShareData('ab3cd', 'Kaktus')).toEqual({
      title: 'Join GaslightTogether · Room AB3CD',
      text: 'Kaktus invited you to GaslightTogether (Room AB3CD)',
      url: 'https://kakteen.github.io/GaslightTogether/#/join/AB3CD',
    });
  });

  it('persists and validates player names and suit colors in storage', () => {
    const backing = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (key) => backing.get(key) ?? null,
      setItem: (key, value) => backing.set(key, value),
    };
    expect(loadSavedName(storage)).toBe('Pilot');
    expect(loadSavedColor(storage)).toBe('#f06b55');

    expect(savePlayerName('  Captain Kaktus  ', storage)).toBe('Captain Kaktus');
    expect(savePlayerColor('#55b9e8', storage)).toBe('#55b9e8');
    expect(backing.get(PLAYER_NAME_STORAGE_KEY)).toBe('Captain Kaktus');
    expect(backing.get(PLAYER_COLOR_STORAGE_KEY)).toBe('#55b9e8');

    expect(loadSavedName(storage)).toBe('Captain Kaktus');
    expect(loadSavedColor(storage)).toBe('#55b9e8');

    backing.set(PLAYER_COLOR_STORAGE_KEY, '#not-a-suit');
    expect(loadSavedColor(storage)).toBe('#f06b55');
  });
});

describe('network message guards', () => {
  it('accepts valid client messages including enter-vent and exit-vent and rejects invalid payloads', () => {
    expect(
      isClientMessage({ type: 'hello', version: '0.1.0', name: 'Pilot', color: '#ffffff' }),
    ).toBe(true);
    expect(isClientMessage({ type: 'color', color: '#4cc9a5' })).toBe(true);
    expect(isClientMessage({ type: 'color', color: 'not-a-color' })).toBe(false);
    expect(isClientMessage({ type: 'ping', sentAt: 1000 })).toBe(true);
    expect(isClientMessage({ type: 'pong', sentAt: 1000 })).toBe(true);
    expect(isClientMessage({ type: 'leave' })).toBe(true);
    expect(isClientMessage({ type: 'action', action: 'enter-vent' })).toBe(true);
    expect(isClientMessage({ type: 'action', action: 'exit-vent' })).toBe(true);
    expect(isClientMessage({ type: 'action', action: 'vent', target: 'vent-admin' })).toBe(true);
    expect(isClientMessage({ type: 'action', action: 'watch-monitor', target: 'cams' })).toBe(true);
    expect(isClientMessage({ type: 'input', dx: Number.NaN, dy: 1, seq: 2 })).toBe(false);
    expect(isClientMessage({ type: 'chat', text: 'x'.repeat(241) })).toBe(false);
    expect(isClientMessage({ type: 'surprise' })).toBe(false);
  });

  it('recognizes known server message tags, chat channels, host migration, and timed vent snapshots', () => {
    expect(isServerMessage({ type: 'welcome', id: 'p1', hostId: 'p1', code: 'ABCDE' })).toBe(true);
    expect(
      isServerMessage({
        type: 'chat',
        id: 'p1',
        name: 'Pilot',
        color: '#f06b55',
        text: 'Check medbay',
        at: 1000,
        channel: 'ghost',
      }),
    ).toBe(true);
    expect(
      isServerMessage({
        type: 'host-transfer',
        oldHostId: 'p1',
        newHostId: 'p2',
        players: [{ id: 'p2', name: 'Nova', color: '#4cc9a5', ready: true, host: true }],
        settings: DEFAULT_SETTINGS,
        privateRoom: false,
        gameState: null,
      }),
    ).toBe(true);
    expect(
      isServerMessage({
        type: 'host-migrated',
        oldHostId: 'p1',
        newHostId: 'p2',
        newHostName: 'Nova',
      }),
    ).toBe(true);
    expect(
      isServerMessage({
        type: 'snapshot',
        version: 3,
        phase: 'playing',
        selfId: 'p1',
        players: [
          { id: 'p1', name: 'Pilot', color: '#f06b55', x: 100, y: 100, alive: true, facing: 1 },
        ],
        bodies: [],
        vision: 240,
        visionScale: 1,
        speed: 165,
        input: { x: 0, y: 0 },
        roomName: 'Reactor',
        tasksDone: 0,
        tasksTotal: 4,
        ownCompletedTasks: [],
        emergencyUsesLeft: 1,
        killCooldownMs: 0,
        sabotageCooldownMs: 0,
        sabotageActive: true,
        sabotageKind: 'reactor',
        sabotageEndsAt: 45_000,
        ventId: 'vent-reactor-north',
        ventTimeLeftMs: 14_500,
        meeting: null,
        winner: null,
        message: 'Inside vents',
      }),
    ).toBe(true);
    expect(
      isServerMessage({
        type: 'snapshot',
        version: 3,
        phase: 'playing',
        selfId: 'p1',
        players: [],
        bodies: [],
        vision: 240,
        visionScale: 1,
        speed: 165,
        input: { x: 0, y: 0 },
        roomName: 'Reactor',
        tasksDone: 0,
        tasksTotal: 4,
        ownCompletedTasks: [],
        emergencyUsesLeft: 1,
        killCooldownMs: 0,
        sabotageCooldownMs: 0,
        sabotageActive: true,
        sabotageKind: 'bogus',
        ventId: null,
        ventTimeLeftMs: 0,
        meeting: null,
        winner: null,
        message: 'Invalid sabotageKind',
      }),
    ).toBe(false);
    expect(isServerMessage({ type: 'unknown' })).toBe(false);
    expect(isServerMessage(null)).toBe(false);
  });
});

describe('host migration and GameHost handoff', () => {
  const roster: LobbyPlayer[] = [
    { id: 'p1', name: 'Alpha', color: '#f06b55', ready: true, host: true },
    { id: 'p2', name: 'Beta', color: '#4cc9a5', ready: false, host: false },
    { id: 'p3', name: 'Gamma', color: '#55b9e8', ready: true, host: false },
    { id: 'p4', name: 'Delta', color: '#f3bd55', ready: true, host: false },
  ];

  it('picks a random connected player when host leaves and promotes them', () => {
    expect(pickRandomNextHost([roster[0]!], 'p1')).toBeNull();
    const picked = pickRandomNextHost(roster, 'p1', new Set(['p2', 'p4']), () => 0.75);
    expect(picked?.id).toBe('p4');

    const promoted = applyHostPromotion(roster, 'p1', 'p2');
    expect(promoted.map((p) => p.id)).toEqual(['p2', 'p3', 'p4']);
    expect(promoted.find((p) => p.id === 'p2')).toMatchObject({ host: true, ready: true });
    expect(promoted.find((p) => p.id === 'p3')?.host).toBe(false);
  });

  it('deterministically elects a consistent fallback host regardless of player order', () => {
    const reversed = [...roster].reverse();
    const first = electFallbackHost(roster, 'p1', 'SKELD');
    const second = electFallbackHost(reversed, 'p1', 'SKELD');
    expect(first).not.toBeNull();
    expect(first?.id).not.toBe('p1');
    expect(first?.id).toBe(second?.id);
  });

  it('resumes an active match cleanly under the newly promoted host', () => {
    const state = createGameState('p1', roster, DEFAULT_SETTINGS, () => 0.2, {
      p1: 'crew',
      p2: 'impostor',
      p3: 'crew',
      p4: 'crew',
    });
    const sent: Array<{ target?: string; type: string }> = [];
    const newRoster = applyHostPromotion(roster, 'p1', 'p3');
    const migratedHost = new GameHost(
      'p3',
      () => newRoster,
      (msg, target) => sent.push({ target, type: msg.type }),
      () => DEFAULT_SETTINGS,
    );
    let selfSnapshotPhase = '';
    migratedHost.onSnapshot((msg) => {
      if (msg.type === 'snapshot') selfSnapshotPhase = msg.phase;
    });

    migratedHost.resumeFromState(state, 'p1', 'Gamma', 12_000);
    migratedHost.stop();

    const resumed = migratedHost.getState()!;
    expect(resumed.hostId).toBe('p3');
    expect(resumed.players.p1?.alive).toBe(false);
    expect(resumed.players.p2?.alive).toBe(true);
    expect(selfSnapshotPhase).toBe('playing');
    expect(sent.some((entry) => entry.target === 'p2' && entry.type === 'snapshot')).toBe(true);
  });

  it('sends impostor allies only to other impostors and never to crewmates', () => {
    const sixRoster: LobbyPlayer[] = [
      ...roster,
      { id: 'p5', name: 'Epsilon', color: '#8e83f5', ready: true, host: false },
      { id: 'p6', name: 'Zeta', color: '#e77ec5', ready: true, host: false },
    ];
    const roleMessages = new Map<string, { role: string; allies: string[] }>();
    const host = new GameHost(
      'p1',
      () => sixRoster,
      (msg, target) => {
        if (msg.type === 'role' && target) {
          roleMessages.set(target, { role: msg.role, allies: msg.allies });
        }
      },
      () => ({ ...DEFAULT_SETTINGS, impostors: 2 }),
    );
    host.onRole((msg) => roleMessages.set('p1', { role: msg.role, allies: msg.allies }));

    host.start(1000, {
      p1: 'crew',
      p2: 'impostor',
      p3: 'crew',
      p4: 'impostor',
      p5: 'crew',
      p6: 'crew',
    });
    host.stop();

    expect(roleMessages.get('p1')).toMatchObject({ role: 'crew', allies: [] });
    expect(roleMessages.get('p3')).toMatchObject({ role: 'crew', allies: [] });
    expect(roleMessages.get('p5')).toMatchObject({ role: 'crew', allies: [] });
    expect(roleMessages.get('p2')).toEqual({ role: 'impostor', allies: ['p4'] });
    expect(roleMessages.get('p4')).toEqual({ role: 'impostor', allies: ['p2'] });
  });

  it('never drops zero-vector stop input packets under the 16ms rate limit', () => {
    const host = new GameHost(
      'p1',
      () => roster,
      () => {},
      () => DEFAULT_SETTINGS,
    );
    host.start(1000, {
      p1: 'crew',
      p2: 'crew',
      p3: 'crew',
      p4: 'impostor',
    });

    host.receive('p2', { type: 'input', dx: 1, dy: 0, seq: 1 }, 1000);
    host.receive('p2', { type: 'input', dx: 0.707, dy: -0.707, seq: 2 }, 1002);
    const midInputs = (
      host as unknown as { inputs: Map<string, { dx: number; dy: number; seq: number }> }
    ).inputs;
    expect(midInputs.get('p2')).toEqual({ dx: 0.707, dy: -0.707, seq: 2 });
    host.receive('p2', { type: 'input', dx: 0, dy: 0, seq: 3 }, 1004);

    let latestInput: { x: number; y: number } | undefined;
    host.onSnapshot((msg) => {
      if (msg.type === 'snapshot') latestInput = msg.input;
    });
    host.receive('p1', { type: 'input', dx: 1, dy: 0, seq: 1 }, 1000);
    host.receive('p1', { type: 'input', dx: 0, dy: 0, seq: 2 }, 1001);
    host.tick(1066);
    host.stop();

    const inputsMap = (
      host as unknown as { inputs: Map<string, { dx: number; dy: number; seq: number }> }
    ).inputs;
    expect(inputsMap.get('p2')).toEqual({ dx: 0, dy: 0, seq: 3 });
    expect(inputsMap.get('p1')).toEqual({ dx: 0, dy: 0, seq: 2 });
    expect(latestInput).toEqual({ x: 0, y: 0 });
  });

  it('delivers killEvent snapshots only to the killer and victim, never bystanders', () => {
    const snapshots = new Map<string, Extract<import('./protocol').ServerMessage, { type: 'snapshot' }>>();
    const host = new GameHost(
      'p1',
      () => roster,
      (msg, target) => {
        if (msg.type === 'snapshot' && target) {
          expect(isServerMessage(msg)).toBe(true);
          snapshots.set(target, msg);
        }
      },
      () => DEFAULT_SETTINGS,
    );
    host.onSnapshot((msg) => {
      if (msg.type === 'snapshot') {
        expect(isServerMessage(msg)).toBe(true);
        snapshots.set('p1', msg);
      }
    });

    host.start(1000, {
      p1: 'impostor',
      p2: 'crew',
      p3: 'crew',
      p4: 'crew',
    });
    const state = host.getState()!;
    state.players.p2!.position = { ...state.players.p1!.position };
    host.receive('p1', { type: 'action', action: 'kill', target: 'p2' }, 25_000);
    host.stop();

    expect(snapshots.get('p1')?.matchId).toBe(state.matchId);
    expect(snapshots.get('p1')?.killEvent).toMatchObject({ killerId: 'p1', victimId: 'p2' });
    expect(snapshots.get('p2')?.killEvent).toMatchObject({ killerId: 'p1', victimId: 'p2' });
    expect(snapshots.get('p3')?.killEvent).toBeUndefined();
    expect(snapshots.get('p4')?.killEvent).toBeUndefined();
  });

  it('blocks chat messages from dead players in both playing and meeting phases', () => {
    const sentChats: Array<{ target?: string; text: string }> = [];
    const host = new GameHost(
      'p1',
      () => roster,
      (msg, target) => {
        if (msg.type === 'chat') sentChats.push({ target, text: msg.text });
      },
      () => DEFAULT_SETTINGS,
    );
    host.onSnapshot((msg) => {
      if (msg.type === 'chat') sentChats.push({ target: 'p1', text: msg.text });
    });

    host.start(1000, {
      p1: 'impostor',
      p2: 'crew',
      p3: 'crew',
      p4: 'crew',
    });
    const state = host.getState()!;
    state.players.p2!.alive = false;

    // Dead player chat during play is rejected
    host.receive('p2', { type: 'chat', text: 'ghost leak' }, 5_000);
    expect(sentChats).toHaveLength(0);

    // Start meeting: dead player chat is still rejected, alive player chat is delivered
    state.phase = 'meeting';
    state.meeting = {
      kind: 'emergency',
      reporter: 'p3',
      phase: 'discussion',
      endsAt: 30_000,
      votes: {},
      ejectedId: null,
      ejectedRole: null,
      outcome: null,
    };
    host.receive('p2', { type: 'chat', text: 'p1 killed me!' }, 6_000);
    expect(sentChats).toHaveLength(0);

    host.receive('p3', { type: 'chat', text: 'Where is p2?' }, 7_000);
    expect(sentChats.length).toBe(4);
    expect(sentChats.every((c) => c.text === 'Where is p2?')).toBe(true);
    host.stop();
  });
});

describe('encrypted Nostr relay fallback', () => {
  it('deduplicates message IDs up to bounded capacity', async () => {
    const { BoundedIdCache } = await import('./relayFallback');
    const cache = new BoundedIdCache(3);
    expect(cache.add('a')).toBe(true);
    expect(cache.add('a')).toBe(false);
    expect(cache.add('b')).toBe(true);
    expect(cache.add('c')).toBe(true);
    expect(cache.add('d')).toBe(true);
    expect(cache.size).toBe(3);
    expect(cache.has('a')).toBe(false);
    expect(cache.has('d')).toBe(true);
  });

  it('encrypts room envelopes, isolates room codes, and enforces target peer filtering', async () => {
    const {
      decodeEnvelope,
      deriveRoomKey,
      deriveRoomTopic,
      encodeRoomEnvelope,
    } = await import('./relayFallback');

    const topicA = await deriveRoomTopic('app-id', 'ab3cd');
    const topicB = await deriveRoomTopic('app-id', 'wxyz9');
    expect(topicA.topic).not.toBe(topicB.topic);
    expect(topicA.kind).toBeGreaterThanOrEqual(20_000);
    expect(topicA.kind).toBeLessThan(30_000);

    const keyA = await deriveRoomKey('app-id', 'AB3CD');
    const keyB = await deriveRoomKey('app-id', 'WXYZ9');

    const encoded = await encodeRoomEnvelope(keyA, {
      id: 'msg-1',
      from: 'host-1',
      to: 'guest-2',
      sentAt: 1000,
      payload: { type: 'lobby', code: 'AB3CD' },
    });

    const bystanderResult = await decodeEnvelope(encoded, 'guest-3', keyA, () => null);
    expect(bystanderResult).toBeNull();

    const wrongRoomResult = await decodeEnvelope(encoded, 'guest-2', keyB, () => null);
    expect(wrongRoomResult).toBeNull();

    const targetResult = await decodeEnvelope(encoded, 'guest-2', keyA, () => null);
    expect(targetResult?.payload).toEqual({ type: 'lobby', code: 'AB3CD' });
  });

  it('keeps pairwise ECDH-encrypted role secrets unreadable to other room members', async () => {
    const {
      decodeEnvelope,
      derivePairwiseAesKey,
      deriveRoomKey,
      encodePairwiseEnvelope,
      generateEcdhIdentity,
    } = await import('./relayFallback');

    const roomKey = await deriveRoomKey('app-id', 'ABCDE');
    const hostId = await generateEcdhIdentity();
    const impId = await generateEcdhIdentity();
    const crewId = await generateEcdhIdentity();

    const hostToImp = await derivePairwiseAesKey(hostId.privateKey, impId.publicKeyB64, 'app-id', 'ABCDE');
    const impFromHost = await derivePairwiseAesKey(impId.privateKey, hostId.publicKeyB64, 'app-id', 'ABCDE');
    const crewFromHost = await derivePairwiseAesKey(crewId.privateKey, hostId.publicKeyB64, 'app-id', 'ABCDE');

    expect(hostToImp).not.toBeNull();
    expect(impFromHost).not.toBeNull();
    expect(crewFromHost).not.toBeNull();

    const encodedRole = await encodePairwiseEnvelope(hostToImp!, {
      id: 'role-1',
      from: 'host-1',
      to: 'imp-1',
      sentAt: 1000,
      payload: { type: 'role', role: 'impostor', allies: ['imp-1'], tasks: [] },
    });

    // Even if crew forces decoding or guesses targeted envelope, neither target check nor crew's ECDH key can open it
    expect(await decodeEnvelope(encodedRole, 'crew-1', roomKey, () => crewFromHost)).toBeNull();
    const tamperedAddress = encodedRole.replace(':imp-1:', ':crew-1:');
    expect(await decodeEnvelope(tamperedAddress, 'crew-1', roomKey, () => crewFromHost)).toBeNull();

    const decodedForImp = await decodeEnvelope(encodedRole, 'imp-1', roomKey, () => impFromHost);
    expect(decodedForImp?.payload).toEqual({
      type: 'role',
      role: 'impostor',
      allies: ['imp-1'],
      tasks: [],
    });
  });

  it('bypasses relay throttling for discrete controls and zero-stop inputs', async () => {
    const { shouldBypassFallbackThrottle } = await import('./relayFallback');
    expect(shouldBypassFallbackThrottle({ type: 'hello', version: '0.1.0', name: 'A', color: '#ffffff' })).toBe(true);
    expect(shouldBypassFallbackThrottle({ type: 'chat', text: 'hi' })).toBe(true);
    expect(shouldBypassFallbackThrottle({ type: 'input', dx: 0, dy: 0, seq: 1 })).toBe(true);
    expect(shouldBypassFallbackThrottle({ type: 'input', dx: 1, dy: 0, seq: 2 })).toBe(false);
    expect(shouldBypassFallbackThrottle({ type: 'snapshot', phase: 'playing' })).toBe(false);
  });

  it('ranks lowest-RTT slots for realtime traffic and spans Nostr + MQTT for control messages', async () => {
    const { selectTopRelaySlots } = await import('./relayFallback');
    const slots = [
      { url: 'wss://slow-nostr', protocol: 'nostr' as const, latencyMs: 650 },
      { url: 'wss://fast-mqtt', protocol: 'mqtt' as const, latencyMs: 38 },
      { url: 'wss://fast-nostr', protocol: 'nostr' as const, latencyMs: 92 },
      { url: 'wss://med-mqtt', protocol: 'mqtt' as const, latencyMs: 140 },
    ];
    expect(selectTopRelaySlots(slots, true).map((s) => s.url)).toEqual([
      'wss://fast-mqtt',
      'wss://fast-nostr',
    ]);
    expect(selectTopRelaySlots(slots, false).map((s) => s.url)).toEqual([
      'wss://fast-nostr',
      'wss://fast-mqtt',
      'wss://med-mqtt',
    ]);
  });
});

describe('MQTT binary codec, network settings, and RTT ping echo', () => {
  it('encodes and decodes MQTT 3.1.1 CONNECT, SUBSCRIBE, PUBLISH, and PINGRESP frames including split chunks', async () => {
    const {
      decodeMqttPackets,
      encodeMqttConnect,
      encodeMqttPingReq,
      encodeMqttPublish,
      encodeMqttSubscribe,
    } = await import('./mqttCodec');

    const conn = encodeMqttConnect('gt-peer-123');
    expect(conn[0]).toBe(0x10);
    const sub = encodeMqttSubscribe(7, 'gaslighttogether/v1/abc');
    expect(sub[0]).toBe(0x82);
    expect(encodeMqttPingReq()).toEqual(new Uint8Array([0xc0, 0x00]));

    const pub = encodeMqttPublish('gaslighttogether/v1/abc', 'r1:cipherpayload');
    const connack = new Uint8Array([0x20, 0x02, 0x00, 0x00]);
    const pingresp = new Uint8Array([0xd0, 0x00]);
    const combined = new Uint8Array(connack.length + pub.length + pingresp.length);
    combined.set(connack, 0);
    combined.set(pub, connack.length);
    combined.set(pingresp, connack.length + pub.length);

    // Split right in the middle of the PUBLISH packet to verify partial chunk buffering
    const part1 = combined.subarray(0, 12);
    const part2 = combined.subarray(12);
    const first = decodeMqttPackets(part1);
    expect(first.packets).toEqual([{ type: 'connack', sessionPresent: false, returnCode: 0 }]);

    const merged = new Uint8Array(first.rest.length + part2.length);
    merged.set(first.rest, 0);
    merged.set(part2, first.rest.length);
    const second = decodeMqttPackets(merged);
    expect(second.rest.length).toBe(0);
    expect(second.packets[0]).toMatchObject({
      type: 'publish',
      topic: 'gaslighttogether/v1/abc',
    });
    if (second.packets[0]?.type === 'publish') {
      expect(new TextDecoder().decode(second.packets[0].payload)).toBe('r1:cipherpayload');
    }
    expect(second.packets[1]).toEqual({ type: 'pingresp' });
  });

  it('persists custom relays and custom TURN servers locally and builds effective ICE config', async () => {
    const {
      isMqttRelayUrl,
      isValidIceUrl,
      isValidRelayUrl,
      loadNetworkSettings,
      resetNetworkSettings,
      saveNetworkSettings,
    } = await import('./networkSettings');
    const { buildEffectiveIceServers, buildEffectiveRelayUrls } = await import('./config');

    const backing = new Map<string, string>();
    const storage = {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => backing.set(key, value),
      removeItem: (key: string) => {
        backing.delete(key);
      },
    };

    expect(isValidRelayUrl('wss://broker.emqx.io:8084/mqtt')).toBe(true);
    expect(isValidRelayUrl('http://insecure.local')).toBe(false);
    expect(isMqttRelayUrl('wss://broker.emqx.io:8084/mqtt')).toBe(true);
    expect(isMqttRelayUrl('wss://nos.lol')).toBe(false);
    expect(isValidIceUrl('turn:global.relay.metered.ca:443?transport=tcp')).toBe(true);
    expect(isValidIceUrl('https://bad-scheme')).toBe(false);

    const saved = saveNetworkSettings(
      {
        customRelays: ['wss://custom.relay.example', 'invalid-url', 'wss://custom.mqtt.example/mqtt'],
        customTurn: {
          urls: 'turn:turn.example.org:443?transport=tcp',
          username: 'pilot',
          credential: 'secret-token',
        },
        preferRelay: true,
      },
      storage,
    );
    expect(saved.customRelays).toEqual([
      'wss://custom.relay.example',
      'wss://custom.mqtt.example/mqtt',
    ]);
    expect(loadNetworkSettings(storage).preferRelay).toBe(true);

    const ice = buildEffectiveIceServers(saved);
    expect(ice[0]).toEqual({
      urls: 'turn:turn.example.org:443?transport=tcp',
      username: 'pilot',
      credential: 'secret-token',
    });

    const relays = buildEffectiveRelayUrls(saved);
    expect(relays.signalingRelays[0]).toBe('wss://custom.relay.example');
    expect(relays.fallbackRelays[0]).toBe('wss://custom.relay.example');
    expect(relays.fallbackRelays).toContain('wss://custom.mqtt.example/mqtt');

    const cleared = resetNetworkSettings(storage);
    expect(cleared).toEqual({ customRelays: [], customTurn: null, preferRelay: false });
  });

  it('echoes the client sentAt timestamp on pong and reports ackSeq in GameHost snapshots', () => {
    const roster: LobbyPlayer[] = [
      { id: 'p1', name: 'Alpha', color: '#f06b55', ready: true, host: true },
      { id: 'p2', name: 'Beta', color: '#4cc9a5', ready: true, host: false },
      { id: 'p3', name: 'Gamma', color: '#55b9e8', ready: true, host: false },
      { id: 'p4', name: 'Delta', color: '#f3bd55', ready: true, host: false },
    ];
    const sent: Array<{ target?: string; message: import('./protocol').ServerMessage }> = [];
    const host = new GameHost(
      'p1',
      () => roster,
      (message, target) => sent.push({ target, message }),
      () => DEFAULT_SETTINGS,
    );
    host.start(1000);
    host.receive('p2', { type: 'ping', sentAt: 123_456 }, 999_999);
    const pongMsg = sent.find((entry) => entry.target === 'p2' && entry.message.type === 'pong');
    expect(pongMsg?.message).toEqual({ type: 'pong', sentAt: 123_456 });

    sent.length = 0;
    host.receive('p2', { type: 'input', dx: 1, dy: 0, seq: 42 }, 1050);
    host.tick(1100);
    host.stop();
    const snap = sent.find((entry) => entry.target === 'p2' && entry.message.type === 'snapshot');
    expect(snap?.message.type === 'snapshot' ? snap.message.ackSeq : undefined).toBe(42);
  });

  it('validates cosmetic messages, snapshot mapId, and runs walkable Dropship lobby on GameHost', () => {
    expect(
      isClientMessage({
        type: 'cosmetic',
        cosmetics: {
          hat: 'chef',
          visor: 'shades',
          skin: 'security',
          pet: 'mini-bot',
          nameplate: 'stars-drift',
        },
      }),
    ).toBe(true);
    expect(
      isClientMessage({
        type: 'cosmetic',
        cosmetics: { hat: 'invalid-hat', visor: 'none', skin: 'none', pet: 'none', nameplate: 'default' },
      }),
    ).toBe(false);

    const roster: LobbyPlayer[] = [
      {
        id: 'p1',
        name: 'Alpha',
        color: '#f06b55',
        cosmetics: { hat: 'chef', visor: 'none', skin: 'none', pet: 'none', nameplate: 'default' },
        ready: true,
        host: true,
      },
      { id: 'p2', name: 'Beta', color: '#4cc9a5', ready: false, host: false },
    ];
    const sent: Array<{ target?: string; message: import('./protocol').ServerMessage }> = [];
    const host = new GameHost(
      'p1',
      () => roster,
      (message, target) => sent.push({ target, message }),
      () => ({ ...DEFAULT_SETTINGS, mapId: 'polus' }),
    );
    let selfSnap: Extract<import('./protocol').ServerMessage, { type: 'snapshot' }> | undefined;
    host.onSnapshot((msg) => {
      if (msg.type === 'snapshot') selfSnap = msg;
    });

    host.enterLobby(1000);
    expect(selfSnap?.phase).toBe('lobby');
    expect(selfSnap?.mapId).toBe('polus');
    expect(selfSnap?.players.find((p) => p.id === 'p1')?.cosmetics?.hat).toBe('chef');

    const beforePos = selfSnap!.players.find((p) => p.id === 'p2')!;
    host.receive('p2', { type: 'input', dx: 1, dy: 0, seq: 11 }, 1050);
    host.tick(1100);
    host.stop();

    const p2Snap = [...sent]
      .reverse()
      .find((entry) => entry.target === 'p2' && entry.message.type === 'snapshot');
    expect(p2Snap?.message.type === 'snapshot').toBe(true);
    if (p2Snap?.message.type === 'snapshot') {
      expect(p2Snap.message.phase).toBe('lobby');
      expect(p2Snap.message.ackSeq).toBe(11);
      const afterPos = p2Snap.message.players.find((p) => p.id === 'p2')!;
      expect(afterPos.x).toBeGreaterThan(beforePos.x);
    }
  });

  it('keeps crew vision at full scale during reactor/o2 sabotage and awards impostor win on critical timeout', async () => {
    const { CRITICAL_SABOTAGE_MS } = await import('../game/rules');
    const { getSabotageStation, STATION_MAP } = await import('../game/map');

    const testRoster: LobbyPlayer[] = [
      { id: 'p1', name: 'Alpha', color: '#f06b55', ready: true, host: true },
      { id: 'p2', name: 'Beta', color: '#4cc9a5', ready: true, host: false },
      { id: 'p3', name: 'Gamma', color: '#55b9e8', ready: true, host: false },
      { id: 'p4', name: 'Delta', color: '#f3bd55', ready: true, host: false },
    ];
    const sent: Array<{ target?: string; message: import('./protocol').ServerMessage }> = [];
    const host = new GameHost(
      'p1',
      () => testRoster,
      (message, target) => sent.push({ target, message }),
      () => DEFAULT_SETTINGS,
    );
    host.start(1000, { p1: 'impostor', p2: 'crew', p3: 'crew', p4: 'crew' });

    sent.length = 0;
    host.receive('p1', { type: 'action', action: 'sabotage', target: 'reactor' }, 2000);
    const crewSnap = [...sent].reverse().find((e) => e.target === 'p2' && e.message.type === 'snapshot');
    expect(crewSnap?.message.type === 'snapshot').toBe(true);
    if (crewSnap?.message.type === 'snapshot') {
      expect(crewSnap.message.sabotageActive).toBe(true);
      expect(crewSnap.message.sabotageKind).toBe('reactor');
      expect(crewSnap.message.sabotageEndsAt).toBe(2000 + CRITICAL_SABOTAGE_MS);
      expect(crewSnap.message.visionScale).toBe(1);
    }

    // Resolving at Reactor station cancels critical meltdown
    const st = host.getState()!;
    const reactorStation = getSabotageStation(STATION_MAP, 'reactor');
    st.players.p2!.position = {
      x: reactorStation.x * STATION_MAP.tileSize,
      y: reactorStation.y * STATION_MAP.tileSize,
    };
    host.receive('p2', { type: 'action', action: 'restore' }, 4000);
    expect(st.sabotageActive).toBe(false);

    // Trigger O2 after cooldown and let it expire on tick
    host.receive('p1', { type: 'action', action: 'sabotage', target: 'o2' }, 30_000);
    expect(st.sabotageActive).toBe(true);
    host.tick(30_000 + CRITICAL_SABOTAGE_MS + 10);
    host.stop();
    expect(st.phase).toBe('ended');
    expect(st.winner).toBe('impostor');
  });

  it('persists CareerStats across matches in local storage', () => {
    const backing = new Map<string, string>();
    const storage: StorageLike = {
      getItem: (key) => backing.get(key) ?? null,
      setItem: (key, value) => backing.set(key, value),
    };
    expect(loadCareerStats(storage)).toEqual({
      matchesPlayed: 0,
      crewWins: 0,
      impostorWins: 0,
      tasksCompleted: 0,
      gamesSurvived: 0,
    });
    recordCareerMatch({ didWin: true, role: 'crew', tasksCompleted: 4, survived: true }, storage);
    const updated = recordCareerMatch(
      { didWin: true, role: 'impostor', tasksCompleted: 0, survived: true },
      storage,
    );
    expect(updated).toEqual({
      matchesPlayed: 2,
      crewWins: 1,
      impostorWins: 1,
      tasksCompleted: 4,
      gamesSurvived: 2,
    });
    expect(loadCareerStats(storage)).toEqual(updated);
  });
});



