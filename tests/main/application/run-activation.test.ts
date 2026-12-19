import { describe, expect, it, vi } from 'vitest';
import { runActivation } from '../../../src/main/application/run-activation.js';

describe('runActivation', () => {
  it('runs select, prepare, then commit, and returns the target', async () => {
    const calls: string[] = [];
    const target = await runActivation({
      select: async () => (calls.push('select'), 'B'),
      prepare: async (t) => (calls.push(`prepare:${t}`), { graph: t }),
      restore: async () => void calls.push('restore'),
      commit: async (t, p) => void calls.push(`commit:${t}:${p.graph}`),
    });
    expect(target).toBe('B');
    expect(calls).toEqual(['select', 'prepare:B', 'commit:B:B']);
  });

  it('does nothing else when select fails', async () => {
    const prepare = vi.fn();
    const restore = vi.fn();
    const commit = vi.fn();
    await expect(
      runActivation({ select: async () => Promise.reject(new Error('not a folder')), prepare, restore, commit }),
    ).rejects.toThrow('not a folder');
    expect(prepare).not.toHaveBeenCalled();
    expect(restore).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it('restores the pointer and never commits when prepare fails', async () => {
    const restore = vi.fn(async () => undefined);
    const commit = vi.fn();
    await expect(
      runActivation({
        select: async () => 'B',
        prepare: async () => Promise.reject(new Error('build failed')),
        restore,
        commit,
      }),
    ).rejects.toThrow('build failed');
    expect(restore).toHaveBeenCalledOnce();
    expect(commit).not.toHaveBeenCalled();
  });

  it('keeps the original error when restore also fails, and reports the restore error', async () => {
    const onRestoreError = vi.fn();
    await expect(
      runActivation({
        select: async () => 'B',
        prepare: async () => Promise.reject(new Error('build failed')),
        restore: async () => Promise.reject(new Error('registry locked')),
        commit: vi.fn(),
        onRestoreError,
      }),
    ).rejects.toThrow('build failed');
    expect(onRestoreError).toHaveBeenCalledWith(expect.objectContaining({ message: 'registry locked' }));
  });
});
