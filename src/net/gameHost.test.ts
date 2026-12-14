import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../game/defaults';
import type { GameSettings } from '../game/types';
import { GameHost } from './gameHost';
import type { LobbyPlayer, ServerMessage } from './protocol';

describe('GameHost lobby map switching', () => {
  it('updates lobby snapshots when host changes map and launches on selected map', () => {
    let settings: GameSettings = { ...DEFAULT_SETTINGS, mapId: 'skeld' };
    const roster: LobbyPlayer[] = [
      { id: 'host', name: 'Host', color: '#ef4444', ready: true, host: true },
      { id: 'p2', name: 'Two', color: '#3b82f6', ready: true, host: false },
      { id: 'p3', name: 'Three', color: '#22c55e', ready: true, host: false },
      { id: 'p4', name: 'Four', color: '#eab308', ready: true, host: false },
    ];
    const hostSnapshots: Array<Extract<ServerMessage, { type: 'snapshot' }>> = [];
    const peerSnapshots: Array<Extract<ServerMessage, { type: 'snapshot' }>> = [];

    const sim = new GameHost(
      'host',
      () => roster,
      (message) => {
        if (message.type === 'snapshot') peerSnapshots.push(message);
      },
      () => settings,
    );
    sim.onSnapshot((message) => {
      if (message.type === 'snapshot') hostSnapshots.push(message);
    });

    try {
      sim.enterLobby(1_000);
      expect(hostSnapshots.at(-1)?.phase).toBe('lobby');
      expect(hostSnapshots.at(-1)?.mapId).toBe('skeld');

      settings = { ...settings, mapId: 'polus' };
      sim.syncLobbyRoster(roster, 1_100);
      expect(hostSnapshots.at(-1)?.phase).toBe('lobby');
      expect(hostSnapshots.at(-1)?.mapId).toBe('polus');
      expect(peerSnapshots.at(-1)?.mapId).toBe('polus');

      settings = { ...settings, mapId: 'airship' };
      sim.syncLobbyRoster(roster, 1_200);
      expect(sim.start(1_300)).toBe(true);
      expect(sim.getState()?.phase).toBe('playing');
      expect(sim.getState()?.mapId).toBe('airship');
      expect(hostSnapshots.at(-1)?.mapId).toBe('airship');
    } finally {
      sim.stop();
    }
  });
});
