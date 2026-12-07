# GaslightTogether

GaslightTogether is an original, static browser game about a crew trying to keep a remote station running while hidden impostors sabotage it. It uses no Innersloth assets or trademarks and requires no app-owned server, API key, account, or paid service.

## Run locally

Requires Node.js 22 or newer and npm.

```sh
npm ci
npm run dev
npm test
npm run build
npm run lint
```

Open the Vite URL in four tabs or browser profiles to host a match. Trystero connects browsers through public signaling relays; use separate profiles if the browser shares identity across tabs. Public lobby discovery runs automatically. A room link uses the hash route `#/join/ABCDE` and can be copied from the lobby.

Move with WASD or arrow keys, click or tap to walk, and use the on-screen directional pad on touch screens. Callsign and interface tone volume are saved in local storage.

## Deploy to GitHub Pages

The workflow at `.github/workflows/deploy.yml` runs tests and builds on pushes to `main`, then publishes `dist/` with GitHub Pages. In repository settings, choose **Pages → Build and deployment → GitHub Actions**. Vite uses `/GaslightTogether/` as the production base and the game uses hash links, so deep links do not need a server fallback.

## Architecture

- `src/game/` contains the host simulation, movement and collision rules, roles, tasks, kills, meetings, votes, and win checks.
- `src/net/` wraps Trystero rooms, validates message unions, runs the authoritative host simulation, heartbeats, and expiring public lobby announcements.
- `src/render/` draws the station and crew with PixiJS; it interpolates snapshots and predicts local movement. `src/ui/` contains the separate Svelte lobby, HUD, meeting panel, and task mini-games.
- `src/maps/station.json` defines the map in tile units. `src/assets/` is reserved for optional local assets; current art is drawn in code.

PixiJS is used instead of Phaser because the MVP needs a small 2D canvas scene with custom geometry, and Pixi keeps the renderer focused while Svelte owns menus and HUD state.

## Add a map or task

For a map, add a JSON file under `src/maps/` with `tileSize`, `width`, `height`, `rooms`, `walkable`, `walls`, `tasks`, and `vents`, then export it from `src/game/map.ts`. Coordinates are tile coordinates. Task records need unique `id`, `name`, `room`, `type`, `x`, and `y` fields. The task UI currently supports `wires`, `download`, `sequence`, `calibrate`, and `card`; add the interaction to `src/ui/TaskPanel.svelte` and keep server-side assignment, range, and completion checks in `src/game/rules.ts`.

## Networking limits

The lobby creator is authoritative and sends each peer private role/task data plus a snapshot filtered to that peer's vision. Signaling uses Trystero's public Nostr relays and WebRTC uses the public STUN list in `src/net/config.ts` (including port 3478/80 and 19302 endpoints). When restrictive NATs or open Wi-Fi networks block direct UDP peer-to-peer WebRTC connections, `GaslightTogether` automatically falls back to encrypted ephemeral Nostr WebSocket relay transport (`wss://` on port 443), with pairwise P2P ECDH encryption for private role and snapshot packets; operators can also configure a TURN server in `src/net/config.ts` for direct WebRTC relay if desired. Relay availability and WebSocket filtering on locked-down captive portals can still affect connectivity. Short interface tones are synthesized locally; there is no music or voice chat.

## Checks

`npm test` covers role assignment, movement, collision, kill range/cooldown, task validation, meeting/vote rules, and win conditions. Automated tests do not simulate public relay availability or browser-to-browser NAT traversal; test those manually with multiple tabs on the deployed HTTPS site.
