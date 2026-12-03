import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  base: process.env.GITHUB_ACTIONS ? '/GaslightTogether/' : '/',
  plugins: [svelte()],
  test: { environment: 'node' },
});
