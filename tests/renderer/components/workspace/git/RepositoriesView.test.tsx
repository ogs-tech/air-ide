import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as ipc from '../../../../../src/renderer/lib/ipc.js';
import { RepositoriesView } from '../../../../../src/renderer/components/workspace/git/GitViews.js';
import { getFocusedRepo, resetFocusedRepo, setFocusedRepo } from '../../../../../src/renderer/lib/repo-focus-store.js';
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

const repo = (over: { name?: string; ahead?: number; behind?: number; dirty?: boolean } = {}): GitStatus => ({
  isRepo: true,
  head: { name: over.name ?? 'main', oid: 'abc', upstream: 'origin/main', ahead: over.ahead ?? 0, behind: over.behind ?? 0 },
  state: 'clean',
  files: over.dirty ? [{ path: `${over.name ?? 'main'}.ts`, index: 'unmodified', worktree: 'modified', conflicted: false }] : [],
  truncated: false,
});

function mockIpc(statuses: Record<string, GitStatus>) {
  const callIpc = vi.fn(async (method: string, params?: { folder?: string }) => {
    if (method === 'git.status') return statuses[params?.folder ?? ''];
    if (method === 'git.sync') return { action: 'push' };
    if (method === 'git.branches') {
      return {
        branches: [
          { name: 'main', kind: 'local', current: true, committedAt: null, subject: 'init' },
          { name: 'feat/x', kind: 'local', current: false, committedAt: null, subject: 'x' },
        ],
      };
    }
    if (method === 'git.switch') return { previous: 'main' };
    return undefined;
  });
  vi.spyOn(ipc, 'callIpc').mockImplementation(callIpc as unknown as typeof ipc.callIpc);
  return callIpc;
}

const view = (folders: string[]) => (
  <RepositoriesView workspaceId="w1" routing={routing(folders)} gitPolling={false} onOpenGitDiff={vi.fn()} />
);

const selectorName = () => screen.findByTestId('git-repo-selector-name');

beforeEach(() => resetFocusedRepo());
afterEach(() => vi.restoreAllMocks());

describe('RepositoriesView', () => {
  it('focuses the first dirty repo and hints at the other dirty ones', async () => {
    mockIpc({ [A]: repo(), [B]: repo({ name: 'develop', dirty: true }), [C]: repo({ name: 'next', dirty: true }) });
    renderWithQuery(view([A, B, C]));
    await waitFor(async () => expect(await selectorName()).toHaveTextContent('beta'));
    expect(screen.getByTestId('git-repo-selector-more')).toHaveTextContent('+1');
    expect(await screen.findByTestId('git-change-changes-develop.ts')).toBeInTheDocument();
    expect(screen.queryByTestId('git-change-changes-next.ts')).not.toBeInTheDocument();
  });

  it('lists every repo in the selector, dirty first, with the focused one selected', async () => {
    mockIpc({ [A]: repo(), [B]: repo({ dirty: true }) });
    renderWithQuery(view([A, B]));
    await waitFor(async () => expect(await selectorName()).toHaveTextContent('beta'));
    await userEvent.click(screen.getByTestId('git-repo-selector'));
    const menu = await screen.findByTestId('git-repo-menu');
    const options = within(menu).getAllByTestId(/^git-repo-option-/).map((el) => el.getAttribute('data-testid'));
    expect(options).toEqual(['git-repo-option-beta', 'git-repo-option-alpha']);
    expect(within(menu).getByTestId('git-repo-option-beta')).toHaveClass('Mui-selected');
  });

  it('picking a repo shows it and pins it for the workspace', async () => {
    mockIpc({ [A]: repo({ name: 'main' }), [B]: repo({ name: 'develop', dirty: true }) });
    const first = renderWithQuery(view([A, B]));
    await waitFor(async () => expect(await selectorName()).toHaveTextContent('beta'));
    await userEvent.click(screen.getByTestId('git-repo-selector'));
    await userEvent.click(await screen.findByTestId('git-repo-option-alpha'));
    await waitFor(() => expect(screen.getByTestId('git-repo-selector-name')).toHaveTextContent('alpha'));
    expect(screen.getByTestId('git-head')).toHaveTextContent('main');
    expect(getFocusedRepo('w1')).toBe(A);
    first.unmount();

    // The pin outlives the view, even though beta is still the dirty one.
    renderWithQuery(view([A, B]));
    await waitFor(async () => expect(await selectorName()).toHaveTextContent('alpha'));
  });

  it('ignores a pin on a folder that left the workspace', async () => {
    setFocusedRepo('w1', '/ws/gone');
    mockIpc({ [A]: repo(), [B]: repo({ dirty: true }) });
    renderWithQuery(view([A, B]));
    await waitFor(async () => expect(await selectorName()).toHaveTextContent('beta'));
  });

  it('syncs the repo in focus only', async () => {
    const callIpc = mockIpc({ [A]: repo({ ahead: 1 }), [B]: repo() });
    renderWithQuery(view([A, B]));
    await userEvent.click(await screen.findByTestId('git-sync-button'));
    await waitFor(() => expect(callIpc).toHaveBeenCalledWith('git.sync', { folder: A }));
    expect(callIpc).not.toHaveBeenCalledWith('git.sync', { folder: B });
  });

  it("the branch picker names and targets the repo in focus", async () => {
    const callIpc = mockIpc({ [A]: repo(), [B]: repo({ dirty: true }) });
    renderWithQuery(view([A, B]));
    await waitFor(async () => expect(await selectorName()).toHaveTextContent('beta'));
    await userEvent.click(screen.getByTestId('git-head'));
    expect(await screen.findByTestId('branch-picker')).toHaveTextContent('beta');
    await userEvent.click(await screen.findByTestId('branch-row-feat/x'));
    await waitFor(() => expect(callIpc).toHaveBeenCalledWith('git.switch', { branch: 'feat/x', folder: B }));
    expect(callIpc).not.toHaveBeenCalledWith('git.branches', { folder: A });
  });

  it('a focused folder without git offers to init it', async () => {
    setFocusedRepo('w1', C);
    mockIpc({ [A]: repo(), [C]: { isRepo: false } });
    renderWithQuery(view([A, C]));
    expect(await screen.findByTestId('git-init-card')).toBeInTheDocument();
    expect(screen.getByTestId('git-repo-selector-name')).toHaveTextContent('gamma');
    expect(screen.queryByTestId('git-sync')).not.toBeInTheDocument();
  });

  it('the branch label is disabled while the repo in focus is mid-operation', async () => {
    mockIpc({ [A]: { ...(repo() as Extract<GitStatus, { isRepo: true }>), state: 'rebasing' }, [B]: repo() });
    renderWithQuery(view([A, B]));
    expect(await screen.findByTestId('git-state-banner')).toBeInTheDocument();
    expect(screen.getByTestId('git-head')).toHaveClass('Mui-disabled');
  });
});
