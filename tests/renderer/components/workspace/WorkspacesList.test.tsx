import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { queryClient } from '../../../../src/renderer/lib/query-client.js';
import * as ipc from '../../../../src/renderer/lib/ipc.js';
import { registerWorkspaceManageOpener } from '../../../../src/renderer/lib/workspace-area-store.js';
import { registerUnsavedTabsGuard } from '../../../../src/renderer/lib/workspace-tabs-guard.js';
import { WorkspacesList } from '../../../../src/renderer/components/workspace/WorkspacesList.js';
import { renderWithQuery } from '../../test-utils.js';

const renderList = () => renderWithQuery(<WorkspacesList />, { client: queryClient });

const workspaces = [
  { id: 'w1', name: 'Acme', rootPath: '/repos/acme', createdAt: '', missingFolders: [] as string[], lastOpenedAt: '2026-10-01T10:00:00.000Z' },
  { id: 'w2', name: 'Bravo', rootPath: '/repos/bravo', createdAt: '', missingFolders: [] as string[], lastOpenedAt: '2026-10-03T10:00:00.000Z' },
  { id: 'w3', name: 'Charlie', rootPath: '/repos/charlie', createdAt: '', missingFolders: [] as string[], lastOpenedAt: '2026-10-02T10:00:00.000Z' },
  { id: 'w4', name: 'Delta', rootPath: '/repos/delta', createdAt: '', missingFolders: [] as string[], lastOpenedAt: '2026-09-01T10:00:00.000Z' },
];

beforeEach(() => {
  queryClient.clear();
  vi.restoreAllMocks();
  vi.spyOn(ipc, 'callIpc').mockImplementation(async (method: string) => {
    if (method === 'workspace.list') return workspaces;
    if (method === 'workspace.getActive') return null;
    return undefined;
  });
});

afterEach(() => {
  registerUnsavedTabsGuard(null);
});

describe('WorkspacesList', () => {
  it('lists workspaces newest first with their relative time', async () => {
    renderList();
    await screen.findByTestId('workspace-list-row-w2');
    const rows = screen.getAllByTestId(/^workspace-list-row-/);
    ['Bravo', 'Charlie', 'Acme', 'Delta'].forEach((name, i) => expect(rows[i]).toHaveTextContent(name));
    expect(screen.getByTestId('workspace-list-time-w2').textContent).not.toBe('');
  });

  it('lists every workspace, with no "Ver todos"', async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ id: `w${i}`, name: `ws ${i}`, rootPath: `/repos/${i}`, createdAt: '', missingFolders: [] }));
    vi.spyOn(ipc, 'callIpc').mockImplementation(async (method: string) => (method === 'workspace.list' ? many : null));
    renderList();
    await screen.findByTestId('workspace-list-row-w0');
    expect(screen.getAllByTestId(/^workspace-list-row-/)).toHaveLength(10);
    expect(screen.queryByTestId('workspaces-see-all')).not.toBeInTheDocument();
  });

  it('searches by name and folder', async () => {
    const user = userEvent.setup();
    renderList();
    await screen.findByTestId('workspace-list-row-w2');
    await user.type(screen.getByTestId('workspaces-search'), 'repos/delt');
    expect(screen.getAllByTestId(/^workspace-list-row-/)).toHaveLength(1);
    expect(screen.getByTestId('workspace-list-row-w4')).toBeInTheDocument();
  });

  it.each(['⋯', 'right-click'])('offers Abrir, Gerenciar and Revelar no Finder through %s', async (how) => {
    const user = userEvent.setup();
    const manage = vi.fn();
    registerWorkspaceManageOpener(manage);
    renderList();
    const row = await screen.findByTestId('workspace-list-row-w2');
    const openMenu = async (): Promise<void> => {
      if (how === '⋯') await user.click(screen.getByTestId('workspace-row-menu-w2'));
      else fireEvent.contextMenu(row);
    };
    await openMenu();
    expect(ipc.callIpc).not.toHaveBeenCalledWith('workspace.switchTo', expect.anything());
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Abrir', 'Gerenciar', 'Revelar no Finder']);
    await user.click(screen.getByRole('menuitem', { name: 'Gerenciar' }));
    expect(manage).toHaveBeenCalledWith('w2');
    await openMenu();
    await user.click(await screen.findByRole('menuitem', { name: 'Revelar no Finder' }));
    expect(ipc.callIpc).toHaveBeenCalledWith('openWith.revealWorkspace', { id: 'w2' });
    await openMenu();
    await user.click(await screen.findByRole('menuitem', { name: 'Abrir' }));
    await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('workspace.switchTo', { id: 'w2' }));
    registerWorkspaceManageOpener(null);
  });

  it('warns about a missing folder instead of showing the time', async () => {
    vi.spyOn(ipc, 'callIpc').mockImplementation(async (method: string) =>
      method === 'workspace.list' ? [{ ...workspaces[0]!, missingFolders: ['/repos/acme'] }] : null,
    );
    renderList();
    const row = await screen.findByTestId('workspace-list-row-w1');
    expect(screen.getByTestId('workspace-list-time-w1')).toHaveTextContent('não encontrada');
    expect(row.querySelector('.lucide-triangle-alert')).not.toBeNull();
  });

  it('shows an empty message when nothing matches', async () => {
    const user = userEvent.setup();
    renderList();
    await screen.findByTestId('workspace-list-row-w2');
    await user.type(screen.getByTestId('workspaces-search'), 'zzz');
    expect(screen.getByTestId('workspaces-empty')).toBeInTheDocument();
  });

  it('has no app destinations in the body — those live in the rail', async () => {
    renderList();
    await screen.findByTestId('workspace-list-row-w2');
    expect(screen.queryByTestId('explorer-area-workspaces')).not.toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('switches to a workspace on click', async () => {
    const user = userEvent.setup();
    renderList();
    await user.click(await screen.findByTestId('workspace-list-row-w2'));
    await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('workspace.switchTo', { id: 'w2' }));
  });

  it('does not switch when the unsaved-tabs guard declines', async () => {
    const user = userEvent.setup();
    registerUnsavedTabsGuard(async () => false);
    renderList();
    await user.click(await screen.findByTestId('workspace-list-row-w2'));
    expect(ipc.callIpc).not.toHaveBeenCalledWith('workspace.switchTo', expect.anything());
  });
});
