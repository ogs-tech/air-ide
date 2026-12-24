import { useSyncExternalStore } from 'react';
import type { Workspace } from '../../shared/workspace.js';

// Module-scoped: the offer is made from a management tab and must outlive it (removing a workspace closes the tab).

export interface WorkspaceUndoOffer {
  message: string;
  /** The record to put back. */
  before: Workspace;
  /** It was the open one, so undo opens it again. */
  reopen: boolean;
  /** The record lists a folder that is gone: restored, it cannot be the open workspace. */
  leavesMissing?: boolean;
}

let current: (WorkspaceUndoOffer & { key: number }) | null = null;
let offers = 0;
const listeners = new Set<() => void>();

const publish = (next: typeof current): void => {
  current = next;
  listeners.forEach((listener) => listener());
};

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Replaces any earlier offer: only the latest removal can be undone. */
export function offerWorkspaceUndo(offer: WorkspaceUndoOffer): void {
  publish({ ...offer, key: ++offers });
}

export function clearWorkspaceUndo(): void {
  if (current !== null) publish(null);
}

export function useWorkspaceUndoOffer(): (WorkspaceUndoOffer & { key: number }) | null {
  return useSyncExternalStore(subscribe, () => current);
}
