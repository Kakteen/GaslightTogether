<script lang="ts">
  import { onMount } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { setRelayConnectivity } from 'trystero';
  import { connectLobby, createRoomCode, type LobbyConnection, type PeerData } from '../net/lobby';
  import { CLIENT_VERSION } from '../net/config';
  import { applyHostPromotion, electFallbackHost, pickRandomNextHost } from '../net/hostMigration';
  import {
    isClientMessage,
    isServerMessage,
    type LobbyPlayer,
    type ServerMessage,
  } from '../net/protocol';
  import { GameHost } from '../net/gameHost';
  import GameCanvas from '../render/GameCanvas.svelte';
  import TaskPanel from './TaskPanel.svelte';
  import MinimapModal from './MinimapModal.svelte';
  import SettingsModal from './SettingsModal.svelte';
  import TouchJoystick from './TouchJoystick.svelte';
  import {
    nearEmergencyButton,
    nearPowerSwitch,
  } from '../game/rules';
  import { roomNameById, STATION_MAP, type TaskPoint, type VentPoint } from '../game/map';
  import { DEFAULT_SETTINGS, PLAYER_COLORS } from '../game/defaults';
  import { createDemoBots, DemoBotController } from '../game/demoBots';
  import type { ChatChannel, GameSettings, GameState, Role } from '../game/types';
  import { attachDiscovery, type PublicListing } from '../net/discovery';
  import { getSoundVolume, playUiTone, setSoundMuted, setSoundVolume } from './sound';
  import {
    applyThemeToDocument,
    loadPreferences,
    savePreferences,
    THEMES,
    type AppPreferences,
  } from './themes';

  interface ChatLine {
    id: string;
    name: string;
    color: string;
    text: string;
    at: number;
    channel: ChatChannel;
  }

  let name = $state(localStorage.getItem('gaslighttogether-name') ?? 'Pilot');
  let codeInput = $state(location.hash.match(/join\/([A-Z0-9]{5})/i)?.[1] ?? '');
  let code = $state('');
  let color = $state(PLAYER_COLORS[0]!);
  let connection = $state<LobbyConnection | null>(null);
  let players = $state<LobbyPlayer[]>([]);
  let status = $state('Ready to connect');
  let isHost = $state(false);
  let me = $state('');
  let chat = $state<ChatLine[]>([]);
  let chatDraft = $state('');
  let gameSnapshot = $state<Extract<ServerMessage, { type: 'snapshot' }> | null>(null);
  let ownRole = $state<'crew' | 'impostor' | null>(null);
  let allies = $state<string[]>([]);
  let simulation: GameHost | null = null;
  let inputSequence = 0;
  let assignedTasks = $state<string[]>([]);
  let taskOpen = $state<TaskPoint | null>(null);
  let minimapOpen = $state(false);
  let settingsOpen = $state(false);
  let localCompleted = $state<string[]>([]);
  let hostPeerId = '';
  let gameSettings = $state<GameSettings>({ ...DEFAULT_SETTINGS });
  let privateRoom = $state(false);
  let heartbeat: number | undefined;
  let clockTimer: number | undefined;
  let exitTimer: number | undefined;
  let hostElectionTimer: number | undefined;
  let nowMs = $state(Date.now());
  let lastPong = Date.now();
  let lastLocalChat = 0;
  let lastRecovery = 0;
  let volume = $state(getSoundVolume());
  let prefs = $state<AppPreferences>(loadPreferences());
  let kickedPeers = $state<string[]>([]);
  let publicLobbies = $state<PublicListing[]>([]);
  let directory: ReturnType<typeof attachDiscovery> | null = null;
  let myVoteChoice = $state<string | null>(null);
  let demoMode = $state(false);
  let demoRoleChoice = $state<'random' | 'crew' | 'impostor'>('random');
  let demoBots: DemoBotController | null = null;
  let joystickActive = $state(false);
  const peerLastSeen = new SvelteMap<string, number>();
  const peerJoinedAt = new SvelteMap<string, number>();

  let lobbyChatEl: HTMLDivElement | undefined = $state();
  let meetingChatEl: HTMLDivElement | undefined = $state();
  let ghostChatEl: HTMLDivElement | undefined = $state();

  function isTypingInForm(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  function updatePrefs(next: AppPreferences) {
    prefs = next;
    savePreferences(next);
  }

  function updateVolume(nextVol: number) {
    volume = nextVol;
    setSoundVolume(nextVol);
  }

  onMount(() => {
    applyThemeToDocument(prefs);
    setSoundMuted(prefs.muted);
    directory = attachDiscovery((entries) => (publicLobbies = entries));
    clockTimer = window.setInterval(() => {
      nowMs = Date.now();
    }, 250);
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingInForm(event.target)) return;
      if (
        event.key.toLowerCase() === 'm' &&
        !settingsOpen &&
        gameSnapshot &&
        gameSnapshot.phase === 'playing'
      ) {
        minimapOpen = !minimapOpen;
        if (minimapOpen) move(0, 0);
      } else if (
        event.key.toLowerCase() === 'v' &&
        !settingsOpen &&
        gameSnapshot &&
        gameSnapshot.phase === 'playing' &&
        ownRole === 'impostor'
      ) {
        if (gameSnapshot.ventId) sendAction('exit-vent');
        else if (nearbyVent()) sendAction('enter-vent');
      } else if (event.key === 'Escape') {
        settingsOpen = false;
        minimapOpen = false;
        taskOpen = null;
      }
    };
    const handleUnload = () => {
      if (!connection || demoMode) return;
      if (isHost) {
        if (!transferHostBeforeLeave(connection)) {
          connection.send({
            type: 'host-left',
            detail: 'The host ended the mission. This room is closed.',
          });
        }
        directory?.announce(null);
      } else {
        connection.send({ type: 'leave' }, hostPeerId || undefined);
      }
      void connection.leave();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    const invitedCode = location.hash.match(/join\/([A-Z0-9]{5})/i)?.[1];
    if (invitedCode) void connect(false, invitedCode);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
      if (clockTimer !== undefined) window.clearInterval(clockTimer);
      if (heartbeat !== undefined) window.clearInterval(heartbeat);
      if (exitTimer !== undefined) window.clearTimeout(exitTimer);
      if (hostElectionTimer !== undefined) window.clearTimeout(hostElectionTimer);
      demoBots?.stop();
      simulation?.stop();
      void directory?.close();
    };
  });

  $effect(() => {
    applyThemeToDocument(prefs);
    setSoundMuted(prefs.muted);
  });

  $effect(() => {
    void chat.length;
    if (lobbyChatEl) lobbyChatEl.scrollTop = lobbyChatEl.scrollHeight;
    if (meetingChatEl) meetingChatEl.scrollTop = meetingChatEl.scrollHeight;
    if (ghostChatEl) ghostChatEl.scrollTop = ghostChatEl.scrollHeight;
  });

  function seedPeerTimestamps(roster: LobbyPlayer[]) {
    const now = Date.now();
    for (const player of roster) {
      if (player.id !== me) {
        peerJoinedAt.set(player.id, now);
        peerLastSeen.set(player.id, now);
      }
    }
  }

  function transferHostBeforeLeave(activeConnection: LobbyConnection): boolean {
    const activePeers = new Set(activeConnection.getPeerIds());
    const nextHost = pickRandomNextHost(players, me, activePeers);
    if (!nextHost) return false;
    const updatedRoster = applyHostPromotion(players, me, nextHost.id);
    const activeGameState = simulation?.getState() ?? null;
    activeConnection.send(
      {
        type: 'host-transfer',
        oldHostId: me,
        newHostId: nextHost.id,
        players: updatedRoster as unknown as import('trystero').JsonValue,
        settings: gameSettings as unknown as import('trystero').JsonValue,
        privateRoom,
        gameState: activeGameState as unknown as import('trystero').JsonValue,
      } as unknown as PeerData,
      nextHost.id,
    );
    activeConnection.send({
      type: 'host-migrated',
      oldHostId: me,
      newHostId: nextHost.id,
      newHostName: nextHost.name,
    });
    return true;
  }

  function assumeHostRole(
    departedHostId: string,
    roster: LobbyPlayer[],
    nextSettings?: GameSettings,
    nextPrivate?: boolean,
    restoredGame?: GameState | null,
  ) {
    if (hostElectionTimer !== undefined) {
      window.clearTimeout(hostElectionTimer);
      hostElectionTimer = undefined;
    }
    isHost = true;
    hostPeerId = me;
    players = applyHostPromotion(roster, departedHostId, me);
    if (nextSettings) gameSettings = nextSettings;
    if (typeof nextPrivate === 'boolean') privateRoom = nextPrivate;
    peerLastSeen.delete(departedHostId);
    peerJoinedAt.delete(departedHostId);
    seedPeerTimestamps(players);
    simulation = createHostSimulation(me);
    if (restoredGame) {
      simulation.resumeFromState(restoredGame, departedHostId, name);
      status = 'Previous host left — you are now the host';
    } else {
      if (gameSnapshot) clearMatchUi();
      status = 'Previous host left — you are now the host';
    }
    sync();
  }

  function removeDisconnectedPeer(peerId: string) {
    if (!isHost || peerId === me) return;
    const existed = players.some((player) => player.id === peerId);
    peerLastSeen.delete(peerId);
    peerJoinedAt.delete(peerId);
    simulation?.removePlayer(peerId);
    if (existed) {
      players = players.filter((player) => player.id !== peerId);
      status = 'A crewmate left the room';
      sync();
    }
  }

  function apply(message: PeerData, sender: string) {
    if (isHost && kickedPeers.includes(sender)) return;
    const selfMessage = sender === (connection?.id ?? me);
    if (!selfMessage && (isHost ? !isClientMessage(message) : !isServerMessage(message))) return;
    if (isHost && sender && sender !== me) {
      const now = Date.now();
      peerLastSeen.set(sender, now);
      if (!peerJoinedAt.has(sender)) peerJoinedAt.set(sender, now);
    }
    if (message.type === 'ping' && !isHost) {
      connection?.send({ type: 'pong', sentAt: Number(message.sentAt) }, sender);
      return;
    }
    if (message.type === 'pong') {
      lastPong = Date.now();
      return;
    }
    if (isHost && message.type === 'leave') {
      removeDisconnectedPeer(sender);
      return;
    }
    if (
      isHost &&
      sender !== (connection?.id ?? me) &&
      message.type !== 'hello' &&
      message.type !== 'color'
    ) {
      simulation?.receive(sender, message);
    }
    if (isHost && message.type === 'ready') sync();
    if (isHost && message.type === 'color') {
      assignPlayerColor(sender, String(message.color));
      return;
    }
    if (message.type === 'hello') {
      if (simulation?.getState()) {
        connection?.send(
          { type: 'error', reason: 'started', detail: 'The mission has already launched.' },
          sender,
        );
        return;
      }
      if (message.version !== CLIENT_VERSION) {
        connection?.send(
          { type: 'error', reason: 'version', detail: 'Version mismatch. Refresh to update.' },
          sender,
        );
        return;
      }
      if (players.length >= gameSettings.maxPlayers) {
        connection?.send({ type: 'error', reason: 'full', detail: 'This room is full.' }, sender);
        return;
      }
      if (!players.some((p) => p.id === sender)) {
        const now = Date.now();
        peerLastSeen.set(sender, now);
        peerJoinedAt.set(sender, now);
        const requested = String(message.color);
        const requestedAvailable =
          PLAYER_COLORS.includes(requested) && !players.some((player) => player.color === requested);
        const chosenColor = requestedAvailable
          ? requested
          : (PLAYER_COLORS.find((swatch) => !players.some((player) => player.color === swatch)) ??
            PLAYER_COLORS[players.length % PLAYER_COLORS.length]!);
        players = [
          ...players,
          {
            id: sender,
            name: String(message.name).trim().slice(0, 18) || 'Pilot',
            color: chosenColor,
            ready: false,
            host: false,
          },
        ];
      }
      sync();
    } else if (message.type === 'lobby' && !isHost && Array.isArray(message.players)) {
      if (hostElectionTimer !== undefined) {
        window.clearTimeout(hostElectionTimer);
        hostElectionTimer = undefined;
      }
      const previousHost = hostPeerId;
      players = message.players as unknown as LobbyPlayer[];
      hostPeerId = String(message.hostId);
      if (previousHost && hostPeerId && previousHost !== hostPeerId) {
        const elected = players.find((player) => player.id === hostPeerId);
        if (elected) status = `${elected.name} is now the host`;
      }
      const mine = players.find((player) => player.id === me);
      if (mine) color = mine.color;
      if (message.settings && typeof message.settings === 'object') {
        gameSettings = message.settings as unknown as GameSettings;
      }
      if (gameSnapshot?.phase === 'ended') {
        clearMatchUi();
      }
    } else if (message.type === 'welcome') {
      me = String(message.id);
    } else if (message.type === 'error') {
      status = String(message.detail);
      if (message.reason === 'kicked') {
        void connection?.leave();
        connection = null;
        players = [];
        code = '';
        isHost = false;
        chat = [];
        clearMatchUi();
        location.hash = '';
      }
    } else if (message.type === 'chat') {
      const entry: ChatLine = {
        id: String(message.id),
        name: String(message.name),
        color: String(message.color ?? '#c3ef79'),
        text: String(message.text),
        at: Number(message.at ?? Date.now()),
        channel: message.channel === 'ghost' ? 'ghost' : 'crew',
      };
      chat = [...chat.slice(-60), entry];
    } else if (message.type === 'role') {
      ownRole = message.role as 'crew' | 'impostor';
      allies = Array.isArray(message.allies) ? (message.allies as string[]) : [];
      assignedTasks = Array.isArray(message.tasks) ? (message.tasks as string[]) : [];
    } else if (message.type === 'snapshot') {
      const next = message as unknown as Extract<ServerMessage, { type: 'snapshot' }>;
      gameSnapshot = next;
      localCompleted = next.ownCompletedTasks;
      if (next.phase !== 'playing') {
        taskOpen = null;
        minimapOpen = false;
      }
      if (!next.meeting || next.meeting.phase === 'discussion') {
        myVoteChoice = null;
      }
    } else if (message.type === 'host-transfer' && !isHost) {
      if (String(message.newHostId) !== me) return;
      assumeHostRole(
        String(message.oldHostId),
        message.players as unknown as LobbyPlayer[],
        message.settings as unknown as GameSettings,
        Boolean(message.privateRoom),
        (message.gameState as unknown as GameState | null | undefined) ?? null,
      );
    } else if (message.type === 'host-migrated' && !isHost) {
      if (hostElectionTimer !== undefined) {
        window.clearTimeout(hostElectionTimer);
        hostElectionTimer = undefined;
      }
      const oldId = String(message.oldHostId);
      const nextId = String(message.newHostId);
      const nextName = String(message.newHostName);
      players = applyHostPromotion(players, oldId, nextId);
      hostPeerId = nextId;
      if (nextId !== me) {
        status = `${nextName} is now the host`;
      }
    } else if (message.type === 'host-left') {
      status = String(message.detail);
      void connection?.leave();
      connection = null;
      players = [];
      code = '';
      hostPeerId = '';
      isHost = false;
      chat = [];
      clearMatchUi();
      location.hash = '';
    }
  }

  function clearMatchUi() {
    gameSnapshot = null;
    ownRole = null;
    allies = [];
    assignedTasks = [];
    localCompleted = [];
    taskOpen = null;
    minimapOpen = false;
    myVoteChoice = null;
  }

  function assignPlayerColor(playerId: string, swatch: string) {
    if (!isHost || simulation?.getState()) return;
    if (!PLAYER_COLORS.includes(swatch)) return;
    const takenByOther = players.some((player) => player.id !== playerId && player.color === swatch);
    if (takenByOther) return;
    players = players.map((player) =>
      player.id === playerId ? { ...player, color: swatch } : player,
    );
    if (playerId === me) color = swatch;
    sync();
  }

  function chooseColor(swatch: string) {
    if (!connection && !demoMode) return;
    const takenByOther = players.some((player) => player.id !== me && player.color === swatch);
    if (takenByOther) {
      status = 'That suit color is already claimed by another crewmate.';
      return;
    }
    playUiTone(620);
    if (isHost) {
      assignPlayerColor(me, swatch);
    } else {
      connection?.send({ type: 'color', color: swatch }, hostPeerId || undefined);
    }
  }

  function createHostSimulation(hostId: string): GameHost {
    const hostSim = new GameHost(
      hostId,
      () => players,
      (message, target) => connection?.send(message as unknown as PeerData, target),
      () => gameSettings,
    );
    hostSim.onSnapshot((message) => apply(message as unknown as PeerData, hostId));
    hostSim.onRole((message) => apply(message as unknown as PeerData, hostId));
    return hostSim;
  }

  function startDemoLobby() {
    if (connection) {
      void connection.leave();
      connection = null;
    }
    if (heartbeat !== undefined) window.clearInterval(heartbeat);
    heartbeat = undefined;
    simulation?.stop();
    demoBots?.stop();
    demoBots = null;
    name = name.trim().slice(0, 18) || 'Pilot';
    localStorage.setItem('gaslighttogether-name', name);
    demoMode = true;
    isHost = true;
    code = 'DEMO1';
    me = 'demo-human';
    hostPeerId = 'demo-human';
    chat = [];
    kickedPeers = [];
    peerLastSeen.clear();
    peerJoinedAt.clear();
    clearMatchUi();
    players = [
      { id: 'demo-human', name, color, ready: true, host: true },
      ...createDemoBots(color, 4),
    ];
    simulation = createHostSimulation('demo-human');
    directory?.announce(null);
    location.hash = '';
    status = 'Solo Demo ready — test suit colors, lobby chat, or launch match';
  }

  function startGame() {
    if ((!connection && !demoMode) || !isHost) return;
    simulation ??= createHostSimulation(me);
    let forcedRoles: Record<string, Role> | undefined;
    if (demoMode && demoRoleChoice !== 'random') {
      const botIds = players.filter((p) => p.id !== me).map((p) => p.id);
      if (demoRoleChoice === 'impostor') {
        forcedRoles = Object.fromEntries([
          [me, 'impostor' as Role],
          ...botIds.map((id) => [id, 'crew' as Role]),
        ]);
      } else {
        forcedRoles = Object.fromEntries([
          [me, 'crew' as Role],
          ...botIds.map((id, index) => [id, index === 0 ? ('impostor' as Role) : ('crew' as Role)]),
        ]);
      }
    }
    if (simulation.start(Date.now(), forcedRoles)) {
      if (demoMode) {
        demoBots = new DemoBotController(simulation, me);
        demoBots.start();
      }
      status = demoMode ? 'Solo Demo launched' : 'Mission launched';
      announceRoom();
    } else {
      status = 'At least four crew are needed to launch.';
    }
  }

  function returnToLobby() {
    demoBots?.stop();
    demoBots = null;
    if (!isHost || !simulation) {
      exitRoom();
      return;
    }
    simulation.reset();
    clearMatchUi();
    players = players.map((player) => ({
      ...player,
      ready: player.host || demoMode ? true : false,
    }));
    sync();
  }

  function move(dx: number, dy: number) {
    const command = { type: 'input', dx, dy, seq: ++inputSequence } as const;
    if (!connection && !demoMode) return;
    if (isHost) simulation?.receive(me, command as unknown as PeerData);
    else connection?.send(command, hostPeerId || undefined);
  }

  function sendAction(action: string, extra: Record<string, unknown> = {}) {
    if (!connection && !demoMode) return;
    playUiTone(action === 'kill' || action === 'sabotage' ? 180 : 560);
    if (isHost && action === 'kick' && typeof extra.target === 'string') {
      const target = extra.target;
      kickedPeers = [...kickedPeers, target];
      peerLastSeen.delete(target);
      peerJoinedAt.delete(target);
      connection?.send(
        { type: 'error', reason: 'kicked', detail: 'The host removed you from this room.' },
        target,
      );
      players = players.filter((player) => player.id !== target);
      simulation?.removePlayer(target);
      sync();
      return;
    }
    const message = { type: 'action', action, ...extra } as unknown as PeerData;
    if (isHost) simulation?.receive(me, message);
    else connection?.send(message, hostPeerId || undefined);
  }

  function castBallot(vote: string) {
    if (!gameSnapshot?.meeting || gameSnapshot.meeting.phase !== 'voting') return;
    if (gameSnapshot.meeting.votedIds.includes(gameSnapshot.selfId)) return;
    myVoteChoice = vote;
    sendAction('vote', { vote });
  }

  function toggleReady() {
    if (!connection || isHost) return;
    const current = players.find((player) => player.id === me)?.ready ?? false;
    connection.send({ type: 'ready', ready: !current }, hostPeerId || undefined);
    status = !current ? 'Marked ready' : 'Marked standing by';
  }

  function myPlayer() {
    return gameSnapshot?.players.find((player) => player.id === gameSnapshot?.selfId) ?? null;
  }

  function distanceTo(x: number, y: number) {
    const position = myPlayer();
    const tile = STATION_MAP.tileSize;
    return position ? Math.hypot(position.x - x * tile, position.y - y * tile) : Infinity;
  }

  function nearbyTask() {
    return (
      STATION_MAP.tasks.find(
        (task) =>
          assignedTasks.includes(task.id) &&
          !localCompleted.includes(task.id) &&
          distanceTo(task.x, task.y) <= 62,
      ) ?? null
    );
  }

  function nearestTarget() {
    const self = myPlayer();
    if (!self || !self.alive || !gameSnapshot) return null;
    return (
      gameSnapshot.players
        .filter((player) => player.id !== self.id && player.alive && !allies.includes(player.id))
        .map((player) => ({ player, distance: Math.hypot(player.x - self.x, player.y - self.y) }))
        .filter(({ distance }) => distance <= 52)
        .sort((a, b) => a.distance - b.distance)[0]?.player ?? null
    );
  }

  function nearbyBody() {
    const self = myPlayer();
    if (!self || !self.alive || !gameSnapshot) return null;
    return (
      gameSnapshot.bodies
        .map((body) => ({ body, distance: Math.hypot(body.x - self.x, body.y - self.y) }))
        .filter(({ distance }) => distance <= 64)
        .sort((a, b) => a.distance - b.distance)[0]?.body ?? null
    );
  }

  function nearbyVent(): VentPoint | null {
    const self = myPlayer();
    if (!self || !self.alive) return null;
    return (
      STATION_MAP.vents
        .filter((vent) => distanceTo(vent.x, vent.y) <= 48)
        .sort((a, b) => distanceTo(a.x, a.y) - distanceTo(b.x, b.y))[0] ?? null
    );
  }

  function activeVent(): VentPoint | null {
    const id = gameSnapshot?.ventId;
    if (!id) return null;
    return STATION_MAP.vents.find((candidate) => candidate.id === id) ?? null;
  }

  function linkedVentsFor(vent: VentPoint): VentPoint[] {
    return vent.links
      .map((id) => STATION_MAP.vents.find((candidate) => candidate.id === id))
      .filter((candidate): candidate is VentPoint => Boolean(candidate));
  }

  function ventDirectionStyle(from: VentPoint, to: VentPoint): string {
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    const deg = ((angle * 180) / Math.PI).toFixed(1);
    return `--cos:${Math.cos(angle).toFixed(4)};--sin:${Math.sin(angle).toFixed(4)};--deg:${deg}deg;`;
  }

  function atEmergencyTable(): boolean {
    const self = myPlayer();
    return Boolean(self && self.alive && nearEmergencyButton({ x: self.x, y: self.y }));
  }

  function atPowerPanel(): boolean {
    const self = myPlayer();
    return Boolean(self && self.alive && nearPowerSwitch({ x: self.x, y: self.y }));
  }

  function sync() {
    if (!connection || demoMode) return;
    connection.send({
      type: 'lobby',
      players: players as unknown as import('trystero').JsonValue,
      hostId: connection.id,
      code,
      settings: gameSettings as unknown as import('trystero').JsonValue,
      private: privateRoom,
    } as unknown as PeerData);
    announceRoom();
  }

  function announceRoom() {
    directory?.announce(
      connection && isHost && !privateRoom && !demoMode
        ? {
            code,
            name: `${name}'s crew`,
            players: players.length,
            maxPlayers: gameSettings.maxPlayers,
            inGame: Boolean(simulation?.getState()),
          }
        : null,
    );
  }

  async function connect(host: boolean, requested?: string) {
    demoBots?.stop();
    demoBots = null;
    demoMode = false;
    if (hostElectionTimer !== undefined) {
      window.clearTimeout(hostElectionTimer);
      hostElectionTimer = undefined;
    }
    if (connection) await connection.leave();
    name = name.trim().slice(0, 18) || 'Pilot';
    localStorage.setItem('gaslighttogether-name', name);
    const roomCode = requested?.toUpperCase() ?? createRoomCode();
    status = 'Connecting to public signaling relays…';
    try {
      connection = await connectLobby(roomCode);
      code = roomCode;
      me = connection.id;
      hostPeerId = host ? connection.id : '';
      isHost = host;
      chat = [];
      kickedPeers = [];
      peerLastSeen.clear();
      peerJoinedAt.clear();
      lastPong = Date.now();
      players = [{ id: connection.id, name, color, ready: host, host }];
      simulation = host ? createHostSimulation(connection.id) : null;
      connection.onMessage(apply);
      connection.onPeerJoin((peer) => {
        status = 'Player connected';
        if (isHost) {
          const now = Date.now();
          peerLastSeen.set(peer, now);
          peerJoinedAt.set(peer, now);
          sync();
        } else {
          connection?.send({ type: 'hello', version: CLIENT_VERSION, name, color }, peer);
        }
      });
      connection.onPeerLeave((peer) => {
        if (isHost) {
          removeDisconnectedPeer(peer);
        } else if (peer === hostPeerId) {
          const departedHostId = peer;
          if (hostElectionTimer !== undefined) window.clearTimeout(hostElectionTimer);
          hostElectionTimer = window.setTimeout(() => {
            hostElectionTimer = undefined;
            if (!connection || demoMode || isHost || hostPeerId !== departedHostId) return;
            const livePeers = new Set(connection.getPeerIds());
            const liveRoster = players.filter(
              (player) => player.id === me || livePeers.has(player.id),
            );
            const nextHost = electFallbackHost(
              liveRoster.length > 0 ? liveRoster : players,
              departedHostId,
              code,
            );
            if (!nextHost) {
              status = 'Host left. This mission has ended.';
              void connection.leave();
              connection = null;
              players = [];
              code = '';
              hostPeerId = '';
              isHost = false;
              chat = [];
              clearMatchUi();
              location.hash = '';
              return;
            }
            players = applyHostPromotion(players, departedHostId, nextHost.id);
            hostPeerId = nextHost.id;
            if (nextHost.id === me) {
              assumeHostRole(departedHostId, players);
            } else {
              if (gameSnapshot && gameSnapshot.phase !== 'ended') {
                clearMatchUi();
              }
              status = `Host disconnected — ${nextHost.name} is now the host`;
            }
          }, 350);
        }
      });
      connection.onError((detail) => {
        status = `Network issue: ${detail}`;
      });
      if (heartbeat !== undefined) window.clearInterval(heartbeat);
      heartbeat = window.setInterval(() => {
        if (!connection || demoMode) return;
        const now = Date.now();
        if (!isHost && now - lastPong > 18_000) {
          status = 'Connection delayed; retrying public relay signaling…';
          if (now - lastRecovery > 20_000) {
            lastRecovery = now;
            setRelayConnectivity('online');
          }
        }
        if (isHost) {
          const activePeers = new Set(connection.getPeerIds());
          const staleIds = players
            .filter((player) => player.id !== me)
            .filter((player) => {
              const joinedAt = peerJoinedAt.get(player.id) ?? now;
              const lastSeen = peerLastSeen.get(player.id) ?? joinedAt;
              if (now - joinedAt < 6_000) return false;
              return !activePeers.has(player.id) || now - lastSeen > 12_000;
            })
            .map((player) => player.id);
          for (const staleId of staleIds) {
            removeDisconnectedPeer(staleId);
          }
        }
        connection.send({ type: 'ping', sentAt: now });
      }, 3_000);
      if (!host) connection.send({ type: 'hello', version: CLIENT_VERSION, name, color });
      location.hash = `join/${roomCode}`;
      status = host ? 'Room open — invite your crew' : 'Connected — waiting for lobby state';
      announceRoom();
    } catch (error) {
      status =
        error instanceof Error
          ? `Connection failed: ${error.message}`
          : 'Connection failed. Check your network.';
    }
  }

  function sendChat(event: SubmitEvent) {
    event.preventDefault();
    const text = chatDraft.trim().slice(0, 240);
    if (!text || (!connection && !demoMode)) return;
    if (Date.now() - lastLocalChat < 450) return;
    lastLocalChat = Date.now();
    if (isHost) {
      simulation?.receive(me, { type: 'chat', name, text });
    } else {
      connection?.send({ type: 'chat', name, text }, hostPeerId || undefined);
    }
    chatDraft = '';
  }

  function copyInvite() {
    void navigator.clipboard.writeText(`${location.origin}${location.pathname}#/join/${code}`);
    status = 'Invite link copied';
  }

  function exitRoom() {
    const activeConnection = connection;
    const wasHost = isHost;
    const targetHost = hostPeerId;
    const wasDemo = demoMode;

    demoBots?.stop();
    demoBots = null;
    demoMode = false;

    if (activeConnection && !wasDemo) {
      if (wasHost) {
        if (!transferHostBeforeLeave(activeConnection)) {
          activeConnection.send({
            type: 'host-left',
            detail: 'The host ended the mission. This room is closed.',
          });
        }
      } else {
        activeConnection.send({ type: 'leave' }, targetHost || undefined);
      }
    }

    simulation?.stop();
    simulation = null;
    if (heartbeat !== undefined) window.clearInterval(heartbeat);
    heartbeat = undefined;
    if (exitTimer !== undefined) window.clearTimeout(exitTimer);
    if (hostElectionTimer !== undefined) window.clearTimeout(hostElectionTimer);
    hostElectionTimer = undefined;

    connection = null;
    players = [];
    code = '';
    hostPeerId = '';
    isHost = false;
    chat = [];
    kickedPeers = [];
    peerLastSeen.clear();
    peerJoinedAt.clear();
    clearMatchUi();
    directory?.announce(null);
    location.hash = '';
    status = 'Ready to connect';

    if (activeConnection) {
      exitTimer = window.setTimeout(() => {
        void activeConnection.leave();
      }, 90);
    }
  }
