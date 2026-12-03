<script lang="ts">
  import { connectLobby, createRoomCode, type LobbyConnection, type PeerData } from '../net/lobby';
  import { CLIENT_VERSION } from '../net/config';
  import type { LobbyPlayer } from '../net/protocol';

  const palette = ['#f06b55', '#4cc9a5', '#f3bd55', '#8e83f5', '#55b9e8', '#e77ec5', '#9cce69', '#e4e6df', '#c5885c', '#6685d9'];
  let name = $state(localStorage.getItem('starfall-name') ?? 'Pilot');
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

  function apply(message: PeerData, sender: string) {
    if (message.type === 'hello') {
      if (message.version !== CLIENT_VERSION) {
        connection?.send({ type: 'error', detail: 'Version mismatch. Refresh to update.' }, sender);
        return;
      }
      if (!players.some((p) => p.id === sender)) {
        players = [...players, { id: sender, name: String(message.name).slice(0, 18), color: String(message.color), ready: false, host: false }];
      }
      sync();
    } else if (message.type === 'lobby' && !isHost && Array.isArray(message.players)) {
      players = message.players as unknown as LobbyPlayer[];
    } else if (message.type === 'welcome') {
      me = String(message.id);
    } else if (message.type === 'error') {
      status = String(message.detail);
    } else if (message.type === 'chat') {
      chat = [...chat.slice(-30), { name: String(message.name), text: String(message.text) }];
    }
  }

  function sync() {
    if (!connection) return;
    connection.send({ type: 'lobby', players: players as unknown as import('trystero').JsonValue, hostId: connection.id, code });
  }

  async function connect(host: boolean, requested?: string) {
    if (connection) await connection.leave();
    name = name.trim().slice(0, 18) || 'Pilot';
    localStorage.setItem('starfall-name', name);
    const roomCode = requested?.toUpperCase() ?? createRoomCode();
    status = 'Connecting to public signaling relays…';
    try {
      connection = await connectLobby(roomCode);
      code = roomCode;
      me = connection.id;
      isHost = host;
      players = [{ id: connection.id, name, color, ready: true, host }];
      connection.onMessage(apply);
      connection.onPeerJoin((peer) => {
        status = 'Player connected';
        if (isHost) sync();
        else connection?.send({ type: 'hello', version: CLIENT_VERSION, name, color }, peer);
      });
      connection.onPeerLeave((peer) => {
        if (isHost) {
          players = players.filter((player) => player.id !== peer);
          sync();
        }
      });
      if (!host) connection.send({ type: 'hello', version: CLIENT_VERSION, name, color });
      location.hash = `join/${roomCode}`;
      status = host ? 'Room open — invite your crew' : 'Connected — waiting for lobby state';
    } catch (error) {
      status = error instanceof Error ? `Connection failed: ${error.message}` : 'Connection failed. Check your network.';
    }
  }

  function sendChat(event: SubmitEvent) {
    event.preventDefault();
    const text = chatDraft.trim().slice(0, 240);
    if (!text || !connection) return;
    connection.send({ type: 'chat', name, text });
    chat = [...chat.slice(-30), { name: `${name} (you)`, text }];
    chatDraft = '';
  }

  function copyInvite() {
    void navigator.clipboard.writeText(`${location.origin}${location.pathname}#/join/${code}`);
    status = 'Invite link copied';
  }

  function exitRoom() {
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
  <title>{code ? `Crew ${code} · Starfall Protocol` : 'Starfall Protocol'}</title>
</svelte:head>

<main class="shell">
  <div class="starfield" aria-hidden="true"></div>
  {#if !connection}
    <section class="home panel">
      <div class="brand-mark"><span></span><i></i></div>
      <p class="eyebrow">A SOCIAL DEDUCTION GAME</p>
      <h1>STARFALL<br /><em>PROTOCOL</em></h1>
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
      <div class="manifest-title"><span>ON STATION</span><span>{players.length} / 10</span></div>
      <div class="roster">
        {#each players as player (player.id)}
          <div class="player"><span class="avatar" style={`--player:${player.color}`}></span><span class="player-name">{player.name}{player.id === me ? ' (you)' : ''}</span>{#if player.host}<span class="tag">HOST</span>{/if}<span class="ready">{player.ready ? 'READY' : 'AWAY'}</span></div>
        {/each}
        {#each Array.from({ length: Math.max(0, 4 - players.length) }, (_, index) => index) as slot (slot)}
          <div class="player empty"><span class="avatar"></span><span>Awaiting signal…</span></div>
        {/each}
      </div>
      <div class="lobby-bottom">
        <div class="chatbox"><div class="manifest-title"><span>CREW COMMS</span><span>LOCAL LINK</span></div><div class="chat-log">{#each chat as line, index (`${line.name}-${index}`)}<p><b>{line.name}</b> {line.text}</p>{:else}<p class="muted">A quiet channel. Say hello.</p>{/each}</div><form onsubmit={sendChat}><input bind:value={chatDraft} maxlength="240" placeholder="Transmit a message…" /><button aria-label="Send message">↗</button></form></div>
        <div class="launch-card"><p class="eyebrow">{isHost ? 'COMMANDER ACCESS' : 'AWAITING COMMANDER'}</p><p>{isHost ? 'Gather your crew before launch.' : 'The host will begin when everyone is ready.'}</p><button class="primary" disabled={!isHost || players.length < 2} onclick={() => (status = 'Game systems coming online soon')}>{isHost ? 'LAUNCH MISSION' : 'STANDING BY'} <span>↗</span></button><button class="text-button" onclick={() => (status = 'Ready check sent')}>I’M READY</button></div>
      </div>
      <p class="status">● {status}</p>
    </section>
  {/if}
  <footer><span>SP / 01</span><span>DEEP SPACE IS A TEAM SPORT</span><span>BUILD {CLIENT_VERSION}</span></footer>
</main>
