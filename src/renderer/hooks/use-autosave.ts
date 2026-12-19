import { useCallback, useEffect, useRef } from 'react';

interface AutosaveArgs {
  save: () => Promise<void>;
  onDirtyChange: (dirty: boolean) => void;
  onError: (err: unknown) => void;
  /** Quiet time after the last change before saving. */
  delayMs?: number;
  /** Longest a first unsaved change may wait, so non-stop work is still saved. */
  maxWaitMs?: number;
}

interface Timers {
  quiet: ReturnType<typeof setTimeout> | null;
  max: ReturnType<typeof setTimeout> | null;
}

/**
 * Debounced autosave with a ceiling. `markDirty` says "something changed"; the save runs after
 * `delayMs` of quiet or `maxWaitMs` after the first unsaved change, whichever comes first, and two
 * saves never overlap. `flush` saves right now (waiting for one already running) and resolves
 * `true` once nothing is left unsaved, `false` when a save failed — the owner calls it before it
 * closes the tab. Unmounting only clears the timers: it does not save.
 */
export function useAutosave({
  save,
  onDirtyChange,
  onError,
  delayMs = 1000,
  maxWaitMs = 10_000,
}: AutosaveArgs): { markDirty: () => void; flush: () => Promise<boolean> } {
  const latest = useRef({ save, onDirtyChange, onError, delayMs, maxWaitMs });
  useEffect(() => {
    latest.current = { save, onDirtyChange, onError, delayMs, maxWaitMs };
  });
  const state = useRef({ version: 0, saved: 0, running: null as Promise<boolean> | null, reportedDirty: false });
  const timers = useRef<Timers>({ quiet: null, max: null });

  const clearTimers = useCallback(() => {
    if (timers.current.quiet !== null) clearTimeout(timers.current.quiet);
    if (timers.current.max !== null) clearTimeout(timers.current.max);
    timers.current = { quiet: null, max: null };
  }, []);

  /** One save of what is dirty now (after any running one); false when it failed. */
  const saveOnce = useCallback(async (): Promise<boolean> => {
    const s = state.current;
    while (s.running !== null) await s.running;
    if (s.version === s.saved) return true;
    clearTimers();
    const target = s.version;
    const attempt = (async (): Promise<boolean> => {
      try {
        await latest.current.save();
        s.saved = target;
        if (s.version === s.saved && s.reportedDirty) {
          s.reportedDirty = false;
          latest.current.onDirtyChange(false);
        }
        return true;
      } catch (err) {
        latest.current.onError(err);
        return false;
      }
    })();
    s.running = attempt;
    const ok = await attempt;
    s.running = null;
    return ok;
  }, [clearTimers]);

  const arm = useCallback(
    (resetQuiet: boolean) => {
      const run = (): void => {
        void saveOnce().then((ok) => {
          if (ok && state.current.version !== state.current.saved) arm(true);
        });
      };
      if (resetQuiet && timers.current.quiet !== null) clearTimeout(timers.current.quiet);
      if (resetQuiet || timers.current.quiet === null) timers.current.quiet = setTimeout(run, latest.current.delayMs);
      if (timers.current.max === null) timers.current.max = setTimeout(run, latest.current.maxWaitMs);
    },
    [saveOnce],
  );

  const markDirty = useCallback(() => {
    const s = state.current;
    s.version += 1;
    if (!s.reportedDirty) {
      s.reportedDirty = true;
      latest.current.onDirtyChange(true);
    }
    arm(true);
  }, [arm]);

  const flush = useCallback(async (): Promise<boolean> => {
    for (;;) {
      if (!(await saveOnce())) return false;
      if (state.current.version === state.current.saved) return true;
    }
  }, [saveOnce]);

  useEffect(() => clearTimers, [clearTimers]);

  return { markDirty, flush };
}
