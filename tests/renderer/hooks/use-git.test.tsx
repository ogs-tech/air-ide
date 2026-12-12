import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { GIT_QUERY_KEY, useGitBranches, useGitSwitch } from '../../../src/renderer/hooks/use-git.js';
import { useGitActions } from '../../../src/renderer/components/workspace/git/use-git-actions.js';
import { mockApi, ok, makeTestQueryClient, type CallSpy } from '../test-utils.js';

let call: CallSpy;
const client = makeTestQueryClient();

beforeEach(() => {
  call = mockApi();
});

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

describe('git branch hooks', () => {
  it('useGitBranches calls git.branches with the folder', async () => {
    call.mockResolvedValue(ok({ branches: [] }));
    const { result } = renderHook(() => useGitBranches({ folder: '/ws2', enabled: true }), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual({ branches: [] }));
    expect(call).toHaveBeenCalledWith('git.branches', { folder: '/ws2' });
  });

  it('useGitBranches does not fetch while disabled', () => {
    call.mockResolvedValue(ok({ branches: [] }));
    renderHook(() => useGitBranches({ enabled: false }), { wrapper });
    expect(call).not.toHaveBeenCalled();
  });

  it('useGitSwitch invalidates the git queries on settle', async () => {
    call.mockResolvedValue(ok({ previous: 'main' }));
    // gcTime 0 (the shared test client) would drop the seeded query before we can inspect it.
    const keep = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
    keep.setQueryData([...GIT_QUERY_KEY, 'status', null], { isRepo: false });
    const { result } = renderHook(() => useGitSwitch(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={keep}>{children}</QueryClientProvider>
      ),
    });
    await act(() => result.current.mutateAsync({ branch: 'feat/x' }));
    expect(call).toHaveBeenCalledWith('git.switch', { branch: 'feat/x' });
    expect(keep.getQueryState([...GIT_QUERY_KEY, 'status', null])?.isInvalidated).toBe(true);
  });

  it('useGitActions.switchBranch reports a failure through actions.error with git\'s stderr', async () => {
    call.mockResolvedValue({
      ok: false,
      error: { kind: 'conflict', message: 'Switch refused', details: { stderr: 'error: local changes would be overwritten' } },
    });
    const { result } = renderHook(() => useGitActions('/ws2'), { wrapper });
    await act(async () => {
      await expect(result.current.switchBranch('other')).rejects.toBeDefined();
    });
    expect(call).toHaveBeenCalledWith('git.switch', { branch: 'other', folder: '/ws2' });
    expect(result.current.error).toMatchObject({
      message: 'Switch refused',
      stderr: 'error: local changes would be overwritten',
    });
  });

  it('useGitActions.createBranch and removeWorktree call their IPC methods', async () => {
    call.mockResolvedValue(ok(undefined));
    const { result } = renderHook(() => useGitActions(), { wrapper });
    await act(async () => {
      await result.current.createBranch('feat/n');
      await result.current.removeWorktree('/tmp/wt');
    });
    expect(call).toHaveBeenCalledWith('git.createBranch', { name: 'feat/n' });
    expect(call).toHaveBeenCalledWith('git.removeWorktree', { path: '/tmp/wt' });
  });
});
