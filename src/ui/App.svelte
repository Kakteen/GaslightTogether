<script lang="ts">
  import { onMount } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';
  import { setRelayConnectivity } from 'trystero';
  import {
    connectLobby,
    createRoomCode,
    type LobbyConnection,
    type LobbyDiagnostics,
    type PeerData,
    type TransportMode,
  } from '../net/lobby';
  import { CLIENT_VERSION } from '../net/config';
  import { applyHostPromotion, electFallbackHost, pickRandomNextHost } from '../net/hostMigration';
  import { buildInviteShareData, buildInviteUrl, extractInviteCode } from '../net/invite';
  import {
    isClientMessage,
    isServerMessage,
    type LobbyPlayer,
    type ServerMessage,
  } from '../net/protocol';
  import { GameHost } from '../net/gameHost';
  import GameCanvas from '../render/GameCanvas.svelte';
  import HomeScreen from './HomeScreen.svelte';
  import LobbyScreen from './LobbyScreen.svelte';
  import MeetingOverlay from './MeetingOverlay.svelte';
  import EndOverlay from './EndOverlay.svelte';
  import RoleRevealOverlay from './RoleRevealOverlay.svelte';
  import KillCutsceneOverlay from './KillCutsceneOverlay.svelte';
  import TaskPanel from './TaskPanel.svelte';
  import MinimapModal from './MinimapModal.svelte';
  import SecurityCamsModal from './SecurityCamsModal.svelte';
  import AdminMapModal from './AdminMapModal.svelte';
  import SettingsModal, { type SettingsTab } from './SettingsModal.svelte';
  import PingIndicator from './PingIndicator.svelte';
  import TouchJoystick from './TouchJoystick.svelte';
  import {
    nearAdminTable,
    nearEmergencyButton,
    nearPowerSwitch,
    nearSecurityTerminal,
  } from '../game/rules';
  import {
    lineVisible,
    roomNameById,
    STATION_MAP,
    type TaskPoint,
    type VentPoint,
  } from '../game/map';
  import { DEFAULT_SETTINGS, PLAYER_COLORS } from '../game/defaults';
  import { createDemoBots, DemoBotController } from '../game/demoBots';
  import type { ChatChannel, GameSettings, GameState, KillEvent, Role } from '../game/types';
  import { attachDiscovery, type PublicListing } from '../net/discovery';
  import { getSoundVolume, playUiTone, setSoundMuted, setSoundVolume } from './sound';
  import {
    applyThemeToDocument,
    loadPreferences,
    savePreferences,
    THEMES,
    type AppPreferences,
  } from './themes';
  import {
    loadSavedColor,
    loadSavedName,
    savePlayerColor,
    savePlayerName,
  } from './profile';

  interface ChatLine {
    id: string;
    name: string;
    color: string;
    text: string;
    at: number;
    channel: ChatChannel;
  }

  let name = $state(loadSavedName());
  let codeInput = $state(extractInviteCode(location));
  let code = $state('');
  let color = $state(loadSavedColor());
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
  let activeMonitor = $state<'cams' | 'admin' | null>(null);
  let settingsOpen = $state(false);
  let settingsTab = $state<SettingsTab>('themes');
  let tasksExpanded = $state(true);
  let isFullscreen = $state(false);
  let localCompleted = $state<string[]>([]);
  let hostPeerId = '';
  let gameSettings = $state<GameSettings>({ ...DEFAULT_SETTINGS });
  let privateRoom = $state(false);
  let heartbeat: number | undefined;
  let exitTimer: number | undefined;
  let hostElectionTimer: number | undefined;
  let lastPong = Date.now();
  let rttMs = $state<number | null>(null);
  let transportMode = $state<TransportMode>('connecting');
  let liveDiagnostics = $state<LobbyDiagnostics | null>(null);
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
  let localInput = $state({ x: 0, y: 0 });
  let shellEl: HTMLElement | undefined = $state();
  let roleRevealShownFor = $state('');
  let roleRevealPreview = $state<'crew' | 'impostor' | null>(null);
  let activeKillCutscene = $state<{ event: KillEvent; perspective: 'killer' | 'victim' } | null>(null);
  let lastSeenKillId = $state('');
  let demoFxMenuOpen = $state(false);
  let demoEndPreview = $state<{ winner: 'crew' | 'impostor'; ownRole: 'crew' | 'impostor' } | null>(null);
  let demoMeetingPreview = $state<Extract<ServerMessage, { type: 'snapshot' }>['meeting'] | null>(null);

  const autoRoleReveal = $derived(
    Boolean(
      gameSnapshot?.phase === 'playing' &&
        ownRole &&
        gameSnapshot.matchId &&
        roleRevealShownFor !== gameSnapshot.matchId,
    ),
  );
  const activeRoleReveal = $derived(roleRevealPreview ?? (autoRoleReveal ? ownRole : null));

  const LIGHTS_SABOTAGE_TASK: TaskPoint = {
    id: 'electrical-lights-sabotage',
    name: 'Fix Electrical Lights',
    room: 'electrical',
    type: 'lights-sabotage',
    x: STATION_MAP.powerSwitch.x,
    y: STATION_MAP.powerSwitch.y,
  };

  const peerLastSeen = new SvelteMap<string, number>();
  const peerJoinedAt = new SvelteMap<string, number>();
  const peerRtts = new SvelteMap<string, number>();

  function openSettings(tab: SettingsTab = 'themes') {
    settingsTab = tab;
    settingsOpen = true;
    if (connection && !demoMode) {
      liveDiagnostics = connection.getDiagnostics();
    }
    if (gameSnapshot) move(0, 0);
  }

  function recordPongRtt(sender: string, sentAtRaw: unknown) {
    const sentAt = Number(sentAtRaw);
    if (!Number.isFinite(sentAt) || sentAt <= 0) return;
    const sample = Math.max(1, Math.min(9_999, Date.now() - sentAt));
    if (!isHost) {
      rttMs = rttMs === null ? sample : Math.round(rttMs * 0.65 + sample * 0.35);
      return;
    }
    if (!sender || sender === me) return;
    const prev = peerRtts.get(sender);
    peerRtts.set(sender, prev === undefined ? sample : Math.round(prev * 0.65 + sample * 0.35));
    const activeValues = [...peerRtts.entries()]
      .filter(([id]) => players.some((p) => p.id === id))
      .map(([, val]) => val)
      .sort((a, b) => a - b);
    if (activeValues.length > 0) {
      rttMs = activeValues[Math.floor(activeValues.length / 2)]!;
    }
  }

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

  async function toggleFullscreen() {
    playUiTone(580, 0.08);
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // fallback handled below
      }
      isFullscreen = false;
      return;
    }
    if (isFullscreen) {
      isFullscreen = false;
      return;
    }
    isFullscreen = true;
    const target = shellEl ?? document.documentElement;
    if (typeof target.requestFullscreen === 'function') {
      try {
        await target.requestFullscreen();
      } catch {
        // CSS expanded fullscreen remains active inside restricted iframes
      }
    }
  }

  onMount(() => {
    applyThemeToDocument(prefs);
    setSoundMuted(prefs.muted);

    const onFullscreenChange = () => {
      isFullscreen = Boolean(document.fullscreenElement);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingInForm(event.target)) return;
      const lower = event.key.toLowerCase();
      if (
        event.key === 'Tab' &&
        !settingsOpen &&
        !taskOpen &&
        gameSnapshot &&
        gameSnapshot.phase === 'playing'
      ) {
        event.preventDefault();
        if (activeMonitor) closeMonitor();
        minimapOpen = !minimapOpen;
        if (minimapOpen) move(0, 0);
      } else if (
        lower === 'e' &&
        !settingsOpen &&
        !minimapOpen &&
        gameSnapshot &&
        gameSnapshot.phase === 'playing'
      ) {
        event.preventDefault();
        handlePrimaryUse();
      } else if (
        lower === 'v' &&
        !settingsOpen &&
        !taskOpen &&
        !activeMonitor &&
        gameSnapshot &&
        gameSnapshot.phase === 'playing' &&
        ownRole === 'impostor'
      ) {
        if (gameSnapshot.ventId) sendAction('exit-vent');
        else if (nearbyVent()) sendAction('enter-vent');
      } else if (lower === 'f') {
        void toggleFullscreen();
      } else if (event.key === 'Escape') {
        if (settingsOpen || minimapOpen || taskOpen || activeMonitor) {
          settingsOpen = false;
          minimapOpen = false;
          taskOpen = null;
          if (activeMonitor) closeMonitor();
        } else if (isFullscreen && !document.fullscreenElement) {
          isFullscreen = false;
        }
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

    const onHashChange = () => {
      const nextCode = extractInviteCode(location);
      if (nextCode && !demoMode && nextCode !== code) {
        codeInput = nextCode;
        void connect(false, nextCode);
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    const invitedCode = extractInviteCode(location);
    if (invitedCode) void connect(false, invitedCode);
    else ensureDiscoveryAttached();

    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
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
    if (name.trim()) savePlayerName(name);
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
    peerRtts.delete(peerId);
    simulation?.removePlayer(peerId);
    if (existed) {
      players = players.filter((player) => player.id !== peerId);
      const activeValues = [...peerRtts.entries()]
        .filter(([id]) => players.some((p) => p.id === id))
        .map(([, val]) => val)
        .sort((a, b) => a - b);
      rttMs = activeValues.length > 0 ? activeValues[Math.floor(activeValues.length / 2)]! : null;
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
    if (!isHost) {
      lastPong = Date.now();
    }
    if (message.type === 'ping') {
      connection?.send({ type: 'pong', sentAt: Number(message.sentAt) }, sender);
      if (!isHost && !gameSnapshot && !players.some((player) => player.id === me)) {
        connection?.send({ type: 'hello', version: CLIENT_VERSION, name, color }, sender);
      } else if (isHost && !simulation?.getState() && !players.some((player) => player.id === sender)) {
        connection?.send(
          {
            type: 'lobby',
            players: players as unknown as import('trystero').JsonValue,
            hostId: me,
            code,
            settings: gameSettings as unknown as import('trystero').JsonValue,
            private: privateRoom,
          } as unknown as PeerData,
          sender,
        );
      }
      return;
    }
    if (message.type === 'pong') {
      lastPong = Date.now();
      recordPongRtt(sender, message.sentAt);
      if (!isHost && !gameSnapshot && !players.some((player) => player.id === me)) {
        connection?.send({ type: 'hello', version: CLIENT_VERSION, name, color }, sender || undefined);
      }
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
      if (message.type === 'chat') return;
    }
    if (isHost && message.type === 'ready') sync();
    if (isHost && message.type === 'color') {
      assignPlayerColor(sender, String(message.color));
      return;
    }
    if (message.type === 'hello') {
      if (!isHost) return;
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
      if (!gameSnapshot && players.length > 1) {
        status = formatConnectedStatus(code, players.length);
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
      if (mine) {
        color = mine.color;
        if (!gameSnapshot && isConnectionStatus(status)) {
          status = formatConnectedStatus(code, players.length);
        }
      } else if (!simulation && !gameSnapshot) {
        connection?.send({ type: 'hello', version: CLIENT_VERSION, name, color }, hostPeerId);
      }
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
        color = loadSavedColor();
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
      if (
        !chat.some(
          (item) =>
            item.id === entry.id && item.at === entry.at && item.text === entry.text,
        )
      ) {
        chat = [...chat.slice(-60), entry];
      }
    } else if (message.type === 'role') {
      ownRole = message.role as 'crew' | 'impostor';
      allies = Array.isArray(message.allies) ? (message.allies as string[]) : [];
      assignedTasks = Array.isArray(message.tasks) ? (message.tasks as string[]) : [];
    } else if (message.type === 'snapshot') {
      const next = message as unknown as Extract<ServerMessage, { type: 'snapshot' }>;
      gameSnapshot = next;
      localCompleted = next.ownCompletedTasks;
      if (next.killEvent && next.killEvent.id !== lastSeenKillId) {
        lastSeenKillId = next.killEvent.id;
        taskOpen = null;
        minimapOpen = false;
        if (activeMonitor) closeMonitor();
        activeKillCutscene = {
          event: next.killEvent,
          perspective: next.killEvent.killerId === next.selfId ? 'killer' : 'victim',
        };
      }
      if (next.phase !== 'playing') {
        taskOpen = null;
        minimapOpen = false;
        activeMonitor = null;
        demoFxMenuOpen = false;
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
      color = loadSavedColor();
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
    activeMonitor = null;
    myVoteChoice = null;
    localInput = { x: 0, y: 0 };
    roleRevealShownFor = '';
    roleRevealPreview = null;
    activeKillCutscene = null;
    lastSeenKillId = '';
    demoFxMenuOpen = false;
    demoEndPreview = null;
    demoMeetingPreview = null;
  }

  function chooseHomeColor(swatch: string) {
    if (!PLAYER_COLORS.includes(swatch)) return;
    playUiTone(620);
    color = savePlayerColor(swatch);
  }

  function assignPlayerColor(playerId: string, swatch: string) {
    if (!isHost || simulation?.getState()) return;
    if (!PLAYER_COLORS.includes(swatch)) return;
    const takenByOther = players.some((player) => player.id !== playerId && player.color === swatch);
    if (takenByOther) return;
    players = players.map((player) =>
      player.id === playerId ? { ...player, color: swatch } : player,
    );
    if (playerId === me) color = savePlayerColor(swatch);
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
    savePlayerColor(swatch);
    if (isHost) {
      assignPlayerColor(me, swatch);
    } else {
      color = swatch;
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
    name = savePlayerName(name);
    color = PLAYER_COLORS.includes(color) ? color : loadSavedColor();
    demoMode = true;
    isHost = true;
    code = 'DEMO1';
    me = 'demo-human';
    hostPeerId = 'demo-human';
    chat = [];
    kickedPeers = [];
    peerLastSeen.clear();
    peerJoinedAt.clear();
    peerRtts.clear();
    rttMs = 0;
    transportMode = 'p2p';
    liveDiagnostics = null;
    clearMatchUi();
    players = [
      { id: 'demo-human', name, color, ready: true, host: true },
      ...createDemoBots(color, 4),
    ];
    simulation = createHostSimulation('demo-human');
    directory?.announce(null);
    location.hash = '';
    status = 'Solo Demo ready — customize suit or launch match';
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
    localInput = { x: dx, y: dy };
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
    if (!myPlayer()?.alive) return;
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

  function nearbyTask(): TaskPoint | null {
    const self = myPlayer();
    if (!self) return null;
    const selfPos = { x: self.x, y: self.y };
    const tile = STATION_MAP.tileSize;
    return (
      STATION_MAP.tasks.find(
        (task) =>
          assignedTasks.includes(task.id) &&
          !localCompleted.includes(task.id) &&
          distanceTo(task.x, task.y) <= 68 &&
          lineVisible(STATION_MAP, selfPos, { x: task.x * tile, y: task.y * tile }),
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

  function atSecurityCams(): boolean {
    const self = myPlayer();
    return Boolean(
      self && !gameSnapshot?.ventId && nearSecurityTerminal({ x: self.x, y: self.y }),
    );
  }

  function atAdminTable(): boolean {
    const self = myPlayer();
    return Boolean(self && !gameSnapshot?.ventId && nearAdminTable({ x: self.x, y: self.y }));
  }

  function openMonitor(mode: 'cams' | 'admin') {
    move(0, 0);
    minimapOpen = false;
    taskOpen = null;
    activeMonitor = mode;
    sendAction('watch-monitor', { target: mode });
  }

  function closeMonitor() {
    if (!activeMonitor) return;
    activeMonitor = null;
    sendAction('watch-monitor', { target: 'none' });
  }

  function handlePrimaryUse() {
    if (!gameSnapshot || gameSnapshot.phase !== 'playing') return;
    if (activeMonitor) {
      closeMonitor();
      return;
    }
    if (taskOpen) return;
    const self = myPlayer();
    const alive = self?.alive ?? true;
    if (alive && ownRole === 'impostor') {
      if (gameSnapshot.ventId) {
        sendAction('exit-vent');
        return;
      }
      if (nearbyVent()) {
        sendAction('enter-vent');
        return;
      }
    }
    if (alive && ownRole === 'crew' && gameSnapshot.sabotageActive && atPowerPanel()) {
      move(0, 0);
      taskOpen = LIGHTS_SABOTAGE_TASK;
      return;
    }
    const taskCandidate = ownRole === 'crew' ? nearbyTask() : null;
    if (taskCandidate) {
      move(0, 0);
      taskOpen = taskCandidate;
      return;
    }
    if (atSecurityCams()) {
      openMonitor('cams');
      return;
    }
    if (atAdminTable()) {
      openMonitor('admin');
      return;
    }
    if (
      alive &&
      !gameSnapshot.ventId &&
      atEmergencyTable() &&
      !gameSnapshot.sabotageActive &&
      gameSnapshot.emergencyUsesLeft > 0
    ) {
      sendAction('emergency');
    }
  }

  function ensureDiscoveryAttached() {
    if (demoMode) return;
    if (connection && (!isHost || privateRoom || Boolean(simulation?.getState()))) return;
    if (!directory) {
      directory = attachDiscovery((entries) => (publicLobbies = entries));
    }
  }

  function stopDiscovery() {
    if (!directory) return;
    directory.announce(null);
    void directory.close();
    directory = null;
  }

  function isConnectionStatus(current: string): boolean {
    return (
      current.startsWith('Searching') ||
      current.startsWith('Connecting') ||
      current.startsWith('Connected') ||
      current.startsWith('Player ') ||
      current.startsWith('Room open') ||
      current.startsWith('In room') ||
      current.startsWith('Connection delayed')
    );
  }

  function formatConnectedStatus(roomCode: string, count: number): string {
    const mode = connection?.getTransportMode();
    const via =
      mode === 'p2p'
        ? 'Direct P2P'
        : mode === 'mqtt'
          ? 'MQTT WSS relay'
          : mode === 'nostr'
            ? 'Nostr relay'
            : mode === 'relay'
              ? 'Multi-protocol relay'
              : 'P2P + relay';
    return `Connected to ${roomCode} (${via}) — ${count} crew aboard`;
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
    if (connection && isHost && !privateRoom && !demoMode && !simulation?.getState()) {
      ensureDiscoveryAttached();
      directory?.announce({
        code,
        name: `${name}'s crew`,
        players: players.length,
        maxPlayers: gameSettings.maxPlayers,
        inGame: false,
      });
    } else {
      stopDiscovery();
    }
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
    if (!host || privateRoom) {
      stopDiscovery();
    }
    name = savePlayerName(name);
    color = PLAYER_COLORS.includes(color) ? color : loadSavedColor();
    const roomCode = extractInviteCode(requested) || requested?.trim().toUpperCase() || createRoomCode();
    status = 'Connecting to signaling & relay servers…';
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
      peerRtts.clear();
      rttMs = null;
      transportMode = connection.getTransportMode();
      liveDiagnostics = connection.getDiagnostics();
      lastPong = Date.now();
      players = [{ id: connection.id, name, color, ready: host, host }];
      simulation = host ? createHostSimulation(connection.id) : null;
      connection.onMessage(apply);
      connection.onTransportChange?.((mode) => {
        transportMode = mode;
        liveDiagnostics = connection?.getDiagnostics() ?? null;
        if (gameSnapshot) return;
        if (mode === 'offline' && players.length <= 1) {
          status = 'Unable to reach relays — check Settings → Network or custom TURN.';
          return;
        }
        if (players.length > 1 && isConnectionStatus(status)) {
          status = formatConnectedStatus(code, players.length);
        }
      });
      connection.onPeerJoin((peer) => {
        if (!gameSnapshot && isConnectionStatus(status)) {
          status = players.length > 1 ? formatConnectedStatus(code, players.length) : 'Player found — syncing lobby…';
        }
        if (isHost) {
          const now = Date.now();
          peerLastSeen.set(peer, now);
          peerJoinedAt.set(peer, now);
          connection?.send({ type: 'ping', sentAt: now }, peer);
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
              color = loadSavedColor();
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
        transportMode = connection.getTransportMode();
        if (settingsOpen && settingsTab === 'network') {
          liveDiagnostics = connection.getDiagnostics();
        }
        if (!isHost && now - lastPong > 18_000) {
          status = 'Connection delayed; retrying public relay signaling…';
          if (now - lastRecovery > 20_000) {
            lastRecovery = now;
            setRelayConnectivity('online');
            connection.reconnect();
          }
        }
        if (isHost) {
          const activePeers = new Set(connection.getPeerIds());
          for (const peerId of activePeers) {
            if (!players.some((player) => player.id === peerId)) {
              connection.send({ type: 'ping', sentAt: now }, peerId);
            }
          }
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
        } else if (!gameSnapshot && (!hostPeerId || !players.some((player) => player.id === me))) {
          connection.send({ type: 'hello', version: CLIENT_VERSION, name, color });
        }
        connection.send({ type: 'ping', sentAt: now });
      }, 2_000);
      if (!host) {
        connection.send({ type: 'hello', version: CLIENT_VERSION, name, color });
        connection.send({ type: 'ping', sentAt: Date.now() });
        window.setTimeout(() => {
          if (connection && !demoMode && !isHost && !hostPeerId && !gameSnapshot) {
            connection.send({ type: 'hello', version: CLIENT_VERSION, name, color });
          }
        }, 1_000);
      }
      location.hash = `/join/${roomCode}`;
      status = host
        ? 'Room open — invite your crew'
        : 'Searching for host (P2P + relay fallback)…';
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
    if (gameSnapshot && !myPlayer()?.alive) return;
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

  async function copyInvite() {
    const inviteUrl = buildInviteUrl(code);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
        status = `Invite link copied: ${inviteUrl}`;
        return;
      }
    } catch {
      // Fall through to execCommand copy fallback for iframe/restricted contexts.
    }
    try {
      const area = document.createElement('textarea');
      area.value = inviteUrl;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(area);
      status = copied ? `Invite link copied: ${inviteUrl}` : `Share link: ${inviteUrl}`;
    } catch {
      status = `Share link: ${inviteUrl}`;
    }
  }

  async function shareInvite() {
    const shareData = buildInviteShareData(code, name);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share(shareData);
        status = `Invite shared: ${shareData.url}`;
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        // Fall through to copy fallback if share sheet is blocked/unsupported.
      }
    }
    await copyInvite();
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
    peerRtts.clear();
    rttMs = null;
    transportMode = 'connecting';
    liveDiagnostics = null;
    color = loadSavedColor();
    clearMatchUi();
    directory?.announce(null);
    location.hash = '';
    status = 'Ready to connect';
    ensureDiscoveryAttached();

    if (activeConnection) {
      exitTimer = window.setTimeout(() => {
        void activeConnection.leave();
      }, 90);
    }
  }
  function triggerDemoKillFx(perspective: 'killer' | 'victim') {
    const selfInfo = players.find((p) => p.id === me) ?? players[0];
    const botInfo = players.find((p) => p.id !== me) ?? players[1] ?? selfInfo;
    if (!selfInfo || !botInfo) return;
    taskOpen = null;
    minimapOpen = false;
    demoFxMenuOpen = false;
    activeKillCutscene = {
      perspective,
      event: {
        id: `demo-kill-${Date.now()}`,
        killerId: perspective === 'killer' ? selfInfo.id : botInfo.id,
        killerName: perspective === 'killer' ? selfInfo.name : botInfo.name,
        killerColor: perspective === 'killer' ? selfInfo.color : botInfo.color,
        victimId: perspective === 'victim' ? selfInfo.id : botInfo.id,
        victimName: perspective === 'victim' ? selfInfo.name : botInfo.name,
        victimColor: perspective === 'victim' ? selfInfo.color : botInfo.color,
        at: Date.now(),
      },
    };
  }

  function triggerDemoEjectionFx(wasImpostor: boolean) {
    const ejectedBot = players.find((p) => p.id !== me) ?? players[0];
    if (!ejectedBot) return;
    demoFxMenuOpen = false;
    demoMeetingPreview = {
      kind: 'emergency',
      reporterName: name,
      phase: 'reveal',
      endsAt: Date.now() + 6000,
      votedIds: players.map((p) => p.id),
      votes: Object.fromEntries(players.map((p) => [p.id, ejectedBot.id])),
      ejectedId: ejectedBot.id,
      ejectedRole: wasImpostor ? 'impostor' : 'crew',
      outcome: 'ejected',
      players: players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        alive: p.id !== ejectedBot.id,
      })),
    };
  }
</script>

<svelte:head>
  <title>{code ? `Crew ${code} · GaslightTogether` : 'GaslightTogether'}</title>
</svelte:head>

<main
  bind:this={shellEl}
  class="shell"
  class:in-game={Boolean(gameSnapshot)}
  class:app-fullscreen={isFullscreen}
>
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
    {@const canUseCams = atSecurityCams()}
    {@const canUseAdmin = atAdminTable()}
    {@const canUseGeneral =
      Boolean(canUsePowerSwitch || nearTaskStation || canUseCams || canUseAdmin)}
    {@const myTaskList = STATION_MAP.tasks.filter((t) => assignedTasks.includes(t.id))}

    <section class="game-screen">
      <header class="game-header">
        <div class="header-sector">
          <h2>{gameSnapshot.phase === 'ended' ? 'Mission Complete' : gameSnapshot.roomName}</h2>
          <span
            class="role-label"
            class:impostor={ownRole === 'impostor'}
            class:ghost={!selfAlive}
          >
            {!selfAlive
              ? `GHOST · ${ownRole === 'impostor' ? 'IMPOSTOR' : 'CREW'}`
              : ownRole === 'impostor'
                ? 'IMPOSTOR'
                : 'CREWMATE'}
          </span>
          <span class="sector-meta">· ROOM {code} · {gameSnapshot.message}</span>
        </div>

        <div class="task-readout">
          <span>TOTAL TASKS</span>
          <div class="progress">
            <i
              style={`--progress:${gameSnapshot.tasksTotal ? (gameSnapshot.tasksDone / gameSnapshot.tasksTotal) * 100 : 0}%`}
            ></i>
          </div>
          <strong>{gameSnapshot.tasksDone}/{gameSnapshot.tasksTotal}</strong>
        </div>

        <div class="header-controls">
          <PingIndicator
            {rttMs}
            {transportMode}
            {demoMode}
            {isHost}
            peerCount={players.length}
            onClick={() => openSettings('network')}
          />
          {#if demoMode && gameSnapshot.phase === 'playing'}
            <button
              class="hdr-btn"
              class:active-fx={demoFxMenuOpen}
              onclick={() => (demoFxMenuOpen = !demoFxMenuOpen)}
            >
              FX TESTER
            </button>
          {/if}
          <button
            class="hdr-btn"
            onclick={() => {
              minimapOpen = !minimapOpen;
              if (minimapOpen) move(0, 0);
            }}
          >
            {minimapOpen ? 'CLOSE MAP' : 'MAP (TAB)'}
          </button>
          <button class="hdr-btn" onclick={toggleFullscreen}>
            {isFullscreen ? 'EXIT FULL' : 'FULLSCREEN (F)'}
          </button>
          <button
            class="hdr-btn"
            onclick={() => openSettings('themes')}
          >
            SETTINGS
          </button>
          <button class="hdr-btn leave" onclick={exitRoom}>LEAVE</button>
        </div>
      </header>

      <div class="game-viewport">
        <GameCanvas
          snapshot={{
            players: gameSnapshot.players,
            bodies: gameSnapshot.bodies,
            selfId: gameSnapshot.selfId,
            vision: gameSnapshot.vision,
            visionScale: gameSnapshot.visionScale,
            speed: gameSnapshot.speed,
            input: { x: gameSnapshot.input.x, y: gameSnapshot.input.y },
            localInput,
            ackSeq: gameSnapshot.ackSeq,
            phase: gameSnapshot.phase,
            assignedTasks,
            completedTasks: localCompleted,
            allies,
            sabotageActive: gameSnapshot.sabotageActive,
            isImpostor: ownRole === 'impostor',
            ventId: gameSnapshot.ventId,
            ventTimeLeftMs: gameSnapshot.ventTimeLeftMs,
            camsActive: Boolean(gameSnapshot.camsActive),
            inputDisabled: Boolean(
              taskOpen ||
                minimapOpen ||
                activeMonitor ||
                settingsOpen ||
                activeRoleReveal ||
                activeKillCutscene ||
                demoEndPreview ||
                demoMeetingPreview,
            ),
            joystickActive,
            theme: THEMES[prefs.theme],
            showRoomLabels: prefs.showRoomLabels,
            reducedMotion: prefs.reducedMotion,
            highContrastOutlines: prefs.highContrastOutlines,
          }}
          onMove={move}
        />

        {#if gameSnapshot.phase === 'playing'}
          <aside class="floating-tasks">
            <button class="tasks-toggle" onclick={() => (tasksExpanded = !tasksExpanded)}>
              <span>
                {ownRole === 'impostor'
                  ? 'IMPOSTOR BRIEF'
                  : `TASKS (${localCompleted.length}/${myTaskList.length})`}
              </span>
              <span>{tasksExpanded ? '−' : '+'}</span>
            </button>

            {#if tasksExpanded}
              <div class="tasks-body">
                {#if ownRole === 'impostor'}
                  <p class="impostor-brief">
                    Sabotage lights in Electrical, travel vents with E, and eliminate crewmates.
                  </p>
                {:else}
                  {#each myTaskList as taskItem (taskItem.id)}
                    {@const done = localCompleted.includes(taskItem.id)}
                    <div class="task-line" class:done>
                      <span>{done ? '✓ ' : ''}{taskItem.name}</span>
                      <small>{roomNameById(STATION_MAP, taskItem.room)}</small>
                    </div>
                  {/each}
                {/if}

                {#if !selfAlive}
                  <p class="impostor-brief">
                    {ownRole === 'crew'
                      ? 'Eliminated — complete remaining tasks as a ghost. Chat and voting disabled.'
                      : 'Eliminated — spectating match. Chat and voting disabled.'}
                  </p>
                {/if}
              </div>
            {/if}
          </aside>
        {/if}

        {#if gameSnapshot.sabotageActive && gameSnapshot.phase === 'playing'}
          <div class="alert-banner">
            LIGHTS SABOTAGED · RESTORE POWER IN ELECTRICAL
          </div>
        {:else if gameSnapshot.phase === 'playing' && currentInsideVent}
          <div class="alert-banner vent">
            <span>IN {roomNameById(STATION_MAP, currentInsideVent.room).toUpperCase()} VENT · </span>
            <strong class:urgent={ventSec <= 5}>{ventSec}s LEFT</strong>
          </div>
        {/if}

        <div class="map-label" class:with-joystick={prefs.touchPadMode === 'always'}>
          WASD · E USE · TAB MAP · F FULLSCREEN
        </div>

        {#if gameSnapshot.phase === 'playing' && prefs.touchPadMode !== 'off'}
          <TouchJoystick
            alwaysVisible={prefs.touchPadMode === 'always'}
            disabled={Boolean(
              currentInsideVent || taskOpen || minimapOpen || activeMonitor || settingsOpen,
            )}
            onMove={move}
            onActiveChange={(active) => (joystickActive = active)}
          />
        {/if}

        {#if gameSnapshot.phase === 'playing' && currentInsideVent}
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
            {#if ownRole === 'crew' || canUseCams || canUseAdmin}
              <button
                class="hud-btn use-btn"
                class:is-ready={canUseGeneral}
                disabled={!canUseGeneral}
                onclick={() => {
                  if (canUsePowerSwitch) {
                    move(0, 0);
                    taskOpen = LIGHTS_SABOTAGE_TASK;
                  } else if (nearTaskStation) {
                    move(0, 0);
                    taskOpen = nearTaskStation;
                  } else if (canUseCams) openMonitor('cams');
                  else if (canUseAdmin) openMonitor('admin');
                }}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
                  <path d="M14.7 6.3a4 4 0 0 0-5.4 5.4l-5.6 5.6a1.5 1.5 0 0 0 2.1 2.1l5.6-5.6a4 4 0 0 0 5.4-5.4l-2.3 2.3-2.1-2.1 2.3-2.3z" />
                </svg>
                <span>
                  {canUsePowerSwitch
                    ? 'FIX'
                    : nearTaskStation
                      ? 'USE'
                      : canUseCams
                        ? 'CAMS'
                        : canUseAdmin
                          ? 'ADMIN'
                          : 'USE'}
                </span>
              </button>
            {/if}

            {#if selfAlive && ownRole === 'impostor'}
              {#if currentInsideVent}
                <button class="hud-btn vent-btn is-ready" onclick={() => sendAction('exit-vent')}>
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

        {#if demoMode && demoFxMenuOpen && gameSnapshot.phase === 'playing'}
          <aside class="demo-fx-drawer" aria-label="Demo animation tester">
            <div class="demo-fx-head">
              <span>DEMO ANIMATION TESTER</span>
              <button onclick={() => (demoFxMenuOpen = false)}>×</button>
            </div>
            <div class="demo-fx-grid">
              <button onclick={() => { demoFxMenuOpen = false; roleRevealPreview = 'crew'; }}>
                Role: Crewmate
              </button>
              <button onclick={() => { demoFxMenuOpen = false; roleRevealPreview = 'impostor'; }}>
                Role: Impostor
              </button>
              <button onclick={() => triggerDemoKillFx('killer')}>
                Kill: As Impostor
              </button>
              <button onclick={() => triggerDemoKillFx('victim')}>
                Kill: As Victim
              </button>
              <button onclick={() => { demoFxMenuOpen = false; taskOpen = LIGHTS_SABOTAGE_TASK; }}>
                Lights Sabotage Task
              </button>
              <button onclick={() => triggerDemoEjectionFx(true)}>
                Ejection Reveal
              </button>
              <button onclick={() => { demoFxMenuOpen = false; demoEndPreview = { winner: 'crew', ownRole: 'crew' }; }}>
                End: Crew Win
              </button>
              <button onclick={() => { demoFxMenuOpen = false; demoEndPreview = { winner: 'impostor', ownRole: 'impostor' }; }}>
                End: Impostor Win
              </button>
              <button onclick={() => { demoFxMenuOpen = false; demoEndPreview = { winner: 'impostor', ownRole: 'crew' }; }}>
                End: Crew Defeat
              </button>
              <button onclick={() => { demoFxMenuOpen = false; demoEndPreview = { winner: 'crew', ownRole: 'impostor' }; }}>
                End: Imp Defeat
              </button>
            </div>
          </aside>
        {/if}

        {#if activeRoleReveal}
          <RoleRevealOverlay
            role={activeRoleReveal}
            impostorCount={gameSettings.impostors}
            selfId={gameSnapshot.selfId}
            {players}
            {allies}
            reducedMotion={prefs.reducedMotion}
            onDone={() => {
              if (gameSnapshot?.matchId) roleRevealShownFor = gameSnapshot.matchId;
              roleRevealPreview = null;
            }}
          />
        {/if}

        {#if activeKillCutscene}
          <KillCutsceneOverlay
            killEvent={activeKillCutscene.event}
            perspective={activeKillCutscene.perspective}
            onDone={() => (activeKillCutscene = null)}
          />
        {/if}

        {#if gameSnapshot.phase === 'ended' || demoEndPreview}
          {@const previewActive = Boolean(demoEndPreview && gameSnapshot.phase !== 'ended')}
          {@const effectiveWinner = demoEndPreview?.winner ?? gameSnapshot.winner}
          {@const effectiveRole = demoEndPreview?.ownRole ?? ownRole}
          {@const previewRoles =
            gameSnapshot.revealedRoles ??
            players.map((player, idx) => ({
              id: player.id,
              role: (effectiveWinner === 'impostor'
                ? (player.id === me && effectiveRole === 'impostor') || (effectiveRole !== 'impostor' && idx === 1)
                  ? 'impostor'
                  : 'crew'
                : player.id === me && effectiveRole === 'impostor'
                  ? 'impostor'
                  : idx === 1 && effectiveRole !== 'impostor'
                    ? 'impostor'
                    : 'crew') as Role,
            }))}
          <EndOverlay
            winner={effectiveWinner}
            ownRole={effectiveRole}
            message={demoEndPreview
              ? effectiveWinner === 'crew'
                ? 'The crew secured the station.'
                : 'The impostors took control.'
              : gameSnapshot.message}
            revealedRoles={previewRoles}
            {players}
            {isHost}
            previewMode={previewActive}
            onDismissPreview={() => (demoEndPreview = null)}
            onReturn={() => {
              demoEndPreview = null;
              returnToLobby();
            }}
          />
        {/if}

        {#if (gameSnapshot.meeting || demoMeetingPreview) && gameSnapshot.phase !== 'ended'}
          {@const activeMeeting = demoMeetingPreview ?? gameSnapshot.meeting!}
          <MeetingOverlay
            meetingInfo={activeMeeting}
            message={demoMeetingPreview
              ? `${activeMeeting.players.find((p) => p.id === activeMeeting.ejectedId)?.name ?? 'Crewmate'} was ejected.`
              : gameSnapshot.message}
            selfId={gameSnapshot.selfId}
            {selfAlive}
            {ownRole}
            {allies}
            {myVoteChoice}
            {chat}
            bind:chatDraft
            onVote={castBallot}
            onSendChat={sendChat}
          />
          {#if demoMeetingPreview}
            <button class="demo-close-eject" onclick={() => (demoMeetingPreview = null)}>
              CLOSE EJECTION PREVIEW
            </button>
          {/if}
        {/if}
      </div>

      {#if taskOpen}
        <TaskPanel
          task={taskOpen}
          playerColor={selfActor?.color ?? color}
          onClose={() => (taskOpen = null)}
          onComplete={(taskId) => {
            if (taskId === 'electrical-lights-sabotage') {
              if (gameSnapshot?.sabotageActive) sendAction('restore');
            } else {
              sendAction('task', { taskId });
            }
          }}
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

      {#if activeMonitor === 'cams'}
        <SecurityCamsModal
          feeds={gameSnapshot.camFeeds ??
            (STATION_MAP.cameras ?? []).map((cam) => ({
              ...cam,
              players: [],
              bodies: [],
            }))}
          sabotageActive={gameSnapshot.sabotageActive}
          onClose={closeMonitor}
        />
      {:else if activeMonitor === 'admin'}
        <AdminMapModal
          roomCounts={gameSnapshot.adminCounts ?? {}}
          onClose={closeMonitor}
        />
      {/if}
    </section>
  {:else if !connection && !demoMode}
    <HomeScreen
      bind:name
      bind:codeInput
      {color}
      {status}
      {publicLobbies}
      {isFullscreen}
      onChooseColor={chooseHomeColor}
      onConnect={connect}
      onStartDemo={startDemoLobby}
      onOpenSettings={() => openSettings('themes')}
      onToggleFullscreen={toggleFullscreen}
    />
  {:else}
    <LobbyScreen
      {code}
      {demoMode}
      {isHost}
      {me}
      {players}
      bind:gameSettings
      bind:privateRoom
      bind:demoRoleChoice
      {chat}
      bind:chatDraft
      {status}
      {isFullscreen}
      {rttMs}
      {transportMode}
      onCopyInvite={copyInvite}
      onShareInvite={shareInvite}
      onChooseColor={chooseColor}
      onSync={sync}
      onKick={(target) => sendAction('kick', { target })}
      onStartGame={startGame}
      onToggleReady={toggleReady}
      onSendChat={sendChat}
      onOpenSettings={() => openSettings('themes')}
      onOpenNetwork={() => openSettings('network')}
      onToggleFullscreen={toggleFullscreen}
      onExit={exitRoom}
    />
  {/if}

  {#if settingsOpen}
    <SettingsModal
      {prefs}
      {volume}
      initialTab={settingsTab}
      diagnostics={liveDiagnostics ?? (connection && !demoMode ? connection.getDiagnostics() : null)}
      {rttMs}
      {demoMode}
      onReconnect={() => {
        setRelayConnectivity('online');
        connection?.reconnect();
        liveDiagnostics = connection?.getDiagnostics() ?? null;
      }}
      onNetworkSettingsChanged={() => {
        if (connection && !demoMode) {
          connection.reconnect();
          liveDiagnostics = connection.getDiagnostics();
        }
      }}
      onUpdatePrefs={updatePrefs}
      onUpdateVolume={updateVolume}
      onClose={() => (settingsOpen = false)}
    />
  {/if}

  <footer>
    <span>THE SKELD</span><span>14-ROOM STARSHIP · WEBRTC P2P</span><span>BUILD {CLIENT_VERSION}</span>
  </footer>
</main>
