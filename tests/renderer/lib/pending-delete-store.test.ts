import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { announceDeleted, markDeletePending, matchesKey, onDeleted, usePendingDeletes } from '../../../src/renderer/lib/pending-delete-store.js';

describe('matchesKey', () => {
  it('matches the id itself, or anything under a key that ends with ":"', () => {
    expect(matchesKey('entity:personal:urn:skill:x', 'entity:personal:urn:skill:x')).toBe(true);
    expect(matchesKey('entity:personal:urn:skill:xy', 'entity:personal:urn:skill:x')).toBe(false);
    expect(matchesKey('entity:plugin:kit:urn:skill:x', 'entity:plugin:kit:')).toBe(true);
    expect(matchesKey('entity:plugin:kit2:urn:skill:x', 'entity:plugin:kit:')).toBe(false);
  });

  it("takes a key that ends with '/' as a folder: every drawing under it, and only that folder", () => {
    expect(matchesKey('drawing:daily/a.excalidraw.svg', 'drawing:daily/')).toBe(true);
    expect(matchesKey('drawing:daily/x/a.excalidraw.svg', 'drawing:daily/')).toBe(true);
    expect(matchesKey('drawing:daily/a.excalidraw.svg', 'drawing:dai/')).toBe(false);
    expect(matchesKey('drawing:daily2/a.excalidraw.svg', 'drawing:daily/')).toBe(false);
  });

  it("takes a level's part prefix as that level's instruction parts only", () => {
    expect(matchesKey('part:workspace:tests', 'part:workspace:')).toBe(true);
    expect(matchesKey('part:workspace:ui:tests', 'part:workspace:')).toBe(false);
    expect(matchesKey('part:workspace:skill/tdd:tests', 'part:workspace:')).toBe(false);
  });
});

describe('pending deletes', () => {
  it('tells who is waiting to be deleted, until unmarked', () => {
    const { result } = renderHook(() => usePendingDeletes());
    act(() => markDeletePending(['a', 'b'], true));
    expect([...result.current]).toEqual(['a', 'b']);
    act(() => markDeletePending(['a', 'b'], false));
    expect(result.current.size).toBe(0);
  });

  it('announces what was really deleted to whoever listens', () => {
    const listener = vi.fn();
    const stop = onDeleted(listener);
    announceDeleted(['a']);
    stop();
    announceDeleted(['b']);
    expect(listener).toHaveBeenCalledExactlyOnceWith(['a']);
  });
});
