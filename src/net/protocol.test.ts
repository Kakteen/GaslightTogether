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
  loadSavedColor,
  loadSavedName,
  PLAYER_COLOR_STORAGE_KEY,
  PLAYER_NAME_STORAGE_KEY,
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
        sabotageActive: false,
        ventId: 'vent-reactor-north',
        ventTimeLeftMs: 14_500,
        meeting: null,
        winner: null,
        message: 'Inside vents',
      }),
    ).toBe(true);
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
});
