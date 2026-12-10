import { useCallback, useEffect, useRef, useState } from 'react';
import { useSavedSites, type SavedSite } from '../../../hooks/use-profiles.js';
import type { ToastMessage } from '../../../components/Toast.js';

const UNDO_MS = 5000;
const ALL = '*';

interface Pending {
  timer: ReturnType<typeof setTimeout>;
  run: () => void;
}

/**
 * A profile's saved sites with the repo's safe-UX pattern: removing hides the row at once and only commits the
 * IPC call after an undo window ("Desfazer" cancels it); leaving the page commits whatever is still pending.
 */
export function useUndoableSites(profileId: string) {
  const { sites, remove, clearAll, refresh } = useSavedSites(profileId, true);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const pending = useRef(new Map<string, Pending>());
  const last = useRef<string | null>(null);

  const unhide = useCallback((key: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  }, []);

  const undo = useCallback(() => {
    const key = last.current;
    const entry = key === null ? undefined : pending.current.get(key);
    if (key === null || !entry) return;
    clearTimeout(entry.timer);
    pending.current.delete(key);
    unhide(key);
    setToast(null);
  }, [unhide]);

  const schedule = (key: string, message: string, commit: () => Promise<unknown>): void => {
    pending.current.get(key)?.run();
    setHidden((prev) => new Set(prev).add(key));
    const run = (): void => {
      const entry = pending.current.get(key);
      if (!entry) return;
      clearTimeout(entry.timer);
      pending.current.delete(key);
      void commit().finally(() => unhide(key));
    };
    pending.current.set(key, { timer: setTimeout(run, UNDO_MS), run });
    last.current = key;
    setToast({ variant: 'success', message, action: { label: 'Desfazer', onClick: undo } });
  };

  useEffect(() => {
    const entries = pending.current;
    return () => {
      for (const entry of Array.from(entries.values())) entry.run();
    };
  }, []);

  const visible: SavedSite[] = hidden.has(ALL) ? [] : sites.filter((s) => !hidden.has(s.site));
  return {
    sites: visible,
    removeSite: (site: string) => schedule(site, `${site} removido · recarregue a aba`, () => remove(site)),
    clearAll: () => schedule(ALL, 'Todos os sites salvos removidos · recarregue a aba', () => clearAll()),
    refresh,
    toast,
    dismissToast: () => setToast(null),
  };
}
