import { brandKey } from '../../shared/brand.js';
// Module-scoped, same shape as `show-hidden-files-store.ts`: the Git view's repo selector and the footer popover pin
// the repo in focus; both read it back through `useRepoFocus`. Persisted per workspace so it survives a restart.

const keyFor = (workspaceId: string): string => brandKey(`git.focusedRepo.${workspaceId}`);
const cache = new Map<string, string | null>();
const listeners = new Set<() => void>();

function readStored(workspaceId: string): string | null {
  try {
    return localStorage.getItem(keyFor(workspaceId));
  } catch {
    return null;
  }
}

/** The folder pinned in this workspace, or null when the user never picked one. */
export function getFocusedRepo(workspaceId: string | undefined): string | null {
  if (workspaceId === undefined) return null;
  if (!cache.has(workspaceId)) cache.set(workspaceId, readStored(workspaceId));
  return cache.get(workspaceId) ?? null;
}

export function setFocusedRepo(workspaceId: string | undefined, folder: string): void {
  if (workspaceId === undefined || getFocusedRepo(workspaceId) === folder) return;
  cache.set(workspaceId, folder);
  try {
    localStorage.setItem(keyFor(workspaceId), folder);
  } catch {
    // Storage unavailable: the pin still holds for this session.
  }
  for (const listener of listeners) listener();
}

export function subscribeFocusedRepo(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Test seam: forgets every pin, in memory and in storage. */
export function resetFocusedRepo(): void {
  for (const workspaceId of cache.keys()) {
    try {
      localStorage.removeItem(keyFor(workspaceId));
    } catch {
      // ignore
    }
  }
  cache.clear();
  for (const listener of listeners) listener();
}
