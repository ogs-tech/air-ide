import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { GitFooterChip } from '../../../../src/renderer/components/shell/GitFooterChip.js';
import { getGitFocusRequest, resetGitFocusRequest } from '../../../../src/renderer/lib/git-focus-store.js';
import { onMenuCommand } from '../../../../src/renderer/lib/menu-commands.js';
import { publishShellStatus, resetShellStatus } from '../../../../src/renderer/lib/shell-status-store.js';
import type { GitStatus } from '../../../../src/shared/git.js';
import { fail, mockApi, ok, renderWithShell, type CallSpy } from '../../test-utils.js';

const A = '/ws/alpha';
const B = '/ws/beta';
const C = '/ws/gamma';

const workspace = (folders: string[]) => ({
  id: 'w1',
  name: 'ws',
  rootPath: folders[0],
  ...(folders.length > 1 ? { extraFolders: folders.slice(1) } : {}),
  createdAt: '2026-01-01T00:00:00Z',
});

const repo = (over: { name?: string | null; ahead?: number; behind?: number; dirty?: number } = {}): GitStatus => ({
  isRepo: true,
  head: { name: over.name === undefined ? 'main' : over.name, oid: 'abc', upstream: 'origin/main', ahead: over.ahead ?? 0, behind: over.behind ?? 0 },
  state: 'clean',
  files: Array.from({ length: over.dirty ?? 0 }, (_, i) => ({ path: `f${i}.ts`, index: 'unmodified' as const, worktree: 'modified' as const, conflicted: false })),
  truncated: false,
});

let call: CallSpy;
function setup(folders: string[] | null, statuses: Record<string, GitStatus | 'error'>) {
  call.mockImplementation(async (method: string, params?: { folder?: string }) => {
    if (method === 'workspace.getActive') return ok(folders === null ? null : workspace(folders));
    if (method === 'git.status') {
      const key = params?.folder ?? folders?.[0] ?? '';
      const s = statuses[key];
      return s === 'error' || s === undefined ? fail('internal', 'boom') : ok(s);
    }
    if (method === 'git.sync') return ok({ action: 'push' });
    return ok(null);
  });
}
const render = () => renderWithShell(<GitFooterChip />);

beforeEach(() => {
  call = mockApi();
  resetGitFocusRequest();
});
afterEach(() => {
  resetShellStatus();
  resetGitFocusRequest();
});

