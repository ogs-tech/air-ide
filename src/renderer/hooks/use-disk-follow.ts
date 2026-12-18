import { useState } from 'react';
import { reconcileWithDisk } from '../lib/customization-file/reconcile.js';

export interface DiskFollowOptions {
  /** The text the page opened with. */
  initial: string;
  /** The text the list holds now; `undefined` when the item is not listed. */
  disk: string | undefined;
  mine: string;
  base: string;
  /** Show the disk text as the saved one. */
  take: (disk: string) => void;
  /** Keep the editor's text, now unsaved relative to the disk. */
  rebase: (disk: string) => void;
}

export interface DiskFollow {
  /** Both sides changed: the person picks. */
  conflict: boolean;
  reload: () => void;
  keep: () => void;
  dismiss: () => void;
}

/** Keeps an open page in step with its file, adjusting state while rendering, as React advises for a changed prop. */
export function useDiskFollow({ initial, disk, mine, base, take, rebase }: DiskFollowOptions): DiskFollow {
  const [seen, setSeen] = useState(initial);
  const [pending, setPending] = useState<string | null>(null);

  if (disk !== undefined && disk !== seen) {
    setSeen(disk);
    const next = reconcileWithDisk({ mine, base, seen, disk });
    setPending(next.kind === 'conflict' ? next.disk : null);
    if (next.kind === 'reload') take(next.text);
  }

  const settle = (apply: (disk: string) => void) => (): void => {
    if (pending !== null) apply(pending);
    setPending(null);
  };
  return { conflict: pending !== null, reload: settle(take), keep: settle(rebase), dismiss: () => setPending(null) };
}
