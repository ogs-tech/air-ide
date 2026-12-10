import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as ipc from '../../../../../src/renderer/lib/ipc.js';
import { RepoSyncControl } from '../../../../../src/renderer/components/workspace/git/RepoSyncControl.js';
import type { GitRepoState, GitStatus } from '../../../../../src/shared/git.js';
import { renderWithQuery } from '../../../test-utils.js';

type Head = Extract<GitStatus, { isRepo: true }>['head'];
const repo = (head: Partial<Head> = {}, state: GitRepoState = 'clean'): GitStatus => ({
  isRepo: true,
  head: { name: 'main', oid: 'abc', upstream: 'origin/main', ahead: 0, behind: 0, ...head },
  state,
  files: [],
  truncated: false,
});

function mockIpc(sync: () => Promise<unknown> = async () => ({ action: 'push' })) {
  const callIpc = vi.fn(async (method: string) => (method === 'git.sync' ? sync() : undefined));
  vi.spyOn(ipc, 'callIpc').mockImplementation(callIpc as unknown as typeof ipc.callIpc);
  return callIpc;
}

afterEach(() => vi.restoreAllMocks());

describe('RepoSyncControl', () => {
  it('is named after the action and calls git.sync for its folder without bubbling', async () => {
    const callIpc = mockIpc();
    const onParent = vi.fn();
    renderWithQuery(
      <div onClick={onParent}>
        <RepoSyncControl folder="/ws/a" status={repo({ ahead: 2 })} />
      </div>,
    );
    const button = screen.getByRole('button', { name: 'Push 2' });
    await userEvent.click(button);
    await waitFor(() => expect(callIpc).toHaveBeenCalledWith('git.sync', { folder: '/ws/a' }));
    expect(onParent).not.toHaveBeenCalled();
  });

  it('is present for a clean, in-sync repo with upstream (fetch)', () => {
    mockIpc();
    renderWithQuery(<RepoSyncControl folder="/ws/a" status={repo()} />);
    expect(screen.getByRole('button', { name: 'Fetch' })).toBeInTheDocument();
  });

  it('is absent for a detached head and for a non-repo', () => {
    mockIpc();
    const { unmount } = renderWithQuery(<RepoSyncControl folder="/ws/a" status={repo({ name: null })} />);
    expect(screen.queryByTestId('repo-sync')).not.toBeInTheDocument();
    unmount();
    renderWithQuery(<RepoSyncControl folder="/ws/a" status={{ isRepo: false }} />);
    expect(screen.queryByTestId('repo-sync')).not.toBeInTheDocument();
  });

  it('is disabled during a rebase', () => {
    mockIpc();
    renderWithQuery(<RepoSyncControl folder="/ws/a" status={repo({ ahead: 1 }, 'rebasing')} />);
    expect(screen.getByTestId('repo-sync')).toBeDisabled();
  });

  it('surfaces the failure message instead of failing silently', async () => {
    mockIpc(async () => {
      throw new Error('remote hung up');
    });
    renderWithQuery(<RepoSyncControl folder="/ws/a" status={repo({ ahead: 1 })} />);
    await userEvent.click(screen.getByTestId('repo-sync'));
    expect(await screen.findByTestId('repo-sync-error')).toBeInTheDocument();
    await userEvent.hover(screen.getByTestId('repo-sync-error'));
    expect(await screen.findByText('remote hung up')).toBeInTheDocument();
  });

  it('is keyboard operable', async () => {
    const callIpc = mockIpc();
    renderWithQuery(<RepoSyncControl folder="/ws/a" status={repo({ ahead: 1 })} />);
    await userEvent.tab();
    expect(screen.getByTestId('repo-sync')).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(callIpc).toHaveBeenCalledWith('git.sync', { folder: '/ws/a' }));
  });
});