describe('GitFooterChip', () => {
  it("shows the active file's repo with ahead and a dirty dot", async () => {
    setup([A, B], { [A]: repo({ name: 'main', dirty: 1 }), [B]: repo({ name: 'develop', ahead: 2, dirty: 1 }) });
    publishShellStatus({ activePath: 'beta/src/x.ts' });
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toHaveTextContent('develop'));
    expect(screen.getByTestId('status-git-ahead')).toHaveTextContent('↑2');
    expect(screen.getByTestId('status-git-dirty')).toBeInTheDocument();
  });

  it('shows only the branch name when clean and in sync', async () => {
    setup([A, B], { [A]: repo(), [B]: repo({ name: 'develop' }) });
    publishShellStatus({ activePath: 'beta/x.ts' });
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toHaveTextContent(/^develop$/));
    expect(screen.queryByTestId('status-git-ahead')).not.toBeInTheDocument();
    expect(screen.queryByTestId('status-git-dirty')).not.toBeInTheDocument();
  });

  it('with no active file and several dirty repos, shows the first one plus a "+1 repo" hint', async () => {
    setup([A, B, C], { [A]: repo(), [B]: repo({ name: 'develop', dirty: 1 }), [C]: repo({ name: 'next', dirty: 2 }) });
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toHaveTextContent('develop'));
    expect(screen.getByTestId('status-git-more')).toHaveTextContent('+1 repo');
  });

  it('falls back to the first dirty repo when the active file belongs to no repo', async () => {
    setup([A, B], { [A]: repo(), [B]: repo({ name: 'develop', dirty: 1 }) });
    publishShellStatus({ activePath: 'README.md' });
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toHaveTextContent('develop'));
  });

  it('shows the repo when the other folder has no git, and says so when none has', async () => {
    setup([A, B], { [A]: { isRepo: false }, [B]: repo({ name: 'develop' }) });
    const first = render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toHaveTextContent('develop'));
    first.unmount();

    setup([A, B], { [A]: { isRepo: false }, [B]: { isRepo: false } });
    render();
    expect(await screen.findByText('Sem repositório git')).toBeInTheDocument();
    expect(screen.queryByTestId('status-branch')).not.toBeInTheDocument();
  });

  it('keeps the other repo when one status fails, and flags the failing one in the popover', async () => {
    setup([A, B], { [A]: 'error', [B]: repo({ name: 'develop' }) });
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toHaveTextContent('develop'));
    await userEvent.click(screen.getByTestId('status-git'));
    const bad = await screen.findByTestId('git-popover-row-alpha');
    expect(within(bad).getByTestId('git-popover-row-error')).toBeInTheDocument();
    expect(screen.getByTestId('git-popover-row-beta')).toBeInTheDocument();
  });

  it('shows HEAD for a detached head and offers no sync', async () => {
    setup([A], { [A]: repo({ name: null }) });
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toHaveTextContent(/^HEAD$/));
    await userEvent.click(screen.getByTestId('status-git'));
    await screen.findByTestId('git-popover');
    expect(screen.queryByTestId('repo-sync')).not.toBeInTheDocument();
  });

  it('opens a popover listing every repo, dirty first', async () => {
    setup([A, B], { [A]: repo({ name: 'main' }), [B]: repo({ name: 'develop', dirty: 1 }) });
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toBeInTheDocument());
    await userEvent.click(screen.getByTestId('status-git'));
    const popover = await screen.findByTestId('git-popover');
    expect(popover).toHaveTextContent('Repositórios · 2');
    const rows = within(popover).getAllByTestId(/^git-popover-row-(alpha|beta)$/).map((r) => r.getAttribute('data-testid'));
    expect(rows).toEqual(['git-popover-row-beta', 'git-popover-row-alpha']);
  });

  it('opens the Git view on that repo when a row is clicked', async () => {
    setup([A, B], { [A]: repo(), [B]: repo({ dirty: 1 }) });
    const onView = vi.fn();
    const off = onMenuCommand('view-git', onView);
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toBeInTheDocument());
    await userEvent.click(screen.getByTestId('status-git'));
    await userEvent.click(await screen.findByTestId('git-popover-row-alpha'));
    expect(onView).toHaveBeenCalledTimes(1);
    expect(getGitFocusRequest()?.folder).toBe(A);
    await waitFor(() => expect(screen.queryByTestId('git-popover')).not.toBeInTheDocument());
    off();
  });

  it('syncing from a row does not navigate away', async () => {
    setup([A], { [A]: repo({ ahead: 1 }) });
    const onView = vi.fn();
    const off = onMenuCommand('view-git', onView);
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toBeInTheDocument());
    await userEvent.click(screen.getByTestId('status-git'));
    await userEvent.click(await screen.findByTestId('repo-sync'));
    await waitFor(() => expect(call).toHaveBeenCalledWith('git.sync', { folder: A }));
    expect(onView).not.toHaveBeenCalled();
    off();
  });

  it('opens from the keyboard', async () => {
    setup([A], { [A]: repo() });
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toBeInTheDocument());
    act(() => screen.getByTestId('status-git').focus());
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByTestId('git-popover')).toBeInTheDocument();
  });

  it('renders nothing at Início and asks git nothing', async () => {
    setup(null, {});
    const { container } = render();
    await waitFor(() => expect(call).toHaveBeenCalledWith('workspace.getActive', expect.anything()));
    expect(container).toBeEmptyDOMElement();
    expect(call.mock.calls.some(([m]) => m === 'git.status')).toBe(false);
  });

  it('single-folder workspace: chip plus a one-row popover, queried like the Git view', async () => {
    setup([A], { [A]: repo({ name: 'main', dirty: 1 }) });
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toHaveTextContent('main'));
    expect(call).toHaveBeenCalledWith('git.status', {});
    await userEvent.click(screen.getByTestId('status-git'));
    expect(await screen.findByTestId('git-popover')).toHaveTextContent('Repositórios · 1');
  });

  it('popover rows are never dimmed or marked: no "limpo", no dash, no side bar on the repo in focus', async () => {
    setup([A, B], { [A]: repo({ dirty: 1 }), [B]: repo({ name: 'develop' }) });
    publishShellStatus({ activePath: 'beta/x.ts' });
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toHaveTextContent('develop'));
    await userEvent.click(screen.getByTestId('status-git'));
    const row = await screen.findByTestId('git-popover-row-beta');
    expect(row).not.toHaveStyle({ opacity: '0.55' });
    expect(getComputedStyle(row).boxShadow).toBe('');
    expect(row).not.toHaveTextContent('limpo');
    expect(row).not.toHaveTextContent('—');
    expect(row).not.toHaveTextContent(/M \d/);
    expect(within(row).getByTitle(B)).toHaveStyle({ flexShrink: '0', maxWidth: '60%' });
  });

  it('a clean repo that diverged shows the arrows and no pill', async () => {
    setup([A], { [A]: repo({ ahead: 2 }) });
    render();
    await waitFor(() => expect(screen.getByTestId('status-branch')).toBeInTheDocument());
    await userEvent.click(screen.getByTestId('status-git'));
    const row = await screen.findByTestId('git-popover-row-alpha');
    expect(row).toHaveTextContent('↑2');
    expect(row).not.toHaveTextContent(/M \d/);
  });
});
