import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material';
import { queryClient } from '../../../../src/renderer/lib/query-client.js';
import * as ipc from '../../../../src/renderer/lib/ipc.js';
import { createAppTheme } from '../../../../src/renderer/theme.js';
import { WorkspaceManageTab } from '../../../../src/renderer/screens/workspaces/WorkspaceManageTab.js';
import * as undoStore from '../../../../src/renderer/lib/workspace-undo-store.js';
import { clearWorkspaceUndo, type WorkspaceUndoOffer } from '../../../../src/renderer/lib/workspace-undo-store.js';
import { registerQuitGuard, registerUnsavedTabsGuard } from '../../../../src/renderer/lib/workspace-tabs-guard.js';
import { mockApi } from '../../test-utils.js';

const loja = { id: 'w1', name: 'loja', rootPath: '/repos/loja', createdAt: '', missingFolders: [] as string[] };
let call: ReturnType<typeof vi.fn>;
const offered: WorkspaceUndoOffer[] = [];
const guard = vi.fn(async () => true);

beforeEach(() => {
  queryClient.clear();
  vi.restoreAllMocks();
  call = vi.fn(async (method: string) => (method === 'workspace.list' ? [loja] : undefined));
  vi.spyOn(ipc, 'callIpc').mockImplementation(call as unknown as typeof ipc.callIpc);
});

const renderTab = async (): Promise<HTMLInputElement> => {
  render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <WorkspaceManageTab workspaceId="w1" />
      </ThemeProvider>
    </QueryClientProvider>,
  );
  return (await screen.findByTestId('workspace-manage-name')) as HTMLInputElement;
};

describe('WorkspaceManageTab name', () => {
  it('saves on Enter', async () => {
    const user = userEvent.setup();
    const input = await renderTab();
    await user.clear(input);
    await user.type(input, ' store {Enter}');
    await waitFor(() => expect(call).toHaveBeenCalledWith('workspace.rename', { id: 'w1', name: 'store' }));
    expect(call.mock.calls.filter(([method]) => method === 'workspace.rename')).toHaveLength(1);
  });

  it('saves when the field loses focus', async () => {
    const input = await renderTab();
    fireEvent.change(input, { target: { value: 'store' } });
    fireEvent.blur(input);
    await waitFor(() => expect(call).toHaveBeenCalledWith('workspace.rename', { id: 'w1', name: 'store' }));
  });

  it('puts the old name back on Esc, and a following blur saves nothing', async () => {
    const input = await renderTab();
    fireEvent.change(input, { target: { value: 'draft' } });
    fireEvent.keyDown(input, { key: 'Escape' });
    fireEvent.blur(input);
    expect(input).toHaveValue('loja');
    expect(call).not.toHaveBeenCalledWith('workspace.rename', expect.anything());
  });

  it('saves neither an empty name, which is explained, nor an unchanged one', async () => {
    const input = await renderTab();
    fireEvent.change(input, { target: { value: '  ' } });
    expect(screen.getByText('O workspace precisa de um nome. O anterior será mantido.')).toBeInTheDocument();
    fireEvent.blur(input);
    expect(input).toHaveValue('loja');
    fireEvent.change(input, { target: { value: 'loja' } });
    fireEvent.blur(input);
    expect(call).not.toHaveBeenCalledWith('workspace.rename', expect.anything());
  });
});

