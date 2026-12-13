import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };
// One id per build (or dev-server start). The app carries it in its bundle and /version.json carries the deployed one;
// when they differ, a newer build is live and the app offers to reload (src/lib/update.ts).
const BUILD_ID = `${version}+${Date.now().toString(36)}`;
const versionJson = () => JSON.stringify({ version, build: BUILD_ID });

/** /version.json: emitted into every build, and served by the dev server too. */
function versionFile(): Plugin {
  return {
    name: 'version-file',
    configureServer(server) {
      server.middlewares.use('/version.json', (_req, res) => {
        res.setHeader('content-type', 'application/json');
        res.setHeader('cache-control', 'no-store');
        res.end(versionJson());
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: versionJson() });
    },
  };
}

// When running inside Tauri, TAURI_ENV_PLATFORM is set by the CLI.
const isTauri = !!process.env.TAURI_ENV_PLATFORM;

/** Dev server only: the iPhone 17 device frame at /dev/iphone-17 (never part of a build). */
function deviceFrame(): Plugin {
  return {
    name: 'iphone-17-frame',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/dev/iphone-17', (_req, res) => {
        res.setHeader('content-type', 'text/html; charset=utf-8');
        res.setHeader('cache-control', 'no-store');
        res.end(readFileSync(new URL('./dev/iphone-17.html', import.meta.url), 'utf8'));
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), deviceFrame(), versionFile()],
  define: { __APP_VERSION__: JSON.stringify(version), __APP_BUILD__: JSON.stringify(BUILD_ID) },
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    host: process.env.TAURI_DEV_HOST || false,
    // During `npm run dev`, forward API calls to the Rust server.
    proxy: { '/api': 'http://localhost:8080' },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_'],
  build: {
    target: isTauri ? 'safari15' : 'es2020',
    outDir: 'dist',
    sourcemap: false,
  },
});
