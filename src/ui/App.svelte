<script lang="ts">
  import { onMount } from 'svelte';
  import { setRelayConnectivity } from 'trystero';
  import { connectLobby, createRoomCode, type LobbyConnection, type PeerData } from '../net/lobby';
  import { CLIENT_VERSION } from '../net/config';
  import { isClientMessage, isServerMessage, type LobbyPlayer, type ServerMessage } from '../net/protocol';
  import { GameHost } from '../net/gameHost';
  import GameCanvas from '../render/GameCanvas.svelte';
  import TaskPanel from './TaskPanel.svelte';
  import { STATION_MAP, type TaskPoint } from '../game/map';
  import { DEFAULT_SETTINGS } from '../game/defaults';
  import type { GameSettings } from '../game/types';
  import { attachDiscovery, type PublicListing } from '../net/discovery';
  import { getSoundVolume, playUiTone, setSoundVolume } from './sound';

  const palette = ['#f06b55', '#4cc9a5', '#f3bd55', '#8e83f5', '#55b9e8', '#e77ec5', '#9cce69', '#e4e6df', '#c5885c', '#6685d9'];
  let name = $state(localStorage.getItem('gaslighttogether-name') ?? 'Pilot');
  let codeInput = $state(location.hash.match(/join\/([A-Z0-9]{5})/i)?.[1] ?? '');
  let code = $state('');
  let color = $state(palette[0]);
  let connection = $state<LobbyConnection | null>(null);
  let players = $state<LobbyPlayer[]>([]);
  let status = $state('Ready to connect');
  let isHost = $state(false);
  let me = $state('');
  let chat = $state<{ name: string; text: string }[]>([]);
  let chatDraft = $state('');
  let gameSnapshot = $state<Extract<ServerMessage, { type: 'snapshot' }> | null>(null);
  let ownRole = $state<'crew' | 'impostor' | null>(null);
  let simulation: GameHost | null = null;
  let inputSequence = 0;
  let assignedTasks = $state<string[]>([]);
  let taskOpen = $state<TaskPoint | null>(null);
  let localCompleted = $state<string[]>([]);
  let hostPeerId = '';
  let gameSettings = $state<GameSettings>({ ...DEFAULT_SETTINGS });
  let privateRoom = $state(false);
  let heartbeat: number | undefined;
  let lastPong = Date.now();
  let lastLocalChat = 0;
  let lastRecovery = 0;
  let volume = $state(getSoundVolume());
  let kickedPeers = $state<string[]>([]);
  let publicLobbies = $state<PublicListing[]>([]);
  let directory: ReturnType<typeof attachDiscovery> | null = null;

  onMount(() => {
    directory = attachDiscovery((entries) => (publicLobbies = entries));
    const invitedCode = location.hash.match(/join\/([A-Z0-9]{5})/i)?.[1];
    if (invitedCode) void connect(false, invitedCode);
    return () => { void directory?.close(); };
  });

  function apply(message: PeerData, sender: string) {
    if (isHost && kickedPeers.includes(sender)) return;
    const selfMessage = sender === connection?.id;
    if (!selfMessage && (isHost ? !isClientMessage(message) : !isServerMessage(message))) return;
    if (message.type === 'ping' && !isHost) {
      connection?.send({ type: 'pong', sentAt: Number(message.sentAt) }, sender);
      return;
    }
    if (message.type === 'pong') {
      lastPong = Date.now();
      return;
    }
    if (isHost && sender !== connection?.id && message.type !== 'hello') simulation?.receive(sender, message);
    if (isHost && message.type === 'ready') sync();
    if (message.type === 'hello') {
      if (simulation?.getState()) {
        connection?.send({ type: 'error', reason: 'started', detail: 'The mission has already launched.' }, sender);
        return;
      }
      if (message.version !== CLIENT_VERSION) {
        connection?.send({ type: 'error', reason: 'version', detail: 'Version mismatch. Refresh to update.' }, sender);
        return;
      }
      if (players.length >= gameSettings.maxPlayers) {
        connection?.send({ type: 'error', reason: 'full', detail: 'This room is full.' }, sender);
        return;
      }
      if (!players.some((p) => p.id === sender)) {
        const availableColor = palette.find((swatch) => !players.some((player) => player.color === swatch)) ?? palette[players.length % palette.length]!;
        players = [...players, { id: sender, name: String(message.name).trim().slice(0, 18) || 'Pilot', color: availableColor, ready: false, host: false }];
      }
      sync();
    } else if (message.type === 'lobby' && !isHost && Array.isArray(message.players)) {
      players = message.players as unknown as LobbyPlayer[];
      hostPeerId = String(message.hostId);
      if (message.settings && typeof message.settings === 'object') gameSettings = message.settings as unknown as GameSettings;
      if (gameSnapshot?.phase === 'ended') { gameSnapshot = null; ownRole = null; assignedTasks = []; }
    } else if (message.type === 'welcome') {
      me = String(message.id);
    } else if (message.type === 'error') {
      status = String(message.detail);
      if (message.reason === 'kicked') {
        void connection?.leave();
        connection = null;
        gameSnapshot = null;
        code = '';
      }
    } else if (message.type === 'chat') {
      chat = [...chat.slice(-30), { name: String(message.name), text: String(message.text) }];
    } else if (message.type === 'role') {
      ownRole = message.role as 'crew' | 'impostor';
      assignedTasks = Array.isArray(message.tasks) ? message.tasks as string[] : [];
    } else if (message.type === 'snapshot') {
      gameSnapshot = message as unknown as Extract<ServerMessage, { type: 'snapshot' }>;
      localCompleted = gameSnapshot.ownCompletedTasks;
    } else if (message.type === 'host-left') {
      status = String(message.detail);
      gameSnapshot = null;
    }
  }

  function startGame() {
    if (!connection || !isHost) return;
    simulation ??= new GameHost(connection.id, () => players, (message, target) => connection?.send(message as unknown as PeerData, target), () => gameSettings);
    simulation.onSnapshot((message) => apply(message as unknown as PeerData, connection?.id ?? ''));
    simulation.onRole((message) => apply(message as unknown as PeerData, connection?.id ?? ''));
    if (simulation.start()) { status = 'Mission launched'; announceRoom(); }
    else status = 'At least four crew are needed to launch.';
  }

  function returnToLobby() {
    if (!isHost || !simulation) { exitRoom(); return; }
    simulation.reset();
    gameSnapshot = null;
    ownRole = null;
    assignedTasks = [];
    localCompleted = [];
    sync();
  }

  function move(dx: number, dy: number) {
    const command = { type: 'input', dx, dy, seq: ++inputSequence } as const;
    if (!connection) return;
    if (isHost) simulation?.receive(connection.id, command as unknown as PeerData);
    else connection.send(command);
  }

  function sendAction(action: string, extra: Record<string, unknown> = {}) {
    if (!connection) return;
    playUiTone(action === 'kill' || action === 'sabotage' ? 180 : 560);
    if (isHost && action === 'kick' && typeof extra.target === 'string') {
      const target = extra.target;
      kickedPeers = [...kickedPeers, target];
      connection.send({ type: 'error', reason: 'kicked', detail: 'The host removed you from this room.' }, target);
      players = players.filter((player) => player.id !== target);
      simulation?.removePlayer(target);
      sync();
      return;
    }
    const message = { type: 'action', action, ...extra } as unknown as PeerData;
    if (isHost) simulation?.receive(connection.id, message);
    else connection.send(message);
  }

  function myPosition() {
    return gameSnapshot?.players.find((player) => player.id === gameSnapshot?.selfId);
  }

  function distanceTo(x: number, y: number) {
    const position = myPosition();
    return position ? Math.hypot(position.x - x * 32, position.y - y * 32) : Infinity;
  }

  function nearbyTask() {
    return STATION_MAP.tasks.find((task) => assignedTasks.includes(task.id) && !localCompleted.includes(task.id) && distanceTo(task.x, task.y) < 60) ?? null;
  }

  function nearestTarget() {
    const self = myPosition();
    if (!self || !gameSnapshot) return null;
    return gameSnapshot.players.filter((player) => player.id !== self.id && player.alive).map((player) => ({ player, distance: Math.hypot(player.x - self.x, player.y - self.y) })).filter(({ distance }) => distance < 52).sort((a, b) => a.distance - b.distance)[0]?.player ?? null;
  }

  function nearbyBody() {
    const self = myPosition();
    if (!self || !gameSnapshot) return null;
    return gameSnapshot.bodies.map((body) => ({ body, distance: Math.hypot(body.x - self.x, body.y - self.y) })).filter(({ distance }) => distance < 60).sort((a, b) => a.distance - b.distance)[0]?.body ?? null;
  }

  function nearbyVent() {
    return STATION_MAP.vents.filter((vent) => distanceTo(vent.x, vent.y) < 48).sort((a, b) => distanceTo(a.x, a.y) - distanceTo(b.x, b.y))[0] ?? null;
  }

  function sync() {
    if (!connection) return;
    connection.send({ type: 'lobby', players: players as unknown as import('trystero').JsonValue, hostId: connection.id, code, settings: gameSettings as unknown as import('trystero').JsonValue, private: privateRoom } as unknown as PeerData);
    announceRoom();
  }

  function announceRoom() {
    directory?.announce(connection && isHost && !privateRoom ? { code, name: `${name}'s crew`, players: players.length, maxPlayers: gameSettings.maxPlayers, inGame: Boolean(simulation?.getState()) } : null);
  }

  async function connect(host: boolean, requested?: string) {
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
      players = [{ id: connection.id, name, color, ready: true, host }];
      simulation = host ? new GameHost(connection.id, () => players, (message, target) => connection?.send(message as unknown as PeerData, target), () => gameSettings) : null;
      connection.onMessage(apply);
      connection.onPeerJoin((peer) => {
        status = 'Player connected';
        if (isHost) sync();
        else connection?.send({ type: 'hello', version: CLIENT_VERSION, name, color }, peer);
      });
      connection.onPeerLeave((peer) => {
        if (isHost) {
          simulation?.removePlayer(peer);
          players = players.filter((player) => player.id !== peer);
          sync();
        } else if (peer === hostPeerId) {
          status = 'Host left. This mission has ended.';
          gameSnapshot = null;
        }
      });
      connection.onError((detail) => { status = `Network issue: ${detail}`; });
      heartbeat = window.setInterval(() => {
        if (!connection) return;
        if (Date.now() - lastPong > 18_000) {
          status = 'Connection delayed; retrying public relay signaling…';
          if (Date.now() - lastRecovery > 20_000) {
            lastRecovery = Date.now();
            setRelayConnectivity('online');
          }
        }
        connection.send({ type: 'ping', sentAt: Date.now() });
      }, 5_000);
      if (!host) connection.send({ type: 'hello', version: CLIENT_VERSION, name, color });
      location.hash = `join/${roomCode}`;
      status = host ? 'Room open — invite your crew' : 'Connected — waiting for lobby state';
      announceRoom();
    } catch (error) {
      status = error instanceof Error ? `Connection failed: ${error.message}` : 'Connection failed. Check your network.';
    }
  }

  function sendChat(event: SubmitEvent) {
    event.preventDefault();
    const text = chatDraft.trim().slice(0, 240);
    if (!text || !connection) return;
    if (Date.now() - lastLocalChat < 800) return;
    lastLocalChat = Date.now();
    if (isHost) simulation?.receive(connection.id, { type: 'chat', name, text });
    else {
      connection.send({ type: 'chat', name, text }, hostPeerId || undefined);
    }
    chatDraft = '';
  }

  function copyInvite() {
    void navigator.clipboard.writeText(`${location.origin}${location.pathname}#/join/${code}`);
    status = 'Invite link copied';
  }

  function exitRoom() {
    if (isHost && connection) connection.send({ type: 'host-left', detail: 'The host ended the mission. This room is closed.' });
    simulation?.stop();
    if (heartbeat !== undefined) window.clearInterval(heartbeat);
    heartbeat = undefined;
    void connection?.leave();
    connection = null;
    players = [];
    code = '';
    isHost = false;
    chat = [];
    location.hash = '';
  }
