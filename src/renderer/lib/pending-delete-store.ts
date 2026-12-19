/**
 * What is waiting for its undo window to end, shared between the list that asked and the Workbench that shows it:
 * the tab of a pending item is hidden, and closed once the delete really happens. Keys are tab ids, or prefixes of
 * them ending in ':' (or '/', for a folder's drawings).
 */
import { useSyncExternalStore } from 'react';

let pending: ReadonlySet<string> = new Set();
const watchers = new Set<() => void>();
const pendingListeners = new Set<(keys: readonly string[]) => void>();
const deletedListeners = new Set<(keys: readonly string[]) => void>();

export function markDeletePending(keys: readonly string[], isPending: boolean): void {
  const next = new Set(pending);
  for (const key of keys) {
    if (isPending) next.add(key);
    else next.delete(key);
  }
  pending = next;
  for (const watcher of watchers) watcher();
  if (isPending) for (const listener of pendingListeners) listener(keys);
}

/** Told as a delete starts waiting: the moment to move off what it hides. */
export function onDeletePending(listener: (keys: readonly string[]) => void): () => void {
  pendingListeners.add(listener);
  return () => void pendingListeners.delete(listener);
}

export function announceDeleted(keys: readonly string[]): void {
  for (const listener of deletedListeners) listener(keys);
}

export function onDeleted(listener: (keys: readonly string[]) => void): () => void {
  deletedListeners.add(listener);
  return () => void deletedListeners.delete(listener);
}

const subscribe = (watcher: () => void): (() => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

export function usePendingDeletes(): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => pending);
}

export function matchesKey(id: string, key: string): boolean {
  if (id === key) return true;
  // A key ending in '/' names a folder: everything under it.
  if (key.endsWith('/')) return id.startsWith(key);
  if (!key.endsWith(':') || !id.startsWith(key)) return false;
  // A level's part prefix stops at its instruction's own parts: a folder's or a skill's have a further ':'.
  return !key.startsWith('part:') || !id.slice(key.length).includes(':');
}

/** Whether the tab or file `id` waits for its undo window to end — for code outside React. */
export function isDeletePending(id: string): boolean {
  return [...pending].some((key) => matchesKey(id, key));
}

/** Told whenever something starts or stops waiting; returns the way to stop listening. */
export function subscribePendingDeletes(listener: () => void): () => void {
  return subscribe(listener);
}
