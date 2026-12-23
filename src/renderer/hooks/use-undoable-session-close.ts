import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ToastMessage } from '../components/Toast.js';
import { announceDeleted, markDeletePending } from '../lib/pending-delete-store.js';
import { callIpc } from '../lib/ipc.js';
import { sessionsQueryKey } from './use-sessions.js';
import { UNDO_DELETE_WINDOW_MS } from './use-undoable-delete.js';

export const sessionTabId = (sessionId: string): string => `session:${sessionId}`;

export interface UndoableSessionClose {
  request(req: { sessionIds: readonly string[]; message: string; onUndo?: () => void }): void;
  /** Brings one session back. False when it was not pending. */
  undo(sessionId: string): boolean;
  /** `/clear` swapped the session: the pending close follows it. False when `oldId` was not pending. */
  replace(oldId: string, newId: string): boolean;
  /** Carries out everything pending now; resolves when the kills have been answered. */
  flush(): Promise<void>;
  toast: ToastMessage | null;
  dismissToast(): void;
}

interface PendingClose {
  ids: Set<string>;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Closing a session's tab, with undo: the tab is concealed at once (kept mounted, so
 * undo loses nothing) and the process is killed only when the window ends.
 */
export function useUndoableSessionClose(): UndoableSessionClose {
  const queryClient = useQueryClient();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const pending = useRef(new Set<PendingClose>());
  const running = useRef(new Set<Promise<void>>());
  // Which close the toast on screen belongs to: an older one ending must not take a newer toast down.
  const toastOwner = useRef<PendingClose | null>(null);

  const clearToastOf = useCallback((close: PendingClose): void => {
    if (toastOwner.current !== close) return;
    toastOwner.current = null;
    setToast(null);
  }, []);

  const run = useCallback(
    (close: PendingClose): Promise<void> => {
      clearTimeout(close.timer);
      pending.current.delete(close);
      clearToastOf(close);
      const carryOut = async (): Promise<void> => {
        const ids = [...close.ids];
        const results = await Promise.allSettled(ids.map((sessionId) => callIpc('session.kill', { sessionId })));
        const ended = ids.filter((_, i) => results[i]!.status === 'fulfilled').map(sessionTabId);
        const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
        if (failed) {
          markDeletePending(ids.map(sessionTabId).filter((id) => !ended.includes(id)), false);
          const reason = failed.reason instanceof Error ? failed.reason.message : String(failed.reason);
          toastOwner.current = null;
          setToast({ variant: 'error', message: `Não foi possível encerrar a sessão: ${reason}` });
        }
        if (ended.length === 0) return;
        // Refetch first: unmarked before that, the row would read "running" again for a moment.
        await queryClient.invalidateQueries({ queryKey: sessionsQueryKey });
        announceDeleted(ended);
        markDeletePending(ended, false);
        void queryClient.invalidateQueries({ queryKey: ['session-history'] });
        void queryClient.invalidateQueries({ queryKey: ['session-history-stats'] });
      };
      const promise = carryOut().finally(() => running.current.delete(promise));
      running.current.add(promise);
      return promise;
    },
    [clearToastOf, queryClient],
  );

  const find = useCallback(
    (sessionId: string): PendingClose | undefined => [...pending.current].find((c) => c.ids.has(sessionId)),
    [],
  );

  const request = useCallback<UndoableSessionClose['request']>(
    ({ sessionIds, message, onUndo }) => {
      const close: PendingClose = {
        ids: new Set(sessionIds),
        timer: setTimeout(() => void run(close), UNDO_DELETE_WINDOW_MS),
      };
      pending.current.add(close);
      markDeletePending(sessionIds.map(sessionTabId), true);
      toastOwner.current = close;
      setToast({
        variant: 'success',
        message,
        sticky: true,
        action: {
          label: 'Desfazer',
          onClick: () => {
            clearTimeout(close.timer);
            pending.current.delete(close);
            markDeletePending([...close.ids].map(sessionTabId), false);
            clearToastOf(close);
            onUndo?.();
          },
        },
      });
    },
    [clearToastOf, run],
  );

  const undo = useCallback(
    (sessionId: string): boolean => {
      const close = find(sessionId);
      if (!close) return false;
      close.ids.delete(sessionId);
      markDeletePending([sessionTabId(sessionId)], false);
      if (close.ids.size === 0) {
        clearTimeout(close.timer);
        pending.current.delete(close);
        clearToastOf(close);
      }
      return true;
    },
    [clearToastOf, find],
  );

  const replace = useCallback(
    (oldId: string, newId: string): boolean => {
      const close = find(oldId);
      if (!close) return false;
      close.ids.delete(oldId);
      close.ids.add(newId);
      markDeletePending([sessionTabId(newId)], true);
      markDeletePending([sessionTabId(oldId)], false);
      return true;
    },
    [find],
  );

  const flush = useCallback(async (): Promise<void> => {
    for (const close of [...pending.current]) void run(close);
    await Promise.all([...running.current]);
  }, [run]);

  // A tab the user saw close must end its process, even if the Workbench goes away first.
  useEffect(() => () => void flush(), [flush]);

  const dismissToast = useCallback(() => {
    toastOwner.current = null;
    setToast(null);
  }, []);

  return { request, undo, replace, flush, toast, dismissToast };
}
