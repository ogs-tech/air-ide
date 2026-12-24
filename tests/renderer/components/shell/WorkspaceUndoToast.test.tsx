import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material';
import { queryClient } from '../../../../src/renderer/lib/query-client.js';
import * as ipc from '../../../../src/renderer/lib/ipc.js';
import { createAppTheme } from '../../../../src/renderer/theme.js';
import { WorkspaceUndoToast } from '../../../../src/renderer/components/shell/WorkspaceUndoToast.js';
import { clearWorkspaceUndo, offerWorkspaceUndo } from '../../../../src/renderer/lib/workspace-undo-store.js';
import { registerQuitGuard, registerUnsavedTabsGuard } from '../../../../src/renderer/lib/workspace-tabs-guard.js';
import { registerWorkspaceManageOpener } from '../../../../src/renderer/lib/workspace-area-store.js';
import { mockApi } from '../../test-utils.js';

const before = { id: 'w1', name: 'loja', rootPath: '/repos/loja', createdAt: '' };
let call: ReturnType<typeof vi.fn>;
let sessions: unknown[];
let terminals: unknown[];
let active: unknown;
let restoreError: Error | null;

beforeEach(() => {
  queryClient.clear();
  vi.restoreAllMocks();
  mockApi();
  clearWorkspaceUndo();
  sessions = [];
  terminals = [];
  active = null;
  restoreError = null;
  call = vi.fn(async (method: string) => {
    if (method === 'session.list') return sessions;
    if (method === 'terminal.list') return terminals;
    if (method === 'workspace.getActive') return active;
    if (method === 'workspace.list') return [];
    if (method === 'workspace.restore' && restoreError) throw restoreError;
    return undefined;
  });
  vi.spyOn(ipc, 'callIpc').mockImplementation(call as unknown as typeof ipc.callIpc);
});

const renderToast = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <WorkspaceUndoToast />
      </ThemeProvider>
    </QueryClientProvider>,
  );

const offer = (over: { message?: string; reopen?: boolean } = {}) =>
  act(() => offerWorkspaceUndo({ message: 'loja removido', before, reopen: false, ...over }));

describe('WorkspaceUndoToast', () => {
  it('restores the record as it was, without opening it', async () => {
    const user = userEvent.setup();
    renderToast();
    offer();
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(call).toHaveBeenCalledWith('workspace.restore', { workspace: before }));
    expect(call).not.toHaveBeenCalledWith('workspace.switchTo', expect.anything());
  });

  it('opens it again when it was the open one', async () => {
    const user = userEvent.setup();
    renderToast();
    offer({ reopen: true });
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(call).toHaveBeenCalledWith('workspace.switchTo', { id: 'w1' }));
  });

  it('keeps only the latest offer, and says which', async () => {
    renderToast();
    offer({ message: 'Pasta a removida do workspace' });
    offer({ message: 'Pasta b removida do workspace' });
    expect(await screen.findByText('Pasta b removida do workspace')).toBeInTheDocument();
    expect(screen.queryByText('Pasta a removida do workspace')).not.toBeInTheDocument();
  });

  it('goes away when a session starts in that workspace', async () => {
    renderToast();
    offer();
    await screen.findByText('loja removido');
    sessions = [{ sessionId: 's1', scopeId: 'w1', status: 'running' }];
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(screen.queryByText('loja removido')).not.toBeInTheDocument());
  });

  it('goes away when a terminal starts while that workspace is open', async () => {
    active = { ...before };
    renderToast();
    offer();
    await screen.findByText('loja removido');
    terminals = [{ terminalId: 't1', workspaceId: 'w1', status: 'running' }];
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(screen.queryByText('loja removido')).not.toBeInTheDocument());
  });

  it('shows why a restore was refused', async () => {
    const user = userEvent.setup();
    restoreError = new Error('/repos/loja already belongs to workspace "outro"');
    renderToast();
    offer();
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    expect(await screen.findByText('/repos/loja already belongs to workspace "outro"')).toBeInTheDocument();
  });

  it('drops the tabs and shows the management tab when restoring sends the open workspace to Início', async () => {
    const user = userEvent.setup();
    const guard = vi.fn(async () => true);
    const opener = vi.fn();
    registerUnsavedTabsGuard(guard);
    registerQuitGuard(async () => true);
    registerWorkspaceManageOpener(opener);
    active = { ...before };
    renderToast();
    await waitFor(() => expect(call).toHaveBeenCalledWith('workspace.getActive', {}));
    await act(async () => {});
    act(() => offerWorkspaceUndo({ message: 'Pasta api removida do workspace', before, reopen: false, leavesMissing: true }));
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(opener).toHaveBeenCalledWith('w1'));
    expect(guard).toHaveBeenCalledWith({ terminalsConfirmed: true });
    registerUnsavedTabsGuard(null);
    registerWorkspaceManageOpener(null);
  });
});