</script>

<svelte:head>
  <title>{code ? `Crew ${code} · GaslightTogether` : 'GaslightTogether'}</title>
</svelte:head>

<main class="shell">
  <div class="starfield" aria-hidden="true"></div>
  {#if gameSnapshot}
    {@const selfActor = myPlayer()}
    {@const selfAlive = selfActor?.alive ?? true}
    {@const killSec = Math.ceil(gameSnapshot.killCooldownMs / 1000)}
    {@const sabotageSec = Math.ceil(gameSnapshot.sabotageCooldownMs / 1000)}
    {@const ventSec = Math.ceil((gameSnapshot.ventTimeLeftMs ?? 0) / 1000)}
    {@const currentInsideVent = ownRole === 'impostor' ? activeVent() : null}
    {@const nearVentGrate = ownRole === 'impostor' && !currentInsideVent ? nearbyVent() : null}
    {@const nearTaskStation = ownRole === 'crew' ? nearbyTask() : null}
    {@const nearKillTarget =
      selfAlive && ownRole === 'impostor' && !currentInsideVent ? nearestTarget() : null}
    {@const nearDeadBody = selfAlive && !currentInsideVent ? nearbyBody() : null}
    {@const canCallEmergency =
      selfAlive &&
      !currentInsideVent &&
      atEmergencyTable() &&
      !gameSnapshot.sabotageActive &&
      gameSnapshot.emergencyUsesLeft > 0}
    {@const canUsePowerSwitch =
      selfAlive && ownRole === 'crew' && gameSnapshot.sabotageActive && atPowerPanel()}
    {@const visibleMeetingChat = chat.filter((line) => !selfAlive || line.channel === 'crew')}
    {@const ghostChatLines = chat.filter((line) => line.channel === 'ghost')}

    <section class="game-screen">
      <header class="game-header">
        <div>
          <p class="eyebrow">THE SKELD · {code} · {gameSnapshot.roomName.toUpperCase()}</p>
          <h2>{gameSnapshot.phase === 'ended' ? 'Mission Complete' : gameSnapshot.roomName}</h2>
        </div>

        <div class="role-chip" class:impostor={ownRole === 'impostor'} class:ghost={!selfAlive}>
          {#if !selfAlive}
            GHOST · {ownRole === 'impostor' ? 'IMPOSTOR' : 'CREW'}
          {:else}
            {ownRole === 'impostor' ? 'IMPOSTOR' : 'CREWMATE'}
          {/if}
        </div>

        <button
          class="map-toggle"
          onclick={() => {
            minimapOpen = !minimapOpen;
            if (minimapOpen) move(0, 0);
          }}
        >
          {minimapOpen ? 'CLOSE MAP' : 'MAP (M)'}
        </button>

        <button
          class="icon-action"
          onclick={() => {
            settingsOpen = true;
            move(0, 0);
          }}
        >
          SETTINGS
        </button>

        <div class="task-readout">
          <span>SHARED TASKS</span>
          <strong>{gameSnapshot.tasksDone} / {gameSnapshot.tasksTotal}</strong>
          <div class="progress">
            <i
              style={`--progress:${gameSnapshot.tasksTotal ? (gameSnapshot.tasksDone / gameSnapshot.tasksTotal) * 100 : 0}%`}
            ></i>
          </div>
        </div>
      </header>

      <div class="game-layout">
        <div class="game-board">
          <GameCanvas
            snapshot={{
              players: gameSnapshot.players,
              bodies: gameSnapshot.bodies,
              selfId: gameSnapshot.selfId,
              vision: gameSnapshot.vision,
              visionScale: gameSnapshot.visionScale,
              speed: gameSnapshot.speed,
              input: { x: gameSnapshot.input.x, y: gameSnapshot.input.y },
              phase: gameSnapshot.phase,
              assignedTasks,
              completedTasks: localCompleted,
              allies,
              sabotageActive: gameSnapshot.sabotageActive,
              isImpostor: ownRole === 'impostor',
              ventId: gameSnapshot.ventId,
              ventTimeLeftMs: gameSnapshot.ventTimeLeftMs,
              inputDisabled: Boolean(taskOpen || minimapOpen || settingsOpen),
              joystickActive,
              theme: THEMES[prefs.theme],
              showRoomLabels: prefs.showRoomLabels,
              reducedMotion: prefs.reducedMotion,
              highContrastOutlines: prefs.highContrastOutlines,
            }}
            onMove={move}
          />

          {#if gameSnapshot.sabotageActive && gameSnapshot.phase === 'playing'}
            <div class="sabotage-banner">
              LIGHTS SABOTAGED · RESTORE POWER IN ELECTRICAL
            </div>
          {/if}

          <div class="map-label" class:with-joystick={prefs.touchPadMode === 'always'}>
            WASD / ARROWS · M MAP · V VENT
          </div>

          {#if gameSnapshot.phase === 'playing' && prefs.touchPadMode !== 'off'}
            <TouchJoystick
              alwaysVisible={prefs.touchPadMode === 'always'}
              disabled={Boolean(currentInsideVent || taskOpen || minimapOpen || settingsOpen)}
              onMove={move}
              onActiveChange={(active) => (joystickActive = active)}
            />
          {/if}

          {#if gameSnapshot.phase === 'playing' && currentInsideVent}
            <div class="vent-status-pill">
              <span>IN {roomNameById(STATION_MAP, currentInsideVent.room).toUpperCase()} VENT</span>
              <strong class:urgent={ventSec <= 5}>{ventSec}s LEFT</strong>
            </div>
            <div class="vent-radial-ring" aria-label="Linked vent directions">
              {#each linkedVentsFor(currentInsideVent) as dest (dest.id)}
                <button
                  class="vent-arrow-btn"
                  style={ventDirectionStyle(currentInsideVent, dest)}
                  title={`Travel to ${roomNameById(STATION_MAP, dest.room)}`}
                  onclick={() => {
                    playUiTone(480);
                    sendAction('vent', { target: dest.id });
                  }}
                >
                  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <path d="M5 10h9V6l7 6-7 6v-4H5z" />
                  </svg>
                  <span>{roomNameById(STATION_MAP, dest.room).toUpperCase()}</span>
                </button>
              {/each}
            </div>
          {/if}

          {#if gameSnapshot.phase === 'playing'}
            <div class="hud-actions-dock" aria-label="Player actions">
              {#if ownRole === 'crew'}
                <button
                  class="hud-btn use-btn"
                  class:is-ready={Boolean(nearTaskStation || canUsePowerSwitch)}
                  disabled={!nearTaskStation && !canUsePowerSwitch}
                  onclick={() => {
                    if (canUsePowerSwitch) sendAction('restore');
                    else if (nearTaskStation) {
                      move(0, 0);
                      taskOpen = nearTaskStation;
                    }
                  }}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                    <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4l-5.6 5.6a1.5 1.5 0 0 0 2.1 2.1l5.6-5.6a4 4 0 0 0 5.4-5.4l-2.3 2.3-2.1-2.1 2.3-2.3z" />
                  </svg>
                  <span>{canUsePowerSwitch ? 'FIX' : 'USE'}</span>
                </button>
              {/if}

              {#if selfAlive && ownRole === 'impostor'}
                {#if currentInsideVent}
                  <button
                    class="hud-btn vent-btn is-ready"
                    onclick={() => sendAction('exit-vent')}
                  >
                    <span class="hud-timer-badge" class:urgent={ventSec <= 5}>{ventSec}s</span>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                      <polyline points="16 17 21 12 16 7" />
                      <line x1="21" y1="12" x2="9" y2="12" />
                    </svg>
                    <span>EXIT</span>
                  </button>
                {:else}
                  <button
                    class="hud-btn vent-btn"
                    class:is-ready={Boolean(nearVentGrate)}
                    disabled={!nearVentGrate}
                    onclick={() => sendAction('enter-vent')}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                      <rect x="3" y="5" width="18" height="14" rx="2" />
                      <line x1="8" y1="8" x2="8" y2="16" />
                      <line x1="12" y1="8" x2="12" y2="16" />
                      <line x1="16" y1="8" x2="16" y2="16" />
                    </svg>
                    <span>VENT</span>
                  </button>
                {/if}

                {#if gameSettings.visionSabotage}
                  <button
                    class="hud-btn sabotage-btn"
                    class:is-ready={!gameSnapshot.sabotageActive && sabotageSec === 0}
                    disabled={gameSnapshot.sabotageActive || sabotageSec > 0}
                    onclick={() => sendAction('sabotage')}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                      <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                    </svg>
                    <span>SABO</span>
                    {#if sabotageSec > 0 && !gameSnapshot.sabotageActive}
                      <span class="hud-cooldown">{sabotageSec}</span>
                    {/if}
                  </button>
                {/if}

                <button
                  class="hud-btn kill-btn"
                  class:is-ready={killSec === 0 && Boolean(nearKillTarget)}
                  disabled={killSec > 0 || !nearKillTarget}
                  onclick={() => nearKillTarget && sendAction('kill', { target: nearKillTarget.id })}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                    <circle cx="12" cy="12" r="8" />
                    <line x1="12" y1="2" x2="12" y2="6" />
                    <line x1="12" y1="18" x2="12" y2="22" />
                    <line x1="2" y1="12" x2="6" y2="12" />
                    <line x1="18" y1="12" x2="22" y2="12" />
                  </svg>
                  <span>KILL</span>
                  {#if killSec > 0}
                    <span class="hud-cooldown">{killSec}</span>
                  {/if}
                </button>
              {/if}

              {#if selfAlive}
                <button
                  class="hud-btn report-btn"
                  class:is-ready={Boolean(nearDeadBody)}
                  disabled={!nearDeadBody}
                  onclick={() => nearDeadBody && sendAction('report', { target: nearDeadBody.id })}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                    <path d="M3 11l18-5v12L3 13v-2z" />
                    <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
                  </svg>
                  <span>REPORT</span>
                </button>

                <button
                  class="hud-btn emergency-btn"
                  class:is-ready={canCallEmergency}
                  disabled={!canCallEmergency}
                  onclick={() => sendAction('emergency')}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                    <circle cx="12" cy="13" r="6" />
                    <line x1="12" y1="3" x2="12" y2="5" />
                    <line x1="5.5" y1="6.5" x2="7" y2="8" />
                    <line x1="18.5" y1="6.5" x2="17" y2="8" />
                  </svg>
                  <span>CALL</span>
                </button>
              {/if}
            </div>
          {/if}

          {#if gameSnapshot.phase === 'ended'}
            <div class="end-overlay">
              <p class="eyebrow">MISSION RESULT</p>
              <h3>{gameSnapshot.winner === 'crew' ? 'Station Secured' : 'Impostors Win'}</h3>
              <p>{gameSnapshot.message}</p>
              <div class="role-result-grid">
                {#each gameSnapshot.revealedRoles ?? [] as revealed (revealed.id)}
                  {@const member = players.find((player) => player.id === revealed.id)}
                  <div class="role-result" class:impostor-role={revealed.role === 'impostor'}>
                    <span class="avatar" style={`--player:${member?.color ?? '#667'}`}></span>
                    <span>{member?.name ?? revealed.id}</span>
                    <strong>{revealed.role.toUpperCase()}</strong>
                  </div>
                {/each}
              </div>
              <button class="secondary" onclick={returnToLobby}>
                {isHost ? 'BACK TO LOBBY' : 'LEAVE ROOM'}
              </button>
            </div>
          {/if}

          {#if gameSnapshot.meeting && gameSnapshot.phase !== 'ended'}
            {@const meetingInfo = gameSnapshot.meeting}
            {@const secondsLeft = Math.max(0, Math.ceil((meetingInfo.endsAt - nowMs) / 1000))}
            {@const hasVoted = meetingInfo.votedIds.includes(gameSnapshot.selfId)}
            {@const allVotes = meetingInfo.votes}

            <div class="meeting-overlay">
              <div class="meeting-head">
                <div>
                  <p class="eyebrow">
                    {meetingInfo.kind === 'body' ? 'BODY REPORTED' : 'EMERGENCY MEETING'} ·
                    {meetingInfo.reporterName.toUpperCase()}
                  </p>
                  <h3>
                    {#if meetingInfo.phase === 'discussion'}
                      Discussion
                    {:else if meetingInfo.phase === 'voting'}
                      Cast Your Vote
                    {:else}
                      Vote Results
                    {/if}
                  </h3>
                  <p class="meeting-subtitle">{gameSnapshot.message}</p>
                </div>
                <div class="meeting-timer">
                  {meetingInfo.phase.toUpperCase()} · {secondsLeft}s
                </div>
              </div>

              <div class="meeting-grid">
                <div class="meeting-ballots">
                  {#if meetingInfo.phase === 'reveal'}
                    <div class="reveal-banner">{gameSnapshot.message}</div>
                  {/if}
                  <div class="vote-list">
                    {#each meetingInfo.players as candidate (candidate.id)}
                      {@const voterList = allVotes
                        ? Object.entries(allVotes)
                            .filter(([, target]) => target === candidate.id)
                            .map(([voterId]) => meetingInfo.players.find((p) => p.id === voterId))
                            .filter(Boolean)
                        : []}
                      <button
                        class="vote-card"
                        class:my-vote={myVoteChoice === candidate.id}
                        class:dead-candidate={!candidate.alive}
                        disabled={meetingInfo.phase !== 'voting' ||
                          !selfAlive ||
                          !candidate.alive ||
                          hasVoted}
                        onclick={() => castBallot(candidate.id)}
                      >
                        <div class="vote-card-top">
                          <span class="avatar" style={`--player:${candidate.color}`}></span>
                          <strong
                            class:ally-impostor={ownRole === 'impostor' && allies.includes(candidate.id)}
                          >
                            {candidate.name}
                          </strong>
                          {#if !candidate.alive}
                            <span class="vote-status">OUT</span>
                          {:else if meetingInfo.votedIds.includes(candidate.id)}
                            <span class="vote-status">VOTED</span>
                          {/if}
                        </div>
                        {#if voterList.length > 0}
                          <div class="vote-pips" aria-label="Votes cast for candidate">
                            {#each voterList as voter (voter?.id)}
                              <span
                                class="vote-pip"
                                title={voter?.name}
                                style={`--pip-color:${voter?.color ?? '#999'}`}
                              ></span>
                            {/each}
                          </div>
                        {/if}
                      </button>
                    {/each}

                    {#if meetingInfo.phase !== 'discussion'}
                      {@const skipVoters = allVotes
                        ? Object.entries(allVotes)
                            .filter(([, target]) => target === 'skip')
                            .map(([voterId]) => meetingInfo.players.find((p) => p.id === voterId))
                            .filter(Boolean)
                        : []}
                      <button
                        class="vote-card skip-vote"
                        class:my-vote={myVoteChoice === 'skip'}
                        disabled={meetingInfo.phase !== 'voting' || !selfAlive || hasVoted}
                        onclick={() => castBallot('skip')}
                      >
                        <div class="vote-card-top">
                          <strong>SKIP VOTE</strong>
                          {#if hasVoted && myVoteChoice === 'skip'}
                            <span class="vote-status">LOCKED</span>
                          {/if}
                        </div>
                        {#if skipVoters.length > 0}
                          <div class="vote-pips" aria-label="Players who skipped">
                            {#each skipVoters as voter (voter?.id)}
                              <span
                                class="vote-pip"
                                title={voter?.name}
                                style={`--pip-color:${voter?.color ?? '#999'}`}
                              ></span>
                            {/each}
                          </div>
                        {/if}
                      </button>
                    {/if}
                  </div>
                </div>

                <div class="meeting-chat">
                  <div class="meeting-chat-head">
                    <span>{selfAlive ? 'MEETING CHAT' : 'MEETING + GHOST CHAT'}</span>
                    <span>{selfAlive ? 'ALIVE ONLY' : 'GHOST PRIVATE SEND'}</span>
                  </div>
                  <div class="meeting-chat-log" bind:this={meetingChatEl}>
                    {#each visibleMeetingChat as line, index (`${line.id}-${line.at}-${index}`)}
                      <div class="chat-entry" class:ghost-entry={line.channel === 'ghost'}>
                        <span class="chat-dot" style={`background:${line.color}`}></span>
                        <div class="chat-entry-body">
                          {#if line.channel === 'ghost'}<small>[GHOST]</small>{/if}
                          <b>{line.name}</b>
                          <span>{line.text}</span>
                        </div>
                      </div>
                    {:else}
                      <p class="muted">No messages yet. Share what you saw.</p>
                    {/each}
                  </div>
                  <form onsubmit={sendChat}>
                    <input
                      bind:value={chatDraft}
                      maxlength="240"
                      placeholder={selfAlive
                        ? 'Speak to the crew…'
                        : 'Ghost chat (hidden from alive crew)…'}
                    />
                    <button>SEND</button>
                  </form>
                </div>
              </div>
            </div>
          {/if}
        </div>

        <aside class="game-rail">
          <div class="objectives">
            <p class="eyebrow">{selfAlive ? 'CURRENT OBJECTIVE' : 'GHOST STATUS'}</p>
            <h3>{gameSnapshot.message}</h3>
            <p>
              {#if !selfAlive}
                You are eliminated. Complete remaining tasks and talk in Ghost Chat.
              {:else if ownRole === 'impostor'}
                Blend in, sabotage systems, use vents, and eliminate the crew.
              {:else}
                Finish your assigned station tasks and meet at the Cafeteria table to call meetings.
              {/if}
            </p>
          </div>

          {#if gameSnapshot.phase === 'playing'}
            {#if ownRole === 'crew' && nearTaskStation}
              <button
                class="action-button primary-action"
                onclick={() => {
                  move(0, 0);
                  taskOpen = nearTaskStation;
                }}
              >
                DO TASK · {nearTaskStation.name}
              </button>
            {/if}

            {#if selfAlive && ownRole === 'crew' && gameSnapshot.sabotageActive}
              <button
                class="action-button"
                disabled={!canUsePowerSwitch}
                onclick={() => sendAction('restore')}
              >
                {canUsePowerSwitch ? 'RESTORE POWER' : 'GO TO ELECTRICAL PANEL'}
              </button>
            {/if}

            {#if selfAlive && ownRole === 'impostor' && currentInsideVent}
              <button class="action-button primary-action" onclick={() => sendAction('exit-vent')}>
                EXIT VENT · {ventSec}s
              </button>
            {/if}
          {/if}

          {#if !selfAlive && gameSnapshot.phase === 'playing'}
            <div class="rail-chat">
              <div class="meeting-chat-head">
                <span>GHOST CHAT</span>
                <span>DEAD ONLY</span>
              </div>
              <div class="rail-chat-log" bind:this={ghostChatEl}>
                {#each ghostChatLines as line, index (`ghost-${line.id}-${line.at}-${index}`)}
                  <p><b style={`color:${line.color}`}>{line.name}:</b> {line.text}</p>
                {:else}
                  <p class="muted">No ghost messages yet.</p>
                {/each}
              </div>
              <form onsubmit={sendChat}>
                <input bind:value={chatDraft} maxlength="240" placeholder="Whisper as ghost…" />
                <button>↗</button>
              </form>
            </div>
          {/if}

          <button class="exit" onclick={exitRoom}>LEAVE MISSION ↗</button>
        </aside>
      </div>

      {#if taskOpen}
        <TaskPanel
          task={taskOpen}
          onClose={() => (taskOpen = null)}
          onComplete={(taskId) => sendAction('task', { taskId })}
        />
      {/if}

      {#if minimapOpen}
        <MinimapModal
          selfPos={selfActor ? { x: selfActor.x, y: selfActor.y } : null}
          selfColor={selfActor?.color ?? color}
          {assignedTasks}
          completedTasks={localCompleted}
          sabotageActive={gameSnapshot.sabotageActive}
          isImpostor={ownRole === 'impostor'}
          onClose={() => (minimapOpen = false)}
        />
      {/if}
    </section>
  {:else if !connection && !demoMode}
    <section class="home panel">
      <div class="home-top-row">
        <div class="brand-mark"><span></span><i></i></div>
        <button class="icon-action" onclick={() => (settingsOpen = true)}>SETTINGS & THEMES</button>
      </div>
      <p class="eyebrow">MULTIPLAYER SOCIAL DEDUCTION</p>
      <h1>GASLIGHT<br /><em>TOGETHER</em></h1>
      <p class="intro">
        Something is moving through the dark.<br />Keep The Skeld running. Trust your instincts.
      </p>

      <label class="field-label" for="pilot-name">CALLSIGN</label>
      <input id="pilot-name" maxlength="18" bind:value={name} placeholder="Enter a callsign" />

      <button class="primary" onclick={() => connect(true)}>CREATE ROOM <span>↗</span></button>
      <div class="join-row">
        <input
          bind:value={codeInput}
          maxlength="5"
          placeholder="ROOM CODE"
          aria-label="Room code"
          oninput={() => (codeInput = codeInput.toUpperCase())}
        />
        <button
          class="secondary"
          disabled={codeInput.trim().length !== 5}
          onclick={() => connect(false, codeInput)}
        >
          JOIN
        </button>
      </div>

      <div class="home-utility-row">
        <a
          class="lobby-back-link"
          href="https://kakteen.github.io/Kakteen-Lobby/"
          rel="noopener noreferrer"
        >
          ← KAKTEEN LOBBY
        </a>
        <button class="demo-chip-btn" onclick={startDemoLobby}>SOLO DEMO ↗</button>
      </div>

      <div class="public-browser">
        <div class="manifest-title">
          <span>PUBLIC ROOMS</span>
          <span>{publicLobbies.length} LIVE</span>
        </div>
        {#each publicLobbies as listing (listing.code)}
          <button
            class="public-room"
            onclick={() => connect(false, listing.code)}
            disabled={listing.inGame || listing.players >= listing.maxPlayers}
          >
            <span>
              <b>{listing.name}</b>
              <small>
                {listing.version === CLIENT_VERSION
                  ? listing.inGame
                    ? 'MISSION IN PROGRESS'
                    : 'OPEN CREW'
                  : 'VERSION MISMATCH'}
              </small>
            </span>
            <strong>{listing.players}/{listing.maxPlayers}</strong>
            <i>JOIN ↗</i>
          </button>
        {:else}
          <p class="muted">Listening for open rooms on public relays…</p>
        {/each}
      </div>
      <p class="status">● {status}</p>
      <p class="network-note">PEER-TO-PEER · SUIT COLOR SELECTED IN LOBBY</p>
    </section>
  {:else}
    {@const myLobbyPlayer = players.find((player) => player.id === me)}
    <section class="lobby panel">
      <header class="lobby-head">
        <div>
          <p class="eyebrow">{demoMode ? 'LOCAL PRACTICE SANDBOX' : 'CREW MANIFEST'}</p>
          <h2>{demoMode ? 'SOLO ' : 'ROOM '}<em>{code}</em></h2>
        </div>
        <div class="lobby-head-actions">
          <button class="icon-action" onclick={() => (settingsOpen = true)}>SETTINGS</button>
          <button class="exit" onclick={exitRoom}>LEAVE ↗</button>
        </div>
      </header>

      {#if demoMode}
        <div class="demo-banner">
          <span>Demo bots simulate tasks, meetings, votes, and sabotage locally.</span>
          <div class="demo-role-toggle" role="group" aria-label="Demo role selection">
            <button
              class:active={demoRoleChoice === 'random'}
              onclick={() => (demoRoleChoice = 'random')}
            >
              RANDOM
            </button>
            <button
              class:active={demoRoleChoice === 'crew'}
              onclick={() => (demoRoleChoice = 'crew')}
            >
              CREWMATE
            </button>
            <button
              class:active={demoRoleChoice === 'impostor'}
              onclick={() => (demoRoleChoice = 'impostor')}
            >
              IMPOSTOR
            </button>
          </div>
        </div>
      {:else}
        <button class="invite" onclick={copyInvite}>
          <span>INVITE LINK</span>
          <strong>#{`/join/${code}`}</strong>
          <b>↗</b>
        </button>
      {/if}

      <div class="lobby-color-section">
        <div class="color-header">
          <span class="color-label">SUIT COLOR</span>
          <span class="color-hint">CLAIMED COLORS ARE LOCKED</span>
        </div>
        <div class="colors" aria-label="Choose suit color in lobby">
          {#each PLAYER_COLORS as swatch (swatch)}
            {@const owner = players.find((player) => player.color === swatch)}
            {@const isMine = owner?.id === me}
            {@const isTaken = Boolean(owner && owner.id !== me)}
            <button
              class="color-swatch"
              class:selected={isMine}
              class:taken={isTaken}
              disabled={isTaken}
              style={`--swatch:${swatch}`}
              title={isTaken ? `Used by ${owner?.name}` : isMine ? 'Your suit color' : 'Select suit color'}
              aria-label={isTaken
                ? `Color ${swatch} used by ${owner?.name}`
                : `Select suit color ${swatch}`}
              onclick={() => chooseColor(swatch)}
            >
              {#if isMine}
                <span class="swatch-mark">✓</span>
              {:else if isTaken}
                <span class="swatch-mark">✕</span>
              {/if}
            </button>
          {/each}
        </div>
      </div>

      <details class="settings-panel">
        <summary>MISSION PARAMETERS · {isHost ? 'HOST CONTROLS' : 'READ ONLY'}</summary>
        <div class="settings-grid">
          <label>
            MAX CREW
            <select bind:value={gameSettings.maxPlayers} disabled={!isHost} onchange={sync}>
              {#each [4, 5, 6, 7, 8, 9, 10] as n (n)}<option value={n}>{n}</option>{/each}
            </select>
          </label>
          <label>
            IMPOSTORS
            <select bind:value={gameSettings.impostors} disabled={!isHost} onchange={sync}>
              {#each [1, 2, 3] as n (n)}<option value={n}>{n}</option>{/each}
            </select>
          </label>
          <label>
            KILL COOLDOWN
            <select bind:value={gameSettings.killCooldown} disabled={!isHost} onchange={sync}>
              {#each [15, 20, 24, 30, 40] as n (n)}<option value={n}>{n}s</option>{/each}
            </select>
          </label>
          <label>
            VENT DURATION
            <select bind:value={gameSettings.ventSeconds} disabled={!isHost} onchange={sync}>
              {#each [10, 15, 20, 30, 45] as n (n)}<option value={n}>{n}s</option>{/each}
            </select>
          </label>
          <label>
            PLAYER SPEED
            <select bind:value={gameSettings.speed} disabled={!isHost} onchange={sync}>
              {#each [120, 150, 165, 185, 210] as n (n)}<option value={n}>{n}</option>{/each}
            </select>
          </label>
          <label>
            VISION RADIUS
            <select bind:value={gameSettings.vision} disabled={!isHost} onchange={sync}>
              {#each [160, 210, 240, 300, 340] as n (n)}<option value={n}>{n}</option>{/each}
            </select>
          </label>
          <label>
            TASKS EACH
            <select bind:value={gameSettings.taskCount} disabled={!isHost} onchange={sync}>
              {#each [3, 4, 5, 6, 7] as n (n)}<option value={n}>{n}</option>{/each}
            </select>
          </label>
          <label>
            DISCUSSION
            <select bind:value={gameSettings.discussionSeconds} disabled={!isHost} onchange={sync}>
              {#each [15, 30, 45, 60] as n (n)}<option value={n}>{n}s</option>{/each}
            </select>
          </label>
          <label>
            VOTING
            <select bind:value={gameSettings.votingSeconds} disabled={!isHost} onchange={sync}>
              {#each [20, 30, 45, 60] as n (n)}<option value={n}>{n}s</option>{/each}
            </select>
          </label>
          <label class="toggle">
            <input type="checkbox" bind:checked={privateRoom} disabled={!isHost} onchange={sync} />
            PRIVATE ROOM
          </label>
          <label class="toggle">
            <input
              type="checkbox"
              bind:checked={gameSettings.visionSabotage}
              disabled={!isHost}
              onchange={sync}
            />
            LIGHTS SABOTAGE
          </label>
        </div>
      </details>

      <div class="manifest-title">
        <span>ON STATION</span>
        <span>{players.length} / {gameSettings.maxPlayers}</span>
      </div>
      <div class="roster">
        {#each players as player (player.id)}
          <div class="player">
            <span class="avatar" style={`--player:${player.color}`}></span>
            <span class="player-name">{player.name}{player.id === me ? ' (you)' : ''}</span>
            {#if player.host}<span class="tag">HOST</span>{/if}
            <span class="ready" class:is-ready={player.ready}>
              {player.ready ? 'READY' : 'STANDBY'}
            </span>
            {#if isHost && player.id !== me}
              <button
                class="kick-button"
                aria-label={`Remove ${player.name}`}
                onclick={() => sendAction('kick', { target: player.id })}
              >
                ×
              </button>
            {/if}
          </div>
        {/each}
        {#each Array.from({ length: Math.max(0, 4 - players.length) }, (_, index) => index) as slot (slot)}
          <div class="player empty">
            <span class="avatar"></span>
            <span>Awaiting signal…</span>
          </div>
        {/each}
      </div>

      <div class="lobby-bottom">
        <div class="chatbox">
          <div class="manifest-title">
            <span>CREW COMMS</span>
            <span>LOBBY CHAT</span>
          </div>
          <div class="chat-log" bind:this={lobbyChatEl}>
            {#each chat as line, index (`lobby-${line.id}-${line.at}-${index}`)}
              <p>
                <b class="chat-author" style={`color:${line.color}`}>{line.name}:</b>
                {line.text}
              </p>
            {:else}
              <p class="muted">A quiet channel. Say hello.</p>
            {/each}
          </div>
          <form onsubmit={sendChat}>
            <input bind:value={chatDraft} maxlength="240" placeholder="Transmit a message…" />
            <button aria-label="Send message">↗</button>
          </form>
        </div>

        <div class="launch-card">
          <p class="eyebrow">{isHost ? 'HOST CONTROLS' : 'AWAITING HOST'}</p>
          <p>
            {isHost
              ? 'Gather at least four crewmates before launch.'
              : 'The host will launch when everyone is ready.'}
          </p>
          <button class="primary" disabled={!isHost || players.length < 4} onclick={startGame}>
            {isHost ? (players.length < 4 ? 'NEED 4 CREW' : 'START MATCH') : 'STANDING BY'}
            <span>↗</span>
          </button>
          {#if !isHost}
            <button
              class="text-button"
              class:active-ready={myLobbyPlayer?.ready}
              onclick={toggleReady}
            >
              {myLobbyPlayer?.ready ? 'READY ✓ (CLICK TO UNREADY)' : 'MARK READY'}
            </button>
          {/if}
        </div>
      </div>

      <p class="status">● {status}</p>
    </section>
  {/if}
  {#if settingsOpen}
    <SettingsModal
      {prefs}
      {volume}
      onUpdatePrefs={updatePrefs}
      onUpdateVolume={updateVolume}
      onClose={() => (settingsOpen = false)}
    />
  {/if}

  <footer>
    <span>SP / 01</span><span>THE SKELD · 14-ROOM STARSHIP</span><span>BUILD {CLIENT_VERSION}</span>
  </footer>
</main>
