# Repository Guidelines

## Project Structure & Module Organization

This is a static Vite + Svelte game. Keep pure simulation and rules in `src/game/`, Trystero protocol and peer handling in `src/net/`, PixiJS drawing in `src/render/`, Svelte screens in `src/ui/`, and tile-coordinate map JSON in `src/maps/`. Optional local media belongs in `src/assets/`. Put unit tests beside the rules they cover (`*.test.ts`).

## Build, Test, and Development Commands

Run `npm ci` to install the lockfile, `npm run dev` for local play, `npm test` for Vitest, `npm run build` for strict Svelte/TypeScript checks and the production bundle, and `npm run lint` for ESLint. `npm run format` formats supported TypeScript, CSS, JSON, and documentation files. Run commands from the repository root.

## Coding Style & Naming Conventions

Use strict TypeScript, two-space indentation, single quotes in TypeScript, and descriptive camelCase identifiers. Keep game rules independent of browser and network APIs so Vitest can exercise them. Use discriminated message unions and validate network data at runtime. Keep map coordinates in tile units and validate gameplay actions on the host.

## Testing Guidelines

Add focused `*.test.ts` cases for changes to simulation rules, including invalid or boundary inputs. Run `npm test`, `npm run build`, and `npm run lint` before completing a milestone. Browser peer connections and GitHub Pages deployment still need manual verification.

## Commit & Pull Request Guidelines

The history has short descriptive subjects and no strict prefix convention. Use an imperative subject such as `Add meeting vote rules`. PRs should summarize user-visible changes, list test/build results, and describe any networking behavior that was not exercised across real browsers.

## Security & Configuration

Do not add credentials or backend services. Configure STUN/TURN endpoints only in `src/net/config.ts`; document the limitations of public relays and STUN when changing network behavior. Never include role secrets in broadcast snapshots.
