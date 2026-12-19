import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { callIpc } from '../lib/ipc.js';
import { useActiveWorkspace } from './use-workspaces.js';
import { resolveNoteSrc, type NoteEntry, type NoteKind } from '../../shared/notes.js';
import type { TrashResult } from '../../shared/file-ops.js';

/** The scope id is part of the key so a switch Início ↔ workspace never shows the previous scope's notes. */
export const notesQueryKey = (scopeId: string | null, dir: string) => ['notes', scopeId ?? 'home', dir] as const;

export function useNotes(dir: string) {
  const { data: active } = useActiveWorkspace();
  return useQuery<NoteEntry[]>({
    queryKey: notesQueryKey(active?.id ?? null, dir),
    queryFn: () => callIpc<NoteEntry[]>('notes.list', { dir }),
  });
}

function useNotesMutation<TVars, TResult>(mutationFn: (vars: TVars) => Promise<TResult>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () =>
      Promise.all([client.invalidateQueries({ queryKey: ['notes'] }), client.invalidateQueries({ queryKey: ['note-asset'] })]),
  });
}

export const useCreateNote = () =>
  useNotesMutation((v: { path: string; kind: NoteKind }) => callIpc<void>('notes.create', v));

export const useSaveDrawing = () => {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (v: { path: string; svg: string; png: Uint8Array }) => callIpc<void>('notes.saveDrawing', v),
    // Every note showing this drawing re-reads it; the tree and the open tab need no refresh.
    onSuccess: () => client.invalidateQueries({ queryKey: ['note-asset'] }),
  });
};

export const useRenameNote = () =>
  useNotesMutation((v: { path: string; newName: string }) => callIpc<{ path: string }>('notes.rename', v));

export const useTrashNotes = () =>
  useNotesMutation((paths: string[]) => callIpc<TrashResult>('notes.trash', { paths }));

/** Resolves a note's absolute path (granting it to the editor); not cached. */
export const openNote = (path: string) => callIpc<{ absolutePath: string }>('notes.open', { path });

/**
 * An image a note links to, as a data URL. Keyed by scope and resolved path so Início ↔ workspace never
 * mixes and every note showing the same file shares one entry (and one refresh).
 */
export const noteAssetQuery = (scopeId: string | null, notePath: string, src: string) =>
  queryOptions({
    queryKey: ['note-asset', scopeId ?? 'home', resolveNoteSrc(notePath, src) ?? `invalid:${src}`] as const,
    queryFn: () => callIpc<{ dataUrl: string }>('notes.readAsset', { notePath, src }),
    staleTime: Infinity,
    retry: false,
  });