</script>

<svelte:head>
  <title>{code ? `Crew ${code} · GaslightTogether` : 'GaslightTogether'}</title>
</svelte:head>

<main class="shell">
  <div class="starfield" aria-hidden="true"></div>
  {#if gameSnapshot}
    <section class="game-screen">
      <header class="game-header"><div><p class="eyebrow">DRIFT STATION · {code}</p><h2>{gameSnapshot.phase === 'ended' ? 'MISSION COMPLETE' : 'STAY ON COURSE'}</h2></div><div class="role-chip" class:impostor={ownRole === 'impostor'}>{ownRole === 'impostor' ? 'IMPOSTOR' : 'CREW'}</div><div class="task-readout"><span>SHARED TASKS</span><strong>{gameSnapshot.tasksDone} / {gameSnapshot.tasksTotal}</strong><div class="progress"><i style={`--progress:${gameSnapshot.tasksTotal ? (gameSnapshot.tasksDone / gameSnapshot.tasksTotal) * 100 : 0}%`}></i></div></div></header>
      <div class="game-layout">
        <div class="game-board">
          <GameCanvas snapshot={{ players: gameSnapshot.players, bodies: gameSnapshot.bodies, selfId: gameSnapshot.selfId, vision: gameSnapshot.vision, visionScale: gameSnapshot.visionScale, speed: gameSnapshot.speed, input: { x: gameSnapshot.input.x, y: gameSnapshot.input.y } }} onMove={move} />
          <div class="map-label">WASD / ARROWS TO MOVE · TAP TO WALK</div>
          {#if gameSnapshot.phase === 'ended'}
            <div class="end-overlay"><p class="eyebrow">MISSION RESULT</p><h3>{gameSnapshot.winner === 'crew' ? 'STATION SECURED' : 'CREW LOST'}</h3><p>{gameSnapshot.message}</p>{#each gameSnapshot.revealedRoles ?? [] as revealed (revealed.id)}<p class="role-result">{players.find((player) => player.id === revealed.id)?.name ?? revealed.id}: {revealed.role.toUpperCase()}</p>{/each}<button class="secondary" onclick={returnToLobby}>{isHost ? 'BACK TO LOBBY' : 'LEAVE ROOM'}</button></div>
          {/if}
          {#if gameSnapshot.meeting && gameSnapshot.phase !== 'ended'}
            {@const meetingInfo = gameSnapshot.meeting}
            <div class="meeting-overlay"><p class="eyebrow">EMERGENCY SESSION</p><h3>{meetingInfo.phase.toUpperCase()}</h3><p>{gameSnapshot.message}</p>
              {#if meetingInfo.phase === 'discussion'}<form onsubmit={sendChat}><input bind:value={chatDraft} maxlength="240" placeholder="Speak to the crew…" /><button>TRANSMIT</button></form>{:else if meetingInfo.phase === 'voting'}<div class="vote-list">{#each meetingInfo.players.filter((player) => player.alive) as voter (voter.id)}<button disabled={!meetingInfo.players.find((player) => player.id === gameSnapshot?.selfId)?.alive} onclick={() => sendAction('vote', { vote: voter.id })}><span class="avatar" style={`--player:${voter.color}`}></span>{voter.name}{meetingInfo.votes[voter.id] ? ' · VOTED' : ''}</button>{/each}<button class="skip-vote" onclick={() => sendAction('vote', { vote: 'skip' })}>SKIP VOTE</button></div>{:else}<p>Vote result will be revealed shortly.</p>{/if}
            </div>
          {/if}
        </div>
        <aside class="game-rail">
          <div class="objectives"><p class="eyebrow">CURRENT OBJECTIVE</p><h3>{gameSnapshot.message}</h3><p>{ownRole === 'impostor' ? 'Blend in, sabotage systems, and eliminate the crew.' : 'Complete your assigned systems work and stay alert.'}</p></div>
          {#if gameSnapshot.phase === 'playing'}
            {#if ownRole === 'crew' && nearbyTask()}<button class="action-button" onclick={() => (taskOpen = nearbyTask())}>DO TASK · {nearbyTask()?.name}</button>{/if}
            {#if ownRole === 'impostor' && nearestTarget()}<button class="action-button danger" onclick={() => sendAction('kill', { target: nearestTarget()?.id })}>ELIMINATE · {nearestTarget()?.name}</button>{/if}
            {#if ownRole === 'impostor' && nearbyVent()}<button class="action-button" onclick={() => sendAction('vent', { target: nearbyVent()?.id })}>ENTER VENT</button>{/if}
            {#if ownRole === 'impostor'}<button class="action-button danger" onclick={() => sendAction('sabotage')}>SABOTAGE LIGHTS</button>{/if}
            {#if ownRole === 'crew' && gameSnapshot.sabotageEndsAt}<button class="action-button" onclick={() => sendAction('restore')}>RESTORE POWER</button>{/if}
            {#if nearbyBody()}<button class="action-button" onclick={() => sendAction('report', { target: nearbyBody()?.id })}>REPORT BODY</button>{/if}
            <button class="action-button" onclick={() => sendAction('emergency')}>CALL MEETING</button>
          {/if}
          <div class="touch-pad"><span>MOVE</span><div class="pad-row"><button onpointerdown={() => move(0, -1)} onpointerup={() => move(0, 0)} onpointercancel={() => move(0, 0)}>↑</button></div><div class="pad-row"><button onpointerdown={() => move(-1, 0)} onpointerup={() => move(0, 0)} onpointercancel={() => move(0, 0)}>←</button><button onpointerdown={() => move(0, 1)} onpointerup={() => move(0, 0)} onpointercancel={() => move(0, 0)}>↓</button><button onpointerdown={() => move(1, 0)} onpointerup={() => move(0, 0)} onpointercancel={() => move(0, 0)}>→</button></div></div>
          <button class="exit" onclick={exitRoom}>LEAVE MISSION ↗</button>
        </aside>
      </div>
      {#if taskOpen}<TaskPanel task={taskOpen} onClose={() => (taskOpen = null)} onComplete={(taskId) => sendAction('task', { taskId })} />{/if}
    </section>
  {:else if !connection}
    <section class="home panel">
      <div class="brand-mark"><span></span><i></i></div>
      <p class="eyebrow">A SOCIAL DEDUCTION GAME</p>
      <h1>GASLIGHT<br /><em>TOGETHER</em></h1>
      <p class="intro">Something is moving through the dark.<br />Keep the station running. Trust your instincts.</p>
      <label class="field-label" for="pilot-name">CALLSIGN</label>
      <input id="pilot-name" maxlength="18" bind:value={name} placeholder="Enter a callsign" />
      <div class="color-label">SUIT COLOR</div>
      <div class="colors" aria-label="Choose suit color">
        {#each palette as swatch (swatch)}
          <button class:selected={swatch === color} style={`--swatch:${swatch}`} aria-label={`Select ${swatch}`} onclick={() => (color = swatch)}></button>
        {/each}
      </div>
      <button class="primary" onclick={() => connect(true)}>CREATE A ROOM <span>↗</span></button>
      <div class="join-row">
        <input bind:value={codeInput} maxlength="5" placeholder="ROOM CODE" aria-label="Room code" oninput={() => (codeInput = codeInput.toUpperCase())} />
        <button class="secondary" disabled={codeInput.trim().length !== 5} onclick={() => connect(false, codeInput)}>JOIN</button>
      </div>
      <label class="volume-setting" for="interface-volume"><span>INTERFACE AUDIO</span><strong>{Math.round(volume * 100)}%</strong></label><input id="interface-volume" class="volume-slider" type="range" min="0" max="1" step="0.01" bind:value={volume} oninput={() => setSoundVolume(volume)} />
      <div class="public-browser"><div class="manifest-title"><span>PUBLIC ROOMS</span><span>{publicLobbies.length} LIVE</span></div>{#each publicLobbies as listing (listing.code)}<button class="public-room" onclick={() => connect(false, listing.code)} disabled={listing.inGame || listing.players >= listing.maxPlayers}><span><b>{listing.name}</b><small>{listing.version === CLIENT_VERSION ? (listing.inGame ? 'MISSION IN PROGRESS' : 'OPEN CREW') : 'VERSION MISMATCH'}</small></span><strong>{listing.players}/{listing.maxPlayers}</strong><i>JOIN ↗</i></button>{:else}<p class="muted">Listening for open rooms on public relays…</p>{/each}</div>
      <p class="status">● {status}</p>
      <p class="network-note">PEER-TO-PEER · NO ACCOUNTS · NO SERVERS</p>
    </section>
  {:else}
    <section class="lobby panel">
      <header class="lobby-head">
        <div><p class="eyebrow">CREW MANIFEST</p><h2>ROOM <em>{code}</em></h2></div>
        <button class="exit" onclick={exitRoom}>LEAVE ↗</button>
      </header>
      <button class="invite" onclick={copyInvite}><span>INVITE LINK</span><strong>#{`/join/${code}`}</strong><b>↗</b></button>
      <details class="settings-panel"><summary>MISSION PARAMETERS · {isHost ? 'COMMANDER' : 'READ ONLY'}</summary><div class="settings-grid"><label>MAX CREW<select bind:value={gameSettings.maxPlayers} disabled={!isHost} onchange={sync}>{#each [4,5,6,7,8,9,10] as n (n)}<option value={n}>{n}</option>{/each}</select></label><label>IMPOSTORS<select bind:value={gameSettings.impostors} disabled={!isHost} onchange={sync}>{#each [1,2,3] as n (n)}<option value={n}>{n}</option>{/each}</select></label><label>KILL COOLDOWN<select bind:value={gameSettings.killCooldown} disabled={!isHost} onchange={sync}>{#each [15,20,24,30,40] as n (n)}<option value={n}>{n}s</option>{/each}</select></label><label>PLAYER SPEED<select bind:value={gameSettings.speed} disabled={!isHost} onchange={sync}>{#each [120,150,180,210] as n (n)}<option value={n}>{n}</option>{/each}</select></label><label>VISION RADIUS<select bind:value={gameSettings.vision} disabled={!isHost} onchange={sync}>{#each [150,210,270,330] as n (n)}<option value={n}>{n}</option>{/each}</select></label><label>TASKS EACH<select bind:value={gameSettings.taskCount} disabled={!isHost} onchange={sync}>{#each [3,4,5,6,7] as n (n)}<option value={n}>{n}</option>{/each}</select></label><label>DISCUSSION<select bind:value={gameSettings.discussionSeconds} disabled={!isHost} onchange={sync}>{#each [15,30,45,60] as n (n)}<option value={n}>{n}s</option>{/each}</select></label><label>VOTING<select bind:value={gameSettings.votingSeconds} disabled={!isHost} onchange={sync}>{#each [20,30,45,60] as n (n)}<option value={n}>{n}s</option>{/each}</select></label><label class="toggle"><input type="checkbox" bind:checked={privateRoom} disabled={!isHost} onchange={sync} /> PRIVATE ROOM</label><label class="toggle"><input type="checkbox" bind:checked={gameSettings.visionSabotage} disabled={!isHost} onchange={sync} /> LIGHTS SABOTAGE</label></div></details>
      <div class="manifest-title"><span>ON STATION</span><span>{players.length} / {gameSettings.maxPlayers}</span></div>
      <div class="roster">
        {#each players as player (player.id)}
          <div class="player"><span class="avatar" style={`--player:${player.color}`}></span><span class="player-name">{player.name}{player.id === me ? ' (you)' : ''}</span>{#if player.host}<span class="tag">HOST</span>{/if}<span class="ready">{player.ready ? 'READY' : 'AWAY'}</span>{#if isHost && player.id !== me}<button class="kick-button" onclick={() => sendAction('kick', { target: player.id })}>×</button>{/if}</div>
        {/each}
        {#each Array.from({ length: Math.max(0, 4 - players.length) }, (_, index) => index) as slot (slot)}
          <div class="player empty"><span class="avatar"></span><span>Awaiting signal…</span></div>
        {/each}
      </div>
      <div class="lobby-bottom">
        <div class="chatbox"><div class="manifest-title"><span>CREW COMMS</span><span>LOCAL LINK</span></div><div class="chat-log">{#each chat as line, index (`${line.name}-${index}`)}<p><b>{line.name}</b> {line.text}</p>{:else}<p class="muted">A quiet channel. Say hello.</p>{/each}</div><form onsubmit={sendChat}><input bind:value={chatDraft} maxlength="240" placeholder="Transmit a message…" /><button aria-label="Send message">↗</button></form></div>
        <div class="launch-card"><p class="eyebrow">{isHost ? 'COMMANDER ACCESS' : 'AWAITING COMMANDER'}</p><p>{isHost ? 'Gather your crew before launch.' : 'The host will begin when everyone is ready.'}</p><button class="primary" disabled={!isHost || players.length < 4} onclick={startGame}>{isHost ? (players.length < 4 ? 'NEED 4 CREW' : 'LAUNCH MISSION') : 'STANDING BY'} <span>↗</span></button><button class="text-button" onclick={() => { connection?.send({ type: 'ready', ready: true }); status = 'Ready check sent'; }}>I’M READY</button></div>
      </div>
      <p class="status">● {status}</p>
    </section>
  {/if}
  <footer><span>SP / 01</span><span>DEEP SPACE IS A TEAM SPORT</span><span>BUILD {CLIENT_VERSION}</span></footer>
</main>
