import { afterEach, describe, expect, it, vi } from 'vitest';
import { getFocusedRepo, resetFocusedRepo, setFocusedRepo, subscribeFocusedRepo } from '../../../src/renderer/lib/repo-focus-store.js';

afterEach(() => resetFocusedRepo());

describe('repo-focus-store', () => {
  it('has no pin until one is set, and none without a workspace', () => {
    expect(getFocusedRepo('w1')).toBeNull();
    setFocusedRepo(undefined, '/a');
    expect(getFocusedRepo(undefined)).toBeNull();
  });

  it('keeps one pin per workspace and notifies on change only', () => {
    const listener = vi.fn();
    const off = subscribeFocusedRepo(listener);
    setFocusedRepo('w1', '/a');
    setFocusedRepo('w2', '/b');
    setFocusedRepo('w1', '/a');
    expect(getFocusedRepo('w1')).toBe('/a');
    expect(getFocusedRepo('w2')).toBe('/b');
    expect(listener).toHaveBeenCalledTimes(2);
    off();
  });

  it('persists the pin in localStorage', () => {
    setFocusedRepo('w1', '/a');
    expect(Object.values({ ...localStorage })).toContain('/a');
  });
});
