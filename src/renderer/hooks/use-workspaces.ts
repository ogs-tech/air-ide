import { useMutation, useQuery } from '@tanstack/react-query';
import { callIpc, IpcCallError } from '../lib/ipc.js';
import { openManageIfMissing, openWorkspaceManage } from '../lib/workspace-area-store.js';
import { queryClient } from '../lib/query-client.js';
import type { Workspace, WorkspaceListing } from '../../shared/workspace.js';

const listKey = ['workspace', 'list'] as const;
const activeKey = ['workspace', 'active'] as const;

const listWorkspaces = (): Promise<WorkspaceListing[]> => callIpc<WorkspaceListing[]>('workspace.list', {});

/**
 * Before leaving a context, ask the disk again: a cached list may still call a moved folder healthy, and the tabs
 * would be emptied for a switch main refuses. A failed read lets it through — main refuses on its own.
 */
export async function openManageIfMissingNow(match: (workspace: WorkspaceListing) => boolean): Promise<boolean> {
  const list = await queryClient.fetchQuery({ queryKey: listKey, queryFn: listWorkspaces, staleTime: 0 }).catch(() => undefined);
  return openManageIfMissing(list?.find(match));
}

export function useWorkspaces() {
  return useQuery<WorkspaceListing[]>({
    queryKey: listKey,
    queryFn: listWorkspaces,
    // `missingFolders` is a fact of the disk, which changes behind the app's back.
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  });
}

/** The open workspace — `null` at Início (Global). */
export function useActiveWorkspace() {
  return useQuery<Workspace | null>({
    queryKey: activeKey,
    queryFn: async () => (await callIpc<Workspace | null>('workspace.getActive', {})) ?? null,
  });
}

export function useCreateWorkspace() {
  return useMutation({
    mutationFn: (input: { name: string; rootPath: string }) =>
      callIpc<Workspace>('workspace.create', input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: listKey });
    },
  });
}

/**
 * Every query is scoped to the open workspace (skills, agents, folder tree,
 * ...) — after any activation, invalidate everything so mounted screens
 * refresh in place. `clear()` used to be called here, but it destroys queries
 * without telling their still-mounted observers to refetch, leaving stale data
 * on screen until the component happened to remount.
 */
const refreshEverything = (): void => {
  void queryClient.invalidateQueries();
};

/** Main refused to activate a workspace with a missing folder: show it where that is fixed. */
const showMissingFolder = (error: Error): void => {
  if (!(error instanceof IpcCallError) || error.details?.['reason'] !== 'folder-missing') return;
  void queryClient.invalidateQueries({ queryKey: listKey });
  openWorkspaceManage(String(error.details['workspaceId']));
};

export function useSwitchWorkspace() {
  return useMutation({
    mutationFn: (id: string) => callIpc<Workspace>('workspace.switchTo', { id }),
    onSuccess: refreshEverything,
    onError: showMissingFolder,
  });
}

/** Opens a folder as a workspace — the existing one for that folder, or a new one. */
export function useOpenWorkspace() {
  return useMutation({
    mutationFn: (path: string) => callIpc<Workspace>('workspace.open', { path }),
    onSuccess: refreshEverything,
    onError: showMissingFolder,
  });
}

/** Back to Início (Global): no workspace open. */
export function useGoHome() {
  return useMutation({
    mutationFn: () => callIpc<void>('workspace.goHome', {}),
    onSuccess: refreshEverything,
  });
}

/** Deleting the open workspace goes home first, so this refreshes everything too. */
export function useDeleteWorkspace() {
  return useMutation({
    mutationFn: (id: string) => callIpc<void>('workspace.delete', { id }),
    onSuccess: refreshEverything,
  });
}

/**
 * Adding or removing a folder rebuilds the open workspace's service graph in
 * main (entity stores, git and file browser are per-folder), so every query is
 * stale afterwards — same as an activation.
 */
export function useAddWorkspaceFolder() {
  return useMutation({
    mutationFn: (input: { id: string; path: string }) => callIpc<Workspace>('workspace.addFolder', input),
    onSuccess: refreshEverything,
  });
}

export function useRemoveWorkspaceFolder() {
  return useMutation({
    mutationFn: (input: { id: string; path: string }) => callIpc<Workspace>('workspace.removeFolder', input),
    onSuccess: refreshEverything,
  });
}

export function useRenameWorkspace() {
  return useMutation({
    mutationFn: (input: { id: string; name: string }) => callIpc<Workspace>('workspace.rename', input),
    onSuccess: refreshEverything,
  });
}

/** Points one folder of a workspace at where it moved to, keeping the workspace's id and name. */
export function useRelocateWorkspaceFolder() {
  return useMutation({
    mutationFn: (input: { id: string; from: string; to: string }) => callIpc<Workspace>('workspace.relocateFolder', input),
    onSuccess: refreshEverything,
  });
}

/** Puts a workspace record back as it was — the undo of removing it, or one of its folders. */
export function useRestoreWorkspace() {
  return useMutation({
    mutationFn: (workspace: Workspace) => callIpc<Workspace>('workspace.restore', { workspace }),
    onSuccess: refreshEverything,
  });
}