describe('WorkspaceManageTab folders and removal', () => {
  const two = { ...loja, extraFolders: ['/repos/api'] };
  let listed: (typeof two)[] | (typeof loja)[];
  let sessions: unknown[];
  let terminals: unknown[];
  let active: unknown;
  let picked: string;

  beforeEach(() => {
    mockApi();
    guard.mockClear();
    registerUnsavedTabsGuard(guard);
    registerQuitGuard(async () => true);
    clearWorkspaceUndo();
    offered.length = 0;
    listed = [two];
    sessions = [];
    terminals = [];
    active = null;
    picked = '/repos/nova';
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.list') return listed;
      if (method === 'workspace.getActive') return active;
      if (method === 'session.list') return sessions;
      if (method === 'terminal.list') return terminals;
      if (method === 'dialog.selectFolder') return { canceled: false, path: picked };
      return two;
    });
    vi.spyOn(undoStore, 'offerWorkspaceUndo').mockImplementation((offer) => void offered.push(offer));
  });

  const running = (scopeId: string) => ({ sessionId: 's1', scopeId, status: 'running' });
  const edits = () => call.mock.calls.filter(([m]) => /^workspace\.(addFolder|removeFolder|relocateFolder|delete)$/.test(m as string));
  const open = async (): Promise<void> => {
    await renderTab();
    await waitFor(() => expect(call).toHaveBeenCalledWith('session.list'));
    await act(async () => {});
  };

  it('has no × on a single folder', async () => {
    listed = [loja];
    await open();
    expect(screen.queryByTestId('workspace-folder-remove-loja')).not.toBeInTheDocument();
    expect(screen.queryByText('Hooks, MCP e plugins valem só para a primeira pasta.')).not.toBeInTheDocument();
  });

  it('offers × on two or more folders and says what only follows the first', async () => {
    await open();
    expect(screen.getByTestId('workspace-folder-remove-loja')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-folder-remove-api')).toBeInTheDocument();
    expect(screen.getByText('Hooks, MCP e plugins valem só para a primeira pasta.')).toBeInTheDocument();
  });

  it('highlights a missing folder and offers to locate it', async () => {
    listed = [{ ...two, missingFolders: ['/repos/api'] }];
    await open();
    const row = screen.getByTestId('workspace-folder-api');
    expect(row).toHaveTextContent('não encontrada');
    expect(within(row).getByRole('button', { name: 'Localizar…' })).toBeInTheDocument();
    expect(screen.getByTestId('workspace-folder-loja')).not.toHaveTextContent('não encontrada');
  });

  it('asks in the row when something is running, with Cancelar focused, before any call', async () => {
    const user = userEvent.setup();
    sessions = [running('w1')];
    await open();
    await user.click(screen.getByTestId('workspace-folder-remove-api'));
    expect(screen.getByText('Remover api do workspace?')).toBeInTheDocument();
    expect(screen.getByText('Encerra 1 sessão em execução.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    expect(edits()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Encerrar e remover' }));
    await waitFor(() => expect(edits()).toHaveLength(1));
    expect(offered).toEqual([]);
  });

  it('removes at once when nothing is running, and offers undo', async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByTestId('workspace-folder-remove-api'));
    await waitFor(() => expect(call).toHaveBeenCalledWith('workspace.removeFolder', { id: 'w1', path: '/repos/api' }));
    const { missingFolders: _missing, ...record } = two;
    await waitFor(() => expect(offered).toEqual([{ message: 'Pasta api removida do workspace', before: record, reopen: false, leavesMissing: false }]));
  });

  it.each([
    ['add', 'workspace-add-folder', 'Adicionar nova?', 'Encerrar e adicionar'],
    ['relocate', 'workspace-folder-relocate-api', 'Localizar api?', 'Encerrar e localizar'],
  ])('%s asks only after the folder is picked, and offers no undo', async (_how, control, question, confirm) => {
    const user = userEvent.setup();
    listed = [{ ...two, missingFolders: ['/repos/api'] }];
    sessions = [running('w1')];
    await open();
    await user.click(screen.getByTestId(control));
    expect(await screen.findByText(question)).toBeInTheDocument();
    expect(call).toHaveBeenCalledWith('dialog.selectFolder', {});
    expect(edits()).toEqual([]);
    await user.click(screen.getByRole('button', { name: confirm }));
    await waitFor(() => expect(edits()).toHaveLength(1));
    expect(offered).toEqual([]);
  });

  it('counts a closed workspace’s sessions by scope and ignores the open one’s terminals', async () => {
    const user = userEvent.setup();
    active = { ...loja, id: 'w9' };
    sessions = [running('w9'), { ...running('w1'), status: 'exited' }];
    terminals = [{ terminalId: 't1', workspaceId: 'w9', status: 'running' }];
    await open();
    await user.click(screen.getByTestId('workspace-remove'));
    await waitFor(() => expect(call).toHaveBeenCalledWith('workspace.delete', { id: 'w1' }));
    expect(screen.queryByTestId('workspace-question')).not.toBeInTheDocument();
    await waitFor(() => expect(offered).toEqual([expect.objectContaining({ message: 'loja removido', reopen: false })]));
  });

  it('asks about the open workspace’s terminals once, and reopens it on undo', async () => {
    const user = userEvent.setup();
    active = two;
    await open();
    await user.click(screen.getByTestId('workspace-remove'));
    await waitFor(() => expect(offered).toEqual([expect.objectContaining({ reopen: true })]));
    expect(guard).toHaveBeenCalledWith({ terminalsConfirmed: true });
  });

  it('drops the open workspace’s tabs when an edit leaves it with a missing folder, which goes to Início', async () => {
    const user = userEvent.setup();
    listed = [{ ...two, missingFolders: ['/repos/api'] }];
    active = two;
    await open();
    await user.click(screen.getByTestId('workspace-folder-remove-loja'));
    await waitFor(() => expect(guard).toHaveBeenCalledWith({ terminalsConfirmed: true }));
  });

  it.each([
    ['a healthy edit', [] as string[], 'workspace-folder-remove-api'],
    ['an edit that goes to Início', ['/repos/api'], 'workspace-folder-remove-loja'],
  ])('offers no undo when the unsaved-changes dialog cancels %s', async (_how, missingFolders, control) => {
    const user = userEvent.setup();
    listed = [{ ...two, missingFolders }];
    active = two;
    registerQuitGuard(async () => false);
    guard.mockResolvedValueOnce(false);
    await open();
    await user.click(screen.getByTestId(control));
    await act(async () => {});
    expect(edits()).toEqual([]);
    expect(offered).toEqual([]);
  });

  it('offers no undo when removing the open workspace is cancelled', async () => {
    const user = userEvent.setup();
    active = two;
    guard.mockResolvedValueOnce(false);
    await open();
    await user.click(screen.getByTestId('workspace-remove'));
    await act(async () => {});
    expect(edits()).toEqual([]);
    expect(offered).toEqual([]);
  });
});
