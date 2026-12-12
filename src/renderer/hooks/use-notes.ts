import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { callIpc } from '../lib/ipc.js';
import { useActiveWorkspace } from './use-workspaces.js';
import type { NoteEntry } from '../../shared/notes.js';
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
  return useMutation({ mutationFn, onSuccess: () => client.invalidateQueries({ queryKey: ['notes'] }) });
}

export const useCreateNote = () =>
  useNotesMutation((v: { path: string; kind: 'file' | 'dir' }) => callIpc<void>('notes.create', v));

export const useRenameNote = () =>
  useNotesMutation((v: { path: string; newName: string }) => callIpc<{ path: string }>('notes.rename', v));

export const useTrashNotes = () =>
  useNotesMutation((paths: string[]) => callIpc<TrashResult>('notes.trash', { paths }));

/** Resolves a note's absolute path (granting it to the editor); not cached. */
export const openNote = (path: string) => callIpc<{ absolutePath: string }>('notes.open', { path });
