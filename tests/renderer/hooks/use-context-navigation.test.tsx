import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from '../../../src/renderer/lib/query-client.js';
import * as ipc from '../../../src/renderer/lib/ipc.js';
import { useContextNavigation } from '../../../src/renderer/hooks/use-context-navigation.js';
import { useWorkspaces } from '../../../src/renderer/hooks/use-workspaces.js';
import { registerWorkspaceManageOpener } from '../../../src/renderer/lib/workspace-area-store.js';
import { registerUnsavedTabsGuard } from '../../../src/renderer/lib/workspace-tabs-guard.js';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
);

const broken = { id: 'w2', name: 'loja', rootPath: '/repos/loja', createdAt: '', missingFolders: ['/repos/loja'] };
let call: ReturnType<typeof vi.fn>;
const opener = vi.fn();
const guard = vi.fn(async () => true);

beforeEach(() => {
  queryClient.clear();
  vi.restoreAllMocks();
  opener.mockClear();
  guard.mockClear();
  call = vi.fn(async (method: string) => {
    if (method === 'workspace.list') return [broken];
    if (method === 'workspace.getActive') return null;
    if (method === 'dialog.selectFolder') return { canceled: false, path: '/repos/loja' };
    return undefined;
  });
  vi.spyOn(ipc, 'callIpc').mockImplementation(call as unknown as typeof ipc.callIpc);
  registerWorkspaceManageOpener(opener);
  registerUnsavedTabsGuard(guard);
});

afterEach(() => {
  registerWorkspaceManageOpener(null);
  registerUnsavedTabsGuard(null);
});

const setup = async () => {
  const view = renderHook(() => ({ navigation: useContextNavigation(), list: useWorkspaces() }), { wrapper });
  await waitFor(() => expect(view.result.current.list.data).toBeDefined());
  return view.result;
};

describe('useContextNavigation with a missing folder', () => {
  it('switchTo opens the management tab instead of switching', async () => {
    const result = await setup();
    await act(() => result.current.navigation.switchTo('w2'));
    expect(opener).toHaveBeenCalledWith('w2');
    expect(guard).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalledWith('workspace.switchTo', expect.anything());
  });

  it('openFolder does the same for the workspace that lists the picked folder', async () => {
    const result = await setup();
    await act(async () => expect(await result.current.navigation.openFolder()).toBeNull());
    expect(opener).toHaveBeenCalledWith('w2');
    expect(guard).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalledWith('workspace.open', expect.anything());
  });

  it.each([
    ['switchTo', (n: ReturnType<typeof useContextNavigation>) => n.switchTo('w2')],
    ['openFolder', async (n: ReturnType<typeof useContextNavigation>) => void (await n.openFolder())],
  ])('%s asks the disk again before touching the tabs, even with a fresh-looking list', async (_name, run) => {
    let listed: unknown = [{ ...broken, missingFolders: [] }];
    const answer = call.getMockImplementation() as (method: string) => Promise<unknown>;
    call.mockImplementation(async (method: string) => (method === 'workspace.list' ? listed : answer(method)));
    const result = await setup();
    listed = [broken];
    await act(() => run(result.current.navigation));
    expect(opener).toHaveBeenCalledWith('w2');
    expect(guard).not.toHaveBeenCalled();
  });
});
