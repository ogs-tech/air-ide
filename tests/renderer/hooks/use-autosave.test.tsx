import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useAutosave } from '../../../src/renderer/hooks/use-autosave.js';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(save: () => Promise<void> = async () => undefined) {
  const saveFn = vi.fn(save);
  const onDirtyChange = vi.fn();
  const onError = vi.fn();
  const hook = renderHook(() => useAutosave({ save: saveFn, onDirtyChange, onError }));
  return { ...hook, saveFn, onDirtyChange, onError };
}

const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('useAutosave', () => {
  it('saves once, 1000 ms after the last of several changes', async () => {
    const { result, saveFn } = setup();
    act(() => result.current.markDirty());
    await advance(600);
    act(() => result.current.markDirty());
    await advance(600);
    expect(saveFn).not.toHaveBeenCalled();
    await advance(400);
    expect(saveFn).toHaveBeenCalledTimes(1);
  });

  it('saves by 10 s even when changes never stop', async () => {
    const { result, saveFn } = setup();
    for (let t = 0; t < 10_000; t += 500) {
      act(() => result.current.markDirty());
      await advance(500);
    }
    expect(saveFn).toHaveBeenCalledTimes(1);
  });

  it('reports dirty on the first change and clean only after the save resolves', async () => {
    let finish: () => void = () => undefined;
    const { result, onDirtyChange } = setup(() => new Promise<void>((resolve) => (finish = resolve)));
    act(() => result.current.markDirty());
    expect(onDirtyChange).toHaveBeenCalledWith(true);
    await advance(1000);
    expect(onDirtyChange).not.toHaveBeenCalledWith(false);
    await act(async () => finish());
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('stays dirty and saves again when a change lands during a save, never overlapping', async () => {
    const finishers: Array<() => void> = [];
    let running = 0;
    let overlap = false;
    const { result, saveFn, onDirtyChange } = setup(
      () =>
        new Promise<void>((resolve) => {
          running += 1;
          if (running > 1) overlap = true;
          finishers.push(() => {
            running -= 1;
            resolve();
          });
        }),
    );
    act(() => result.current.markDirty());
    await advance(1000);
    expect(saveFn).toHaveBeenCalledTimes(1);
    act(() => result.current.markDirty());
    await act(async () => finishers[0]!());
    expect(onDirtyChange).not.toHaveBeenCalledWith(false);
    await advance(1000);
    expect(saveFn).toHaveBeenCalledTimes(2);
    await act(async () => finishers[1]!());
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    expect(overlap).toBe(false);
  });

  it('flush saves now and resolves true; with nothing dirty it resolves true without saving', async () => {
    const { result, saveFn } = setup();
    await expect(result.current.flush()).resolves.toBe(true);
    expect(saveFn).not.toHaveBeenCalled();
    act(() => result.current.markDirty());
    await expect(result.current.flush()).resolves.toBe(true);
    expect(saveFn).toHaveBeenCalledTimes(1);
  });

  it('flush during a running save waits for it, then saves what is newer', async () => {
    const finishers: Array<() => void> = [];
    const { result, saveFn } = setup(() => new Promise<void>((resolve) => finishers.push(resolve)));
    act(() => result.current.markDirty());
    await advance(1000);
    act(() => result.current.markDirty());
    let flushed: boolean | null = null;
    void result.current.flush().then((v) => (flushed = v));
    await act(async () => finishers[0]!());
    await act(async () => finishers[1]!());
    expect(saveFn).toHaveBeenCalledTimes(2);
    expect(flushed).toBe(true);
  });

  it('keeps the error, stays dirty, flush resolves false and the next change tries again', async () => {
    let fail = true;
    const { result, saveFn, onError, onDirtyChange } = setup(async () => {
      if (fail) throw new Error('boom');
    });
    act(() => result.current.markDirty());
    await advance(1000);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onDirtyChange).not.toHaveBeenCalledWith(false);
    await expect(result.current.flush()).resolves.toBe(false);
    fail = false;
    act(() => result.current.markDirty());
    await advance(1000);
    expect(saveFn.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('clears its timers on unmount and does not save', async () => {
    const { result, saveFn, unmount } = setup();
    act(() => result.current.markDirty());
    unmount();
    await advance(20_000);
    expect(saveFn).not.toHaveBeenCalled();
  });
});
