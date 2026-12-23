import { watch, type FSWatcher } from 'node:fs';
import { join, sep } from 'node:path';
import type { FileWatcherHandle } from '../../application/ports/file-watcher-port.js';
import type { TreeWatcherPort } from '../../application/ports/tree-watcher-port.js';

/**
 * One native recursive watch per root (FSEvents on macOS), which holds no file descriptor per file.
 * chokidar held one for each, and past ~10k open descriptors every `spawn` in the app fails with EBADF.
 */
export class FsTreeWatcher implements TreeWatcherPort {
  watch(roots: string[], ignoredDirNames: readonly string[], onEntryChange: (absPath: string) => void): FileWatcherHandle {
    const ignored = new Set(ignoredDirNames);
    const watchers: FSWatcher[] = [];
    for (const root of roots) {
      try {
        const watcher = watch(root, { recursive: true }, (event, name) => {
          // `rename` is an entry appearing or disappearing; `change` is a content edit.
          if (event !== 'rename' || name === null) return;
          if (name.split(sep).some((segment) => ignored.has(segment))) return;
          onEntryChange(join(root, name));
        });
        watcher.on('error', (error) => console.error('[tree-watcher]', error));
        watchers.push(watcher);
      } catch (error) {
        console.error('[tree-watcher]', error);
      }
    }
    return {
      close: async () => {
        for (const watcher of watchers) watcher.close();
      },
    };
  }
}
