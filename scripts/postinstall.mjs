// Setup after install. First: node-pty ships its macOS `spawn-helper` without the executable bit.
// Written in Node so `npm install` also works in Windows shells.
import { chmodSync, cpSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

const prebuilds = join('node_modules', 'node-pty', 'prebuilds');

if (process.platform !== 'win32' && existsSync(prebuilds)) {
  for (const platform of readdirSync(prebuilds)) {
    const helper = join(prebuilds, platform, 'spawn-helper');
    if (existsSync(helper)) chmodSync(helper, 0o755);
  }
}

// Excalidraw loads its fonts at runtime; without a local copy it downloads them from esm.sh.
// Vite serves `public/` at the renderer root, so `window.EXCALIDRAW_ASSET_PATH` points here (see DrawingTab).
const excalidrawFonts = join('node_modules', '@excalidraw', 'excalidraw', 'dist', 'prod', 'fonts');
if (existsSync(excalidrawFonts)) {
  cpSync(excalidrawFonts, join('src', 'renderer', 'public', 'excalidraw', 'fonts'), { recursive: true });
}
