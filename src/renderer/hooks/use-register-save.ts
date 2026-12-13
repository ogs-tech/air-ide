import { useCallback, useEffect, useRef } from 'react';

/**
 * Hands the owner (WorkspaceScreen) a way to save a tab: the unsaved-changes
 * dialog's Salvar / Salvar tudo and the native menu's Salvar all go through it.
 * Resolves true when nothing is left unsaved (saved, or nothing to save), false
 * when the save failed. Refs keep the registration stable across renders, so the
 * owner never sees a null gap between two renders.
 *
 * Returns a stable function that runs the latest `save` — for a retry offered
 * after a failure, which must save what is on screen by then.
 */
export function useRegisterSave(
  registerSave: ((save: (() => Promise<boolean>) | null) => void) | undefined,
  save: () => Promise<boolean>,
): () => Promise<boolean> {
  const latestSave = useRef(save);
  const latestRegister = useRef(registerSave);
  useEffect(() => {
    latestSave.current = save;
    latestRegister.current = registerSave;
  });
  const runLatest = useCallback(() => latestSave.current(), []);
  useEffect(() => {
    latestRegister.current?.(runLatest);
    return () => latestRegister.current?.(null);
  }, [runLatest]);
  return runLatest;
}
