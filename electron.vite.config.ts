import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';

/** Dev-only renderer port — avoids clashing with other Vite apps on 5173. */
const DEV_RENDERER_PORT = 47173;

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: 'out/main',
      lib: {
        // The two bridge scripts run outside the app, spawned by the agent's CLI.
        entry: {
          index: resolve(__dirname, 'src/main/index.ts'),
          'review-hook': resolve(__dirname, 'src/main/bridge/review-hook-main.ts'),
          'mcp-server': resolve(__dirname, 'src/main/bridge/mcp-server-main.ts'),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: 'out/preload',
      lib: {
        entry: resolve(__dirname, 'src/preload/index.ts'),
        formats: ['cjs'],
        fileName: () => 'index.cjs',
      },
    },
  },
  renderer: {
    root: 'src/renderer',
    server: {
      port: DEV_RENDERER_PORT,
      strictPort: true,
    },
    build: {
      outDir: 'out/renderer',
      rollupOptions: {
        input: resolve(__dirname, 'src/renderer/index.html'),
      },
    },
    plugins: [react()],
  },
});
