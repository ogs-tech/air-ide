import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BranchPicker } from '../../../../../src/renderer/components/workspace/git/BranchPicker.js';
import { useGitActions } from '../../../../../src/renderer/components/workspace/git/use-git-actions.js';
import type { GitBranch, GitBranchHead } from '../../../../../src/shared/git.js';
import { mockApi, ok, renderWithQuery, type CallSpy } from '../../../test-utils.js';

const NOW = '2026-12-10T12:00:00Z';
const local = (name: string, extra: Partial<GitBranch> = {}): GitBranch => ({
  name,
  kind: 'local',
  current: false,
  committedAt: NOW,
  subject: `work on ${name}`,
  ...extra,
});

const BRANCHES: GitBranch[] = [
  local('main', { current: true }),
  local('feat/login'),
  local('feat/wt', { worktree: '/tmp/wt-feat' }),
  { name: 'origin/feat/remote', kind: 'remote', current: false, committedAt: NOW, subject: 'r' },
];
const HEAD: GitBranchHead = { name: 'main', oid: 'abc1234', ahead: 0, behind: 0 };

let call: CallSpy;
let switchResult: { previous: string | null };

function respond(overrides: Record<string, (params: unknown) => unknown> = {}) {
  call.mockImplementation(async (method: string, params: unknown) => {
    const custom = overrides[method];
    if (custom) return custom(params);
    if (method === 'git.branches') return ok({ branches: BRANCHES });
    if (method === 'git.switch') return ok(switchResult);
    return ok(undefined);
  });
}

function Harness({ head = HEAD }: { head?: GitBranchHead }) {
  const actions = useGitActions();
  const [open, setOpen] = useState(true);
  return (
    <>
      <div data-testid="anchor" />
      <BranchPicker
        anchorEl={document.body}
        open={open}
        onClose={() => setOpen(false)}
        head={head}
        actions={actions}
      />
      {actions.error && <div data-testid="outer-error">{actions.error.message}</div>}
    </>
  );
}

const switchCalls = () => call.mock.calls.filter(([m]) => m === 'git.switch');

beforeEach(() => {
  call = mockApi();
  switchResult = { previous: 'main' };
  respond();
});

