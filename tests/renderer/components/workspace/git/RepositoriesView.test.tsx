import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as ipc from '../../../../../src/renderer/lib/ipc.js';
import { RepositoriesView } from '../../../../../src/renderer/components/workspace/git/GitViews.js';
import { requestGitRepoFocus, resetGitFocusRequest } from '../../../../../src/renderer/lib/git-focus-store.js';
import type { FolderRouting } from '../../../../../src/renderer/hooks/use-folder-routing.js';
import type { GitStatus } from '../../../../../src/shared/git.js';
import { renderWithQuery } from '../../../test-utils.js';

const A = '/ws/alpha';
const B = '/ws/beta';
const C = '/ws/gamma';

const routing = (folders: string[]): FolderRouting => ({
  multi: true,
  folders,
  aliases: Object.fromEntries(folders.map((f) => [f, f.split('/').pop() as string])),
  split: (path) => ({ folder: undefined, rel: path }),
  join: (_f, rel) => rel,
});

const repo = (over: { ahead?: number; behind?: number; dirty?: boolean } = {}): GitStatus => ({
  isRepo: true,
  head: { name: 'main', oid: 'abc', upstream: 'origin/main', ahead: over.ahead ?? 0, behind: over.behind ?? 0 },
  state: 'clean',
  files: over.dirty ? [{ path: 'x.ts', index: 'unmodified', worktree: 'modified', conflicted: false }] : [],
  truncated: false,
});

function mockIpc(statuses: Record<string, GitStatus>) {
  const callIpc = vi.fn(async (method: string, params?: { folder?: string }) => {
    if (method === 'git.status') return statuses[params?.folder ?? ''];
    if (method === 'git.sync') return { action: 'push' };
    return undefined;
  });
  vi.spyOn(ipc, 'callIpc').mockImplementation(callIpc as unknown as typeof ipc.callIpc);
  return callIpc;
}

const view = (folders: string[]) => (
  <RepositoriesView routing={routing(folders)} gitPolling={false} onOpenGitDiff={vi.fn()} />
);

beforeEach(() => resetGitFocusRequest());
afterEach(() => vi.restoreAllMocks());

describe('RepositoriesView', () => {
  it('lists dirty repositories before clean ones regardless of workspace order', async () => {
    mockIpc({ [A]: repo(), [B]: repo({ dirty: true }) });
    renderWithQuery(view([A, B]));
    await screen.findByTestId('folder-git-beta-header');
    const order = screen.getAllByTestId(/^folder-git-(alpha|beta)$/).map((el) => el.getAttribute('data-testid'));
    expect(order).toEqual(['folder-git-beta', 'folder-git-alpha']);
  });

  it('shows ahead/behind and a sync button in each repo header', async () => {
    mockIpc({ [A]: repo({ ahead: 2 }), [B]: repo() });
    renderWithQuery(view([A, B]));
    const header = await screen.findByTestId('folder-git-alpha-header');
    expect(within(header).getByTestId('repo-ahead-behind')).toHaveTextContent('↑2 ↓0');
    expect(within(header).getByTestId('repo-sync')).toBeInTheDocument();
  });

  it('syncs the clicked repo without toggling its row', async () => {
    const callIpc = mockIpc({ [A]: repo({ ahead: 1 }), [B]: repo() });
    renderWithQuery(view([A, B]));
    const header = await screen.findByTestId('folder-git-alpha-header');
    expect(header).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(within(header).getByTestId('repo-sync'));
    await waitFor(() => expect(callIpc).toHaveBeenCalledWith('git.sync', { folder: A }));
    expect(header).toHaveAttribute('aria-expanded', 'false');
  });

  it('expands a collapsed repo when the footer asks for it', async () => {
    mockIpc({ [A]: repo({ dirty: true }), [B]: repo() });
    renderWithQuery(view([A, B]));
    const header = await screen.findByTestId('folder-git-beta-header');
    expect(header).toHaveAttribute('aria-expanded', 'false');
    act(() => requestGitRepoFocus(B));
    await waitFor(() => expect(header).toHaveAttribute('aria-expanded', 'true'));
  });

  it('keeps the "sem git" line for a folder without a repository', async () => {
    mockIpc({ [A]: repo(), [C]: { isRepo: false } });
    renderWithQuery(view([A, C]));
    await screen.findByText('sem git · iniciar');
    const row = screen.getByTestId('folder-git-gamma');
    expect(within(row).queryByTestId('repo-sync')).not.toBeInTheDocument();
  });
});
