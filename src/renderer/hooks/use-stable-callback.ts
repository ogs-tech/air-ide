import { useCallback, useEffect, useRef } from 'react';

/**
 * A function with a fixed identity that always runs the latest `fn` — for callbacks captured by
 * something built once (a CodeMirror extension) that must not be rebuilt every time a prop changes.
 * Calling it during render is not allowed; it is for event handlers.
 */
export function useStableCallback<Args extends unknown[], Result>(
  fn: ((...args: Args) => Result) | undefined,
): (...args: Args) => Result | undefined {
  const latest = useRef(fn);
  useEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: Args) => latest.current?.(...args), []);
}