describe('BranchPicker', () => {
  it('renders local, remote and worktree rows', async () => {
    renderWithQuery(<Harness />);
    expect(await screen.findByTestId('branch-row-feat/login')).toBeTruthy();
    expect(screen.getByText('Locais')).toBeTruthy();
    expect(screen.getByText('Remotas')).toBeTruthy();
    expect(screen.getByTestId('branch-row-origin/feat/remote')).toBeTruthy();
    const wt = screen.getByTestId('branch-row-feat/wt');
    expect(within(wt).getByText('worktree')).toBeTruthy();
    expect(within(wt).getByText('/tmp/wt-feat')).toBeTruthy();
    expect(screen.getByTestId('branch-row-main').getAttribute('aria-current')).toBe('true');
  });

  it('picking a branch calls git.switch and shows the undo toast', async () => {
    renderWithQuery(<Harness />);
    await userEvent.click(await screen.findByTestId('branch-row-feat/login'));
    await waitFor(() => expect(switchCalls()).toEqual([['git.switch', { branch: 'feat/login' }]]));
    const toast = await screen.findByTestId('toast');
    expect(toast.textContent).toContain('Trocou para feat/login');
    expect(screen.getByTestId('toast-action').textContent).toBe('Voltar para main');
    await waitFor(() => expect(screen.queryByTestId('branch-picker')).toBeNull());
  });

  it('a remote row switches to its short name', async () => {
    renderWithQuery(<Harness />);
    await userEvent.click(await screen.findByTestId('branch-row-origin/feat/remote'));
    await waitFor(() => expect(switchCalls()).toEqual([['git.switch', { branch: 'feat/remote' }]]));
  });

  it('undo calls git.switch with the previous branch', async () => {
    renderWithQuery(<Harness />);
    await userEvent.click(await screen.findByTestId('branch-row-feat/login'));
    await userEvent.click(await screen.findByTestId('toast-action'));
    await waitFor(() =>
      expect(switchCalls()).toEqual([
        ['git.switch', { branch: 'feat/login' }],
        ['git.switch', { branch: 'main' }],
      ]),
    );
  });

  it('no undo action when previous is null', async () => {
    switchResult = { previous: null };
    renderWithQuery(<Harness head={{ name: null, oid: 'abc1234', ahead: 0, behind: 0 }} />);
    await userEvent.click(await screen.findByTestId('branch-row-feat/login'));
    expect((await screen.findByTestId('toast')).textContent).toContain('Trocou para feat/login');
    expect(screen.queryByTestId('toast-action')).toBeNull();
  });

  it('picking the current branch just closes', async () => {
    renderWithQuery(<Harness />);
    await userEvent.click(await screen.findByTestId('branch-row-main'));
    await waitFor(() => expect(screen.queryByTestId('branch-picker')).toBeNull());
    expect(switchCalls()).toEqual([]);
  });

  it('picking a worktree row asks before removing and never calls git.switch first', async () => {
    renderWithQuery(<Harness />);
    await userEvent.click(await screen.findByTestId('branch-row-feat/wt'));
    const notice = await screen.findByTestId('branch-worktree-notice');
    expect(notice.textContent).toContain('/tmp/wt-feat');
    expect(within(notice).getByRole('button', { name: 'Remover worktree e trocar' })).toBeTruthy();
    expect(within(notice).getByRole('button', { name: 'Cancelar' })).toBeTruthy();
    expect(switchCalls()).toEqual([]);
    expect(call.mock.calls.some(([m]) => m === 'git.removeWorktree')).toBe(false);
    await userEvent.click(within(notice).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByTestId('branch-worktree-notice')).toBeNull();
  });

  it('confirming removes the worktree then switches', async () => {
    renderWithQuery(<Harness />);
    await userEvent.click(await screen.findByTestId('branch-row-feat/wt'));
    await userEvent.click(await screen.findByRole('button', { name: 'Remover worktree e trocar' }));
    await waitFor(() => expect(switchCalls()).toEqual([['git.switch', { branch: 'feat/wt' }]]));
    const order = call.mock.calls.map(([m]) => m).filter((m) => m === 'git.removeWorktree' || m === 'git.switch');
    expect(order).toEqual(['git.removeWorktree', 'git.switch']);
    expect(call).toHaveBeenCalledWith('git.removeWorktree', { path: '/tmp/wt-feat' });
  });

  it("a refused removal shows git's message and offers retry, with no force option", async () => {
    let attempts = 0;
    respond({
      'git.removeWorktree': () => {
        attempts += 1;
        return attempts === 1
          ? { ok: false, error: { kind: 'io', message: 'contains modified or untracked files' } }
          : ok(undefined);
      },
    });
    renderWithQuery(<Harness />);
    await userEvent.click(await screen.findByTestId('branch-row-feat/wt'));
    await userEvent.click(await screen.findByRole('button', { name: 'Remover worktree e trocar' }));
    const error = await screen.findByTestId('branch-error');
    expect(error.textContent).toContain('contains modified or untracked files');
    expect(screen.getByTestId('branch-picker')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /for[çc]/i })).toBeNull();
    expect(screen.queryByTestId('outer-error')).toBeNull();
    expect(switchCalls()).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(switchCalls()).toEqual([['git.switch', { branch: 'feat/wt' }]]));
  });

  it('a refused switch keeps the popover open with git\'s message', async () => {
    respond({
      'git.switch': () => ({ ok: false, error: { kind: 'conflict', message: 'local changes would be overwritten' } }),
    });
    renderWithQuery(<Harness />);
    await userEvent.click(await screen.findByTestId('branch-row-feat/login'));
    expect((await screen.findByTestId('branch-error')).textContent).toContain('local changes would be overwritten');
    expect(screen.getByTestId('branch-picker')).toBeTruthy();
  });

  it('retry after the worktree was removed but the switch failed does not remove again', async () => {
    let switches = 0;
    respond({
      'git.switch': () => {
        switches += 1;
        return switches === 1 ? { ok: false, error: { kind: 'conflict', message: 'busy' } } : ok(switchResult);
      },
    });
    renderWithQuery(<Harness />);
    await userEvent.click(await screen.findByTestId('branch-row-feat/wt'));
    await userEvent.click(await screen.findByRole('button', { name: 'Remover worktree e trocar' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(switchCalls()).toHaveLength(2));
    expect(call.mock.calls.filter(([m]) => m === 'git.removeWorktree')).toHaveLength(1);
  });

  it('searching an unknown name offers create and calls git.createBranch', async () => {
    renderWithQuery(<Harness />);
    const search = await screen.findByTestId('branch-search');
    await userEvent.type(within(search).getByRole('textbox'), 'feat/brand-new');
    const create = await screen.findByTestId('branch-create');
    expect(create.textContent).toContain('feat/brand-new');
    expect(create.textContent).toContain('main');
    await userEvent.click(create);
    await waitFor(() => expect(call).toHaveBeenCalledWith('git.createBranch', { name: 'feat/brand-new' }));
    expect((await screen.findByTestId('toast')).textContent).toContain('feat/brand-new');
  });

  it('Enter picks the first matching row', async () => {
    renderWithQuery(<Harness />);
    const input = within(await screen.findByTestId('branch-search')).getByRole('textbox');
    await userEvent.type(input, 'login');
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(switchCalls()).toEqual([['git.switch', { branch: 'feat/login' }]]));
  });

  it('Esc closes the picker', async () => {
    renderWithQuery(<Harness />);
    const input = within(await screen.findByTestId('branch-search')).getByRole('textbox');
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('branch-picker')).toBeNull());
  });

  it('fetches only while open and for the given folder', async () => {
    const spy = vi.fn();
    respond({ 'git.branches': (p) => (spy(p), ok({ branches: BRANCHES })) });
    function Folder() {
      const actions = useGitActions('/ws2');
      return (
        <BranchPicker anchorEl={document.body} open onClose={() => {}} head={HEAD} folder="/ws2" folderLabel="api" actions={actions} />
      );
    }
    renderWithQuery(<Folder />);
    await screen.findByTestId('branch-row-main');
    expect(spy).toHaveBeenCalledWith({ folder: '/ws2' });
    expect(screen.getByTestId('branch-picker').textContent).toContain('api');
  });
});
