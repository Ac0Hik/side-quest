import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Which code a device is running: the commit (GitHub Actions sets GITHUB_SHA)
// and when the build was made.
function commit(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}

// The release version (major.minor.patch) lives in package.json.
const version: string = JSON.parse(readFileSync('package.json', 'utf8')).version;

// Relative base so the same build works at a domain root and under a
// GitHub Pages project path (https://user.github.io/repo/).
export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __BUILD_SHA__: JSON.stringify(commit()),
    __BUILD_TIME__: JSON.stringify(Date.now()),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon.svg'],
      manifest: {
        name: 'Skill Tracker',
        short_name: 'Quest log',
        description: 'A personal quest log for the skills I am learning.',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'any',
        background_color: '#0E1016',
        theme_color: '#0E1016',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['tests/setup.ts'],
    // App flows take 2–4s of typing and clicking, and the skill checker test starts
    // Python many times; under a full parallel run either can pass the 5s default.
    testTimeout: 20_000,
  },
});
