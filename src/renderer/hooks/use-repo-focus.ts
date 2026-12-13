import { useCallback, useSyncExternalStore } from 'react';
import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import { gitStatusOptions } from './use-git.js';
import { getFocusedRepo, setFocusedRepo, subscribeFocusedRepo } from '../lib/repo-focus-store.js';
import { pickFocusRepo } from '../lib/repo-focus.js';
import type { FolderRouting } from './use-folder-routing.js';
import type { GitStatus } from '../../shared/git.js';

export interface RepoFocusState {
  /** One status query per folder, in `routing.folders` order. */
  queries: Array<UseQueryResult<GitStatus>>;
  /** The repo in focus; null while nothing is pinned and no folder is known to be a repo. */
  focus: string | null;
  /** Repos with local changes other than the one in focus. */
  extraDirty: number;
  setFocus: (folder: string) => void;
}

/**
 * The repo in focus for the Git view and the footer chip: pinned by the user (per workspace), else the first dirty
 * repo, else the first repo. Both callers share the status query keys, so neither adds requests.
 */
export function useRepoFocus(input: { workspaceId: string | undefined; routing: FolderRouting; gitPolling: boolean }): RepoFocusState {
  const { workspaceId, routing, gitPolling } = input;
  // A single-folder workspace queries the primary folder (`folder` omitted), like the Git view does.
  const queries = useQueries({ queries: routing.folders.map((f) => gitStatusOptions(routing.multi ? f : undefined, gitPolling)) });
  const pinned = useSyncExternalStore(subscribeFocusedRepo, () => getFocusedRepo(workspaceId));
  const { focus, extraDirty } = pickFocusRepo({ folders: routing.folders, statuses: queries.map((q) => q.data), pinned });
  const setFocus = useCallback((folder: string) => setFocusedRepo(workspaceId, folder), [workspaceId]);
  return { queries, focus, extraDirty, setFocus };
}
