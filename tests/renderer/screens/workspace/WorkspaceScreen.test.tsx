import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EditorView } from '@codemirror/view';
import { QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@mui/material';
import { queryClient } from '../../../../src/renderer/lib/query-client.js';
import * as ipc from '../../../../src/renderer/lib/ipc.js';
import { createAppTheme } from '../../../../src/renderer/theme.js';
import { resetEditorStateReporterForTests } from '../../../../src/renderer/lib/editor-state-reporter.js';
import { WorkspaceScreen } from '../../../../src/renderer/screens/workspace/WorkspaceScreen.js';
import { navigateWorkspaceHistory, resetWorkspaceHistoryForTests } from '../../../../src/renderer/lib/workspace-history-store.js';
import { PROFILE_COLORS } from '../../../../src/shared/account.js';
import { openManualTab, openSessionTab, resetBrowserTabsForTests } from '../../../../src/renderer/lib/browser-tabs-store.js';
import { toggleWorkspacePanel, type WorkspacePanelSide } from '../../../../src/renderer/lib/workspace-shell-store.js';
import { setShowHiddenFiles } from '../../../../src/renderer/lib/show-hidden-files-store.js';
import { mockApi } from '../../test-utils.js';
import { useEffect, useRef } from 'react';
import { startAppSkill } from '../../../../src/renderer/lib/app-skill-starter.js';
import { dispatchMenuCommand } from '../../../../src/renderer/lib/menu-commands.js';
import { DialogHost } from '../../../../src/renderer/components/DialogHost.js';
import { confirmDiscardUnsavedTabs, confirmQuit } from '../../../../src/renderer/lib/workspace-tabs-guard.js';
import { openWorkspaceManage } from '../../../../src/renderer/lib/workspace-area-store.js';
import { pushWorkspaceHistoryEntry } from '../../../../src/renderer/lib/workspace-history-store.js';
import { emitPartsRemoved, openPart as emitPartOpen } from '../../../../src/renderer/lib/part-links/index.js';

// A session opens as a Workbench canvas tab (SessionPanel), which opens a
// real xterm Terminal — same lightweight mocks as
// tests/renderer/screens/instructions/instructions-screen.test.tsx keep
// xterm's real browser-only Terminal (canvas, matchMedia) out of jsdom.
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    write = vi.fn();
    open = vi.fn();
    dispose = vi.fn();
    loadAddon = vi.fn();
    registerLinkProvider = vi.fn();
    onData = vi.fn(() => ({ dispose: vi.fn() }));
    attachCustomKeyEventHandler = vi.fn();
    focus = vi.fn();
    options = {};
    parser = { registerOscHandler: vi.fn(() => ({ dispose: vi.fn() })) };
  },
}));
vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit = vi.fn();
    proposeDimensions = vi.fn(() => ({ cols: 80, rows: 24 }));
  },
}));

// The drawing editor is Excalidraw; here only what the Workbench does around it matters.
const drawingMock = vi.hoisted(() => ({ result: true, saves: [] as string[], instances: 0 }));
vi.mock('../../../../src/renderer/components/workspace/drawing/DrawingTab.js', () => ({
  DrawingTab: ({ path, onDirtyChange, registerSave }: { path: string; onDirtyChange: (dirty: boolean) => void; registerSave?: (save: (() => Promise<boolean>) | null) => void }) => {
    const instance = useRef(++drawingMock.instances);
    const latest = useRef({ path, onDirtyChange });
    useEffect(() => {
      latest.current = { path, onDirtyChange };
    });
    useEffect(() => {
      registerSave?.(async () => {
        drawingMock.saves.push(latest.current.path);
        if (drawingMock.result) latest.current.onDirtyChange(false);
        return drawingMock.result;
      });
      return () => registerSave?.(null);
    }, [registerSave]);
    return (
      <div data-testid="drawing-mock" data-path={path} data-instance={instance.current}>
        <button data-testid="drawing-mock-dirty" onClick={() => onDirtyChange(true)} />
      </div>
    );
  },
}));

// Most tests exercise an open workspace, since that's where the file browser
// renders — see the "Início" describe block below for `workspace.getActive`
// answering `null` (no workspace open).
const projectWorkspace = { id: 'w1', name: 'Acme', rootPath: '/repos/acme', createdAt: '' };

/** `workspace.listDir` over a small tree: an `apps/` folder holding `a.md`. */
const appsTree = (params: unknown): unknown => {
  const path = (params as { path?: string } | undefined)?.path ?? '';
  if (path === '') return [{ name: 'apps', kind: 'dir' }];
  if (path === 'apps') return [{ name: 'a.md', kind: 'file' }];
  return [];
};

/** Waits for the workspace to settle (the Customizations list remounts per scope), then opens the Control Panel's "+" menu. */
const openNewMenu = async (user: ReturnType<typeof userEvent.setup>): Promise<void> => {
  await screen.findByTestId('workspace-files-panel');
  // The list remounts once the workspace's scope resolves, so a click that lands before then is lost — retry until the menu is open.
  await waitFor(async () => {
    await user.click(screen.getByTestId('control-panel-new'));
    // By test id: a role query walks the whole screen's accessibility tree and times out under a loaded suite.
    expect(screen.getByTestId('control-panel-new-skill')).toBeInTheDocument();
  }, { timeout: 15000 });
};

const renderScreen = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createAppTheme('light')}>
        <WorkspaceScreen />
        <DialogHost />
      </ThemeProvider>
    </QueryClientProvider>,
  );

// The panel toggles live in the TopNav now, outside this screen — they reach
// it through the shell store, exactly as the TopNav buttons do.
const togglePanel = (side: WorkspacePanelSide) => act(() => toggleWorkspacePanel(side));

// Every Workbench tab button except the pinned "Visão geral" one.
const OPEN_TAB_BUTTONS = /^workbench-tab-(?!close-|dirty-|overview$)/;

// Expands the "apps" folder and opens one of its files.
const openFolderFile = async (user: ReturnType<typeof userEvent.setup>, fileName: string) => {
  await user.click(await screen.findByText('apps'));
  await user.click(await screen.findByText(fileName));
};

// Shared by the "Unsaved changes guard" and "Workbench history" suites — both
// need a dirty file tab.
const openDirtyFileTab = async (user: ReturnType<typeof userEvent.setup>) => {
  (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
    if (method === 'workspace.getActive') return projectWorkspace;
    if (method === 'workspace.listDir') return appsTree(params);
    if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: 'hello' };
    if (method === 'workspace.writeFile') return undefined;
    return undefined;
  });
  renderScreen();
  await openFolderFile(user, 'a.md');
  await screen.findByText('hello');
  const editor = document.querySelector('[data-testid="body-editor"] .cm-content') as HTMLElement;
  editor.focus();
  // skipClick: user-event's default type() clicks the target first to
  // resolve a caret position, which needs real layout — jsdom has none,
  // so let the .focus() above stand in for it instead.
  await user.type(editor, 'x', { skipClick: true });
  await waitFor(() => expect(screen.getByTestId('workbench-tab-dirty-file:apps/a.md')).toBeInTheDocument());
};

beforeEach(() => {
  queryClient.clear();
  vi.restoreAllMocks();
  resetWorkspaceHistoryForTests();
  resetBrowserTabsForTests();
  mockApi();
  vi.spyOn(ipc, 'callIpc').mockImplementation(async (method: string) => {
    if (method === 'workspace.getActive') return projectWorkspace;
    if (method === 'workspace.listDir') return [];
    if (method === 'session.list') return [];
    if (method === 'browser.list') return [];
    return undefined;
  });
});

describe('WorkspaceScreen', () => {
  describe('Visão geral tab', () => {
    it('is pinned icon-only at index 0, active on entering a context, with no close control', async () => {
      renderScreen();
      const tab = await screen.findByTestId('workbench-tab-overview');
      expect(screen.getAllByTestId(/^workbench-tab-(?!close-|dirty-)/)[0]).toBe(tab);
      expect(tab).toHaveAttribute('aria-pressed', 'true');
      expect(tab).not.toHaveTextContent('Visão geral');
      expect(tab).toHaveAccessibleName('Visão geral');
      expect(screen.queryByTestId('workbench-tab-close-overview')).not.toBeInTheDocument();
      expect(await screen.findByTestId('workspace-overview')).toBeInTheDocument();
    });

    it('renders the Início cards at Início', async () => {
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return null;
        if (method === 'workspace.list') return [];
        return undefined;
      });
      renderScreen();
      expect(await screen.findByTestId('home-overview')).toBeInTheDocument();
    });

    it('becomes active again when the last other tab closes', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return appsTree(params);
        if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: 'hi' };
        return undefined;
      });
      renderScreen();
      await openFolderFile(user, 'a.md');
      expect(await screen.findByTestId('workbench-tab-file:apps/a.md')).toHaveAttribute('aria-pressed', 'true');
      await user.click(screen.getByTestId('workbench-tab-close-file:apps/a.md'));
      expect(screen.getByTestId('workbench-tab-overview')).toHaveAttribute('aria-pressed', 'true');
    });

    it('survives a reset of every tab (a context switch) and is the one left active', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return appsTree(params);
        if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: 'hi' };
        return undefined;
      });
      renderScreen();
      await openFolderFile(user, 'a.md');
      await screen.findByTestId('workbench-tab-file:apps/a.md');
      await act(async () => {
        await expect(confirmDiscardUnsavedTabs()).resolves.toBe(true);
      });
      await waitFor(() => expect(screen.queryByTestId('workbench-tab-file:apps/a.md')).not.toBeInTheDocument());
      expect(screen.getByTestId('workbench-tab-overview')).toHaveAttribute('aria-pressed', 'true');
    });

    it('⌘0 activates it', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return appsTree(params);
        if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: 'hi' };
        return undefined;
      });
      renderScreen();
      await openFolderFile(user, 'a.md');
      expect(await screen.findByTestId('workbench-tab-file:apps/a.md')).toHaveAttribute('aria-pressed', 'true');
      fireEvent.keyDown(window, { key: '0', metaKey: true });
      expect(screen.getByTestId('workbench-tab-overview')).toHaveAttribute('aria-pressed', 'true');
    });

    it('"Ver alterações" opens the Git view of the Explorer', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'git.status') {
          return { isRepo: true, head: { name: 'main', oid: 'abc', ahead: 0, behind: 0 }, state: 'clean', files: [], truncated: false };
        }
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('overview-show-git'));
      expect(await screen.findByTestId('git-head')).toHaveTextContent('main');
      expect(screen.getByTestId('explorer-view-git')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByTestId('folder-tree')).not.toBeInTheDocument();
    });
  });

  it('opening a session on the workspace root calls session.spawn with a workspace anchor, opening its Workbench tab', async () => {
    const user = userEvent.setup();
    (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
      if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
      if (method === 'session.list') return [];
      if (method === 'session.spawn') {
        return { sessionId: 'sess-w1', anchor: { kind: 'workspace', workspaceId: 'w1' }, cwd: '/repos/acme', label: 'Acme', status: 'running', outputBuffer: '' };
      }
      return undefined;
    });
    renderScreen();
    await user.click(await screen.findByTestId('workspace-sessions-new'));
    await waitFor(() =>
      expect(ipc.callIpc).toHaveBeenCalledWith('session.spawn', { anchor: { kind: 'workspace', workspaceId: 'w1' }, harness: 'claude' }),
    );
    expect(await screen.findByTestId('workbench-tab-session:sess-w1')).toBeInTheDocument();
    expect(await screen.findByTestId('session-panel')).toBeInTheDocument();
  });

  it('names a workspace session tab after the CLI title once the transcript has one, like its row', async () => {
    const user = userEvent.setup();
    const live = {
      sessionId: 'sess-w1', conversationId: 'conv-w1', anchor: { kind: 'workspace', workspaceId: 'w1' }, scopeId: 'w1',
      cwd: '/repos/acme', label: 'Acme 1', status: 'running', outputBuffer: '', browserEnabled: false,
    };
    let titled = false;
    (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'workspace.listDir') return [];
      if (method === 'session.list') return [live];
      if (method === 'session.spawn' || method === 'session.status') return live;
      if (method === 'sessionHistory.list') {
        return {
          entries: titled ? [{ conversationId: 'conv-w1', harness: 'claude', title: 'Fix the login bug', cwd: '/repos/acme', model: null, costUsd: 0, costSource: 'estimated', inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0, startedAt: '2026-11-14T10:00:00Z', endedAt: '2026-11-14T10:01:00Z', durationMs: 1 }] : [],
          nextCursor: null,
          total: titled ? 1 : 0,
        };
      }
      return undefined;
    });
    renderScreen();
    await user.click(await screen.findByTestId('workspace-sessions-new'));
    const tab = await screen.findByTestId('workbench-tab-session:sess-w1');
    expect(tab).toHaveTextContent('Acme 1');

    titled = true;
    await act(async () => {
      await queryClient.invalidateQueries({ queryKey: ['session-history'] });
    });

    await waitFor(() => expect(screen.getByTestId('workbench-tab-session:sess-w1')).toHaveTextContent('Fix the login bug'));
  });

  describe('external session tabs', () => {
    const ext = {
      id: 'ext1', harness: 'claude', cwd: '/repos/acme', label: 'acme', title: 'Fix CartService rounding', closed: false,
      precision: 'measured', lastEventAt: 1, activity: 'idle', activitySince: 1, terminal: 'iTerm2',
    };
    const adopted = {
      sessionId: 'sess-adopted', conversationId: 'ext1', anchor: { kind: 'workspace', workspaceId: 'w1' }, scopeId: 'w1',
      cwd: '/repos/acme', label: 'Fix CartService rounding', status: 'running', outputBuffer: '', browserEnabled: false,
    };
    const routeExternal = (): void => {
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') return [];
        if (method === 'externalSession.state') return { consent: 'exact', hooksInstalled: {}, sessions: [ext] };
        if (method === 'externalSession.tail') return JSON.stringify({ type: 'user', message: { content: 'Does the 100% coupon work?' } });
        if (method === 'externalSession.assume') return adopted;
        if (method === 'session.status') return adopted;
        return undefined;
      });
    };

    it('opens a read-only tab with no input, and "Assumir" turns that same tab into the live session', async () => {
      const user = userEvent.setup();
      routeExternal();
      renderScreen();

      await user.click(await screen.findByTestId('tree-external-session-ext1'));

      const tab = await screen.findByTestId('workbench-tab-external:ext1');
      expect(tab).toHaveAttribute('aria-pressed', 'true');
      expect(tab).toHaveTextContent('Fix CartService rounding');
      expect(await screen.findByText('Does the 100% coupon work?')).toBeInTheDocument();
      expect(within(screen.getByTestId('external-session-panel')).queryByRole('textbox')).toBeNull();

      const assume = screen.getByTestId('external-session-assume');
      await waitFor(() => expect(assume).toBeEnabled());
      await user.click(assume);

      expect(await screen.findByTestId('workbench-tab-session:sess-adopted')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByTestId('workbench-tab-external:ext1')).not.toBeInTheDocument();
      expect(screen.queryByTestId('external-session-panel')).not.toBeInTheDocument();
    });

    it('closing the tab leaves the external session untouched', async () => {
      const user = userEvent.setup();
      routeExternal();
      renderScreen();
      await user.click(await screen.findByTestId('tree-external-session-ext1'));
      await screen.findByTestId('workbench-tab-external:ext1');

      await user.click(screen.getByTestId('workbench-tab-close-external:ext1'));

      expect(screen.queryByTestId('workbench-tab-external:ext1')).not.toBeInTheDocument();
      expect(screen.getByTestId('tree-external-session-ext1')).toBeInTheDocument();
      expect(ipc.callIpc).not.toHaveBeenCalledWith('externalSession.assume', expect.anything());
    });
  });

  describe('browser tabs', () => {
    it('a session’s browser tab opens as a sibling Workbench tab rendering BrowserPane', async () => {
      const user = userEvent.setup();
      const session = {
        sessionId: 'sess-1', anchor: { kind: 'workspace', workspaceId: 'w1' }, cwd: '/repos/acme',
        label: 'Acme', status: 'running', outputBuffer: '', browserEnabled: false,
      };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') return [];
        if (method === 'session.spawn' || method === 'session.status') return session;
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('workspace-sessions-new'));
      await screen.findByTestId('workbench-tab-session:sess-1');

      act(() => openSessionTab('sess-1'));

      expect(await screen.findByTestId('workbench-tab-browser:sess-1')).toBeInTheDocument();
      // Two sibling tabs now — the terminal is not replaced or hidden by the browser.
      expect(screen.getByTestId('workbench-tab-session:sess-1')).toBeInTheDocument();
      expect(await screen.findByTestId('browser-pane')).toBeInTheDocument();
    });

    it('closing a session’s browser Workbench tab calls browser.disable, not browser.closeTab, and leaves the session tab alone', async () => {
      const user = userEvent.setup();
      const session = {
        sessionId: 'sess-1', anchor: { kind: 'workspace', workspaceId: 'w1' }, cwd: '/repos/acme',
        label: 'Acme', status: 'running', outputBuffer: '', browserEnabled: false,
      };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') return [];
        if (method === 'session.spawn' || method === 'session.status') return session;
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('workspace-sessions-new'));
      await screen.findByTestId('workbench-tab-session:sess-1');
      act(() => openSessionTab('sess-1'));
      await screen.findByTestId('workbench-tab-browser:sess-1');

      await user.click(await screen.findByTestId('workbench-tab-close-browser:sess-1'));

      await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('browser.disable', { sessionId: 'sess-1' }));
      expect(ipc.callIpc).not.toHaveBeenCalledWith('browser.closeTab', expect.anything());
      expect(screen.queryByTestId('workbench-tab-browser:sess-1')).toBeNull();
      expect(screen.getByTestId('workbench-tab-session:sess-1')).toBeInTheDocument();
    });

    it('a manually opened tab (TopNav button, or a redirected external link) shows up as a Workbench tab and closes via browser.closeTab', async () => {
      const user = userEvent.setup();
      renderScreen();
      await screen.findByTestId('workspace-screen');
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'browser.openTab') return { tabId: 'tab-1' };
        return undefined;
      });

      await act(async () => {
        await openManualTab('https://example.com');
      });

      expect(await screen.findByTestId('workbench-tab-browser:tab-1')).toBeInTheDocument();
      expect(await screen.findByTestId('browser-pane')).toBeInTheDocument();

      await user.click(await screen.findByTestId('workbench-tab-close-browser:tab-1'));

      await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('browser.closeTab', { tabId: 'tab-1' }));
      expect(screen.queryByTestId('workbench-tab-browser:tab-1')).toBeNull();
    });
  });

  describe('browser tab profile dot', () => {
    it('colours the Workbench tab dot by the tab profile', async () => {
      renderScreen();
      await screen.findByTestId('workspace-screen');
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'browser.openTab') return { tabId: 'tab-1', profileId: 'work' };
        if (method === 'profile.list') return { profiles: [{ id: 'default', name: 'Padrão' }, { id: 'work', name: 'Trabalho' }], newTabProfileId: 'default' };
        return undefined;
      });

      await act(async () => {
        await openManualTab('https://example.com', 'work');
      });

      const tab = await screen.findByTestId('workbench-tab-browser:tab-1');
      await waitFor(() => {
        const dot = Array.from(tab.querySelectorAll<HTMLElement>('[aria-hidden="true"]')).find((el) => el.tagName === 'DIV' || el.tagName === 'SPAN');
        expect(dot).toHaveStyle({ backgroundColor: PROFILE_COLORS[1] as string });
      });
    });

    it('a tab on Padrão gets the first palette colour', async () => {
      renderScreen();
      await screen.findByTestId('workspace-screen');
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'browser.openTab') return { tabId: 'tab-2', profileId: 'default' };
        if (method === 'profile.list') return { profiles: [{ id: 'default', name: 'Padrão' }], newTabProfileId: 'default' };
        return undefined;
      });
      await act(async () => {
        await openManualTab('https://example.com');
      });
      const tab = await screen.findByTestId('workbench-tab-browser:tab-2');
      await waitFor(() => {
        const dot = Array.from(tab.querySelectorAll<HTMLElement>('[aria-hidden="true"]')).find((el) => el.tagName === 'DIV' || el.tagName === 'SPAN');
        expect(dot).toHaveStyle({ backgroundColor: PROFILE_COLORS[0] as string });
      });
    });
  });

  it('a double ✦ Commit starts one session, with the skill invoked and no tab', async () => {
    const session = {
      sessionId: 's-commit', harness: 'claude', conversationId: 'c', anchor: { kind: 'workspace', workspaceId: 'w1' },
      cwd: '/repos/acme', label: 'Commit', status: 'running', outputBuffer: '', browserEnabled: false,
    };
    (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'session.spawn' || method === 'session.status') return session;
      if (method === 'session.list' || method === 'workspace.listDir' || method === 'browser.list') return [];
      return undefined;
    });
    renderScreen();
    await screen.findByTestId('workspace-files-panel');
    await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('workspace.listDir', expect.anything()));

    act(() => {
      startAppSkill({ name: 'commit' });
      startAppSkill({ name: 'commit' });
    });

    await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('session.spawn', expect.anything()));
    await act(() => Promise.resolve());
    expect(screen.queryByTestId('workbench-tab-session:s-commit')).not.toBeInTheDocument();
    const spawns = (ipc.callIpc as ReturnType<typeof vi.fn>).mock.calls.filter(([method]) => method === 'session.spawn');
    expect(spawns).toEqual([['session.spawn', { anchor: { kind: 'workspace', workspaceId: 'w1' }, harness: 'claude', skill: { name: 'commit', background: true } }]]);
  });

  it('✦ on an instruction level passes that file to the skill', async () => {
    (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'part.mainPath') return { absolutePath: '/h/.air-ide/instructions/instructions.md' };
      if (method === 'session.list' || method === 'workspace.listDir' || method === 'browser.list') return [];
      return undefined;
    });
    renderScreen();
    await screen.findByTestId('workspace-files-panel');
    await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('workspace.listDir', expect.anything()));

    act(() => startAppSkill({ name: 'instructions', level: { scope: 'personal' } }));

    await waitFor(() =>
      expect(ipc.callIpc).toHaveBeenCalledWith('session.spawn', {
        anchor: { kind: 'personal' },
        harness: 'claude',
        skill: { name: 'instructions', args: '/h/.air-ide/instructions/instructions.md' },
      }),
    );
  });

  describe('"Nova sessão" context menu', () => {
    it('on the workspace INSTRUCTIONS row: resolves its path, spawns a workspace-anchored session, and writes the draft once ready (non-empty outputBuffer)', async () => {
      const user = userEvent.setup();
      const workspaceInstruction = {
        urn: 'urn:instruction:w1', kind: 'instruction', name: 'w1', description: '',
        scopes: ['workspace'], scopeId: 'w1',
        metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
        source: { kind: 'workspace' }, content: '',
      };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') return [];
        if (method === 'instruction.list') return [workspaceInstruction];
        if (method === 'instruction.resolvePath') return { absolutePath: '/repos/acme/.air-ide/instructions/project/w1/INSTRUCTION.md' };
        if (method === 'session.spawn') {
          return {
            sessionId: 'sess-new-action', anchor: { kind: 'workspace', workspaceId: 'w1' },
            cwd: '/repos/acme', label: 'Acme', status: 'running', outputBuffer: 'Welcome to claude\n',
          };
        }
        return undefined;
      });
      renderScreen();
      const row = await screen.findByTestId(`workspace-instruction-row-${workspaceInstruction.name}`);
      fireEvent.contextMenu(row);
      const item = await screen.findByTestId('row-context-menu-new-action');
      await user.click(item);

      await waitFor(() =>
        expect(ipc.callIpc).toHaveBeenCalledWith('session.spawn', { anchor: { kind: 'workspace', workspaceId: 'w1' } }),
      );
      expect(await screen.findByTestId('workbench-tab-session:sess-new-action')).toBeInTheDocument();
      await waitFor(() =>
        expect(ipc.callIpc).toHaveBeenCalledWith('session.write', {
          sessionId: 'sess-new-action',
          data: '@/repos/acme/.air-ide/instructions/project/w1/INSTRUCTION.md — describe the new action you want to create based on this',
        }),
      );
    });

    it('on a workspace-scoped Skill row: anchors the session to the skill\'s own workspace', async () => {
      const user = userEvent.setup();
      const workspaceSkill = {
        urn: 'urn:skill:helper', kind: 'skill', name: 'helper', description: '',
        scopes: ['workspace'], scopeId: 'w1',
        metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
        source: { kind: 'workspace' }, content: '',
      };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') return [];
        if (method === 'skill.list') return [workspaceSkill];
        if (method === 'skill.resolvePath') return { absolutePath: '/repos/acme/.air-ide/skills/helper/SKILL.md' };
        if (method === 'session.spawn') {
          return {
            sessionId: 'sess-skill', anchor: { kind: 'workspace', workspaceId: 'w1' },
            cwd: '/repos/acme', label: 'Acme', status: 'running', outputBuffer: 'ready\n',
          };
        }
        return undefined;
      });
      renderScreen();
      const row = await screen.findByTestId('tree-row-local::urn:skill:helper');
      fireEvent.contextMenu(row);
      const item = await screen.findByTestId('row-context-menu-new-action');
      await user.click(item);

      await waitFor(() =>
        expect(ipc.callIpc).toHaveBeenCalledWith('session.spawn', { anchor: { kind: 'workspace', workspaceId: 'w1' }, harness: 'claude' }),
      );
      await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('session.write', { sessionId: 'sess-skill', data: '/helper ' }));
    });

    it('on a file row: uses its workspace-relative path directly (no resolvePath round trip) and defers the write until the session emits its first output', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return appsTree(params);
        if (method === 'session.list') return [];
        if (method === 'session.spawn') {
          return {
            sessionId: 'sess-file', anchor: { kind: 'workspace', workspaceId: 'w1' },
            cwd: '/repos/acme', label: 'Acme', status: 'running', outputBuffer: '',
          };
        }
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByText('apps'));
      const row = await screen.findByText('a.md');
      fireEvent.contextMenu(row);
      const item = await screen.findByTestId('row-context-menu-new-action');
      await user.click(item);

      await waitFor(() =>
        expect(ipc.callIpc).toHaveBeenCalledWith('session.spawn', { anchor: { kind: 'workspace', workspaceId: 'w1' } }),
      );
      expect(ipc.callIpc).not.toHaveBeenCalledWith('workspace.resolvePath', expect.anything());
      // Nothing written yet — outputBuffer was empty, so it's waiting on the session's first live output.
      expect(ipc.callIpc).not.toHaveBeenCalledWith('session.write', expect.anything());

      // SessionPanel itself also subscribes to onOutput once it mounts for
      // this tab — with no guaranteed ordering against our own subscription
      // — so fire every listener registered for this sessionId rather than
      // assuming which one is "ours".
      const onOutputCalls = (window.api.session.onOutput as Mock).mock.calls as [string, (chunk: string) => void][];
      const listenersForSession = onOutputCalls.filter(([id]) => id === 'sess-file').map(([, listener]) => listener);
      expect(listenersForSession.length).toBeGreaterThan(0);
      listenersForSession.forEach((listener) => listener('$ '));

      await waitFor(() =>
        expect(ipc.callIpc).toHaveBeenCalledWith('session.write', {
          sessionId: 'sess-file',
          data: '@apps/a.md — describe the new action you want to create based on this',
        }),
      );
    });
  });

  it('"Abrir como workspace" on a folder opens it via workspace.open and discards the open tabs', async () => {
    const user = userEvent.setup();
    (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'workspace.listDir') return appsTree(params);
      if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: 'hi' };
      if (method === 'workspace.resolvePath') return { absolutePath: '/repos/acme/apps' };
      if (method === 'workspace.open') return { id: 'w2', name: 'apps', rootPath: '/repos/acme/apps', createdAt: '' };
      return undefined;
    });
    renderScreen();
    await openFolderFile(user, 'a.md');
    fireEvent.contextMenu(await screen.findByText('apps'));
    await user.click(await screen.findByTestId('row-context-menu-open-as-workspace'));
    await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('workspace.open', { path: '/repos/acme/apps' }));
    expect(screen.queryByTestId('workbench-tab-file:apps/a.md')).not.toBeInTheDocument();
    expect(await screen.findByTestId('toast')).toHaveTextContent('Workspace aberto: apps');
  });

  it('shows an error toast when "Abrir como workspace" fails', async () => {
    const user = userEvent.setup();
    (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'workspace.listDir') return appsTree(params);
      if (method === 'workspace.resolvePath') return { absolutePath: '/repos/acme/apps' };
      if (method === 'workspace.open') throw new Error('boom');
      return undefined;
    });
    renderScreen();
    fireEvent.contextMenu(await screen.findByText('apps'));
    await user.click(await screen.findByTestId('row-context-menu-open-as-workspace'));
    expect(await screen.findByTestId('toast')).toHaveTextContent('boom');
  });

  it('reaching Home via the external "Início" nav (switcher, ⌘K) clears the open tabs through the registered guard', async () => {
    const user = userEvent.setup();
    (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'workspace.listDir') return appsTree(params);
      if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: 'hi' };
      return undefined;
    });
    renderScreen();
    await openFolderFile(user, 'a.md');
    expect(await screen.findByTestId('workbench-tab-file:apps/a.md')).toBeInTheDocument();

    // `useAreaNavigation`'s "Início" branch (AppShell/CommandPalette) reaches
    // this screen only through the registered guard, then goes home on its own.
    await expect(confirmDiscardUnsavedTabs()).resolves.toBe(true);
    await waitFor(() => expect(screen.queryByTestId('workbench-tab-file:apps/a.md')).not.toBeInTheDocument());
  });

  describe('Instruction group (right panel)', () => {
    it('with no workspace instruction yet, "+" opens a new instruction editor', async () => {
      const user = userEvent.setup();
      renderScreen();
      await openNewMenu(user);
      await user.click(await screen.findByTestId('control-panel-new-instruction'));
      expect(await screen.findByTestId('editor-panel')).toBeInTheDocument();
    });

    it('lists the workspace instructions by name; Excluir hides it and deletes after the undo window, with no confirm dialog', async () => {
      const user = userEvent.setup();
      const confirmSpy = vi.spyOn(window, 'confirm');
      const workspaceInstruction = {
        urn: 'urn:instruction:acme', kind: 'instruction' as const, name: 'acme',
        description: '', scopes: ['workspace' as const], scopeId: 'w1',
        metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
        source: { kind: 'workspace' as const }, content: '# Instructions\n',
      };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'instruction.list') return [workspaceInstruction];
        if (method === 'instruction.delete') return { ok: true };
        return undefined;
      });
      renderScreen();
      expect(await screen.findByTestId('workspace-instruction-row-acme')).toHaveTextContent('workspace.md');
      fireEvent.contextMenu(screen.getByTestId('workspace-instruction-row-acme'));
      await user.click(await screen.findByTestId('row-context-menu-delete'));
      expect(confirmSpy).not.toHaveBeenCalled();
      await waitFor(() => expect(screen.queryByTestId('workspace-instruction-row-acme')).not.toBeInTheDocument());
      expect(ipc.callIpc).not.toHaveBeenCalledWith('instruction.delete', expect.anything());
      await waitFor(
        () => expect(ipc.callIpc).toHaveBeenCalledWith('instruction.delete', { name: 'acme', removeSymlinks: true }),
        { timeout: 8000 },
      );
      confirmSpy.mockRestore();
    });

    it('is no longer a row in the left file tree', async () => {
      renderScreen();
      await screen.findByTestId('folder-tree');
      expect(within(screen.getByTestId('workspace-files-panel')).queryByText('INSTRUCTIONS')).not.toBeInTheDocument();
    });
  });

  describe('folder tree', () => {
    it('offers "Abrir como workspace" in a folder\'s context menu and no Project shortcuts at all', async () => {
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return appsTree(params);
        return undefined;
      });
      renderScreen();
      fireEvent.contextMenu(await screen.findByText('apps'));
      expect(await screen.findByTestId('row-context-menu-open-as-workspace')).toBeInTheDocument();
      expect(screen.queryByTestId('tree-node-open-project-apps')).not.toBeInTheDocument();
      expect(screen.queryByTestId('tree-node-use-as-project-apps')).not.toBeInTheDocument();
      expect(screen.queryByTestId('tree-node-instructions-apps')).not.toBeInTheDocument();
    });

    it('expands any folder and opens its files through the workspace\'s own IPC calls', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return appsTree(params);
        if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: 'hello' };
        return undefined;
      });
      renderScreen();
      await openFolderFile(user, 'a.md');
      await screen.findByText('hello');
      expect(ipc.callIpc).toHaveBeenCalledWith('workspace.listDir', { path: 'apps', showHidden: false });
      expect(ipc.callIpc).toHaveBeenCalledWith('workspace.readFile', { path: 'apps/a.md' });
    });
  });

  describe('hidden files toggle', () => {
    afterEach(() => setShowHiddenFiles(false));

    it('re-lists the root with showHidden: true once the toggle is on', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return appsTree(params);
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('workspace-toggle-hidden-files'));
      await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('workspace.listDir', { path: '', showHidden: true }));
      expect(screen.getByTestId('workspace-toggle-hidden-files')).toHaveAttribute('aria-pressed', 'true');
    });
  });

  describe('Terminals', () => {
    const shell = { terminalId: 't1', workspaceId: 'w1', kind: 'shell', name: 'zsh', relCwd: '', status: 'running', exitCode: null, generation: 0 };
    const launchConfig = { name: 'Run server', type: 'node', request: 'launch', program: 'server.js', args: [], supported: true };

    function mockIpc(extra: Record<string, unknown> = {}): void {
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'launchConfig.list') return { workspaceId: 'w1', configs: [launchConfig] };
        if (method === 'terminal.list') return [];
        if (method === 'terminal.status') return { ...shell, outputBuffer: '' };
        return method in extra ? extra[method] : undefined;
      });
    }

    it('shows the Terminais section in its own view, and no Launch group inside the tree', async () => {
      const user = userEvent.setup();
      mockIpc();
      renderScreen();
      expect(screen.queryByTestId('terminals-section')).not.toBeInTheDocument();
      await user.click(await screen.findByTestId('explorer-view-terminals'));
      expect(await screen.findByTestId('terminals-section')).toBeInTheDocument();
      expect(screen.queryByTestId('tree-group-launch-configs-Acme')).not.toBeInTheDocument();
    });

    it('the + menu opens a shell at the root in a Workbench tab', async () => {
      const user = userEvent.setup();
      mockIpc({ 'terminal.create': shell });
      renderScreen();
      await user.click(await screen.findByTestId('explorer-view-terminals'));
      await user.click(await screen.findByTestId('terminals-new-menu'));
      await user.click(await screen.findByTestId('terminals-menu-root'));
      expect(await screen.findByTestId('workbench-tab-terminal:t1')).toBeInTheDocument();
      expect(ipc.callIpc).toHaveBeenCalledWith('terminal.create', {});
    });

    it('opens the launch picker from the + menu and runs a config as a terminal tab', async () => {
      const user = userEvent.setup();
      mockIpc({ 'launchConfig.run': { ...shell, kind: 'launch', name: 'Run server' } });
      renderScreen();
      await user.click(await screen.findByTestId('explorer-view-terminals'));
      await user.click(await screen.findByTestId('terminals-new-menu'));
      await user.click(await screen.findByTestId('terminals-menu-open-launch-picker'));
      expect(await screen.findByTestId('launch-picker')).toBeInTheDocument();
      await user.click(await screen.findByTestId('launch-picker-row-root-Run server'));
      expect(await screen.findByTestId('workbench-tab-terminal:t1')).toBeInTheDocument();
      expect(ipc.callIpc).toHaveBeenCalledWith('launchConfig.run', { configName: 'Run server' });
    });

    it('multi-folder: "Editar launch.json" opens the file of the highlighted row folder', async () => {
      const user = userEvent.setup();
      const multi = { ...projectWorkspace, extraFolders: ['/repos/api'] };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return multi;
        if (method === 'workspace.listDir') return [];
        if (method === 'launchConfig.list') return { workspaceId: 'w1', configs: [launchConfig] };
        if (method === 'terminal.list') return [];
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('explorer-view-terminals'));
      await user.click(await screen.findByTestId('terminals-new-menu'));
      await user.click(await screen.findByTestId('terminals-menu-open-launch-picker'));
      await user.type(await screen.findByTestId('launch-picker-search'), 'api');
      await screen.findByTestId('launch-picker-row-api-Run server');
      await user.click(screen.getByTestId('launch-picker-edit'));
      expect(await screen.findByTestId('workbench-tab-file:api/.vscode/launch.json')).toBeInTheDocument();
    });

    it('single-folder: "Editar launch.json" keeps the bare .vscode path', async () => {
      const user = userEvent.setup();
      mockIpc();
      renderScreen();
      await user.click(await screen.findByTestId('explorer-view-terminals'));
      await user.click(await screen.findByTestId('terminals-new-menu'));
      await user.click(await screen.findByTestId('terminals-menu-edit-launch'));
      expect(await screen.findByTestId('workbench-tab-file:.vscode/launch.json')).toBeInTheDocument();
    });

    it('closing the tab does not stop the terminal — the row stays, marked "sem aba"', async () => {
      const user = userEvent.setup();
      mockIpc({ 'terminal.create': shell });
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'launchConfig.list') return null;
        if (method === 'terminal.create') return shell;
        if (method === 'terminal.list') return [shell];
        if (method === 'terminal.status') return { ...shell, outputBuffer: '' };
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('explorer-view-terminals'));
      await user.click(await screen.findByTestId('terminals-new-menu'));
      await user.click(await screen.findByTestId('terminals-menu-root'));
      await user.click(await screen.findByTestId('workbench-tab-close-terminal:t1'));
      expect(screen.queryByTestId('workbench-tab-terminal:t1')).not.toBeInTheDocument();
      expect(ipc.callIpc).not.toHaveBeenCalledWith('terminal.kill', expect.anything());
      expect(await screen.findByTestId('terminal-row-t1')).toHaveTextContent('sem aba');
    });

    it('asks before leaving the workspace while a terminal runs, and not when all have exited', async () => {
      const answerList = (list: unknown[]): void => {
        (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
          if (method === 'workspace.getActive') return projectWorkspace;
          if (method === 'workspace.listDir') return [];
          if (method === 'terminal.list') return list;
          return undefined;
        });
      };
      answerList([shell]);
      const view = renderScreen();
      await userEvent.click(await screen.findByTestId('explorer-view-terminals'));
      await screen.findByTestId('terminal-row-t1');

      const declined = confirmDiscardUnsavedTabs();
      expect(await screen.findByTestId('confirm-dialog')).toHaveTextContent('1 terminal(is) em execução');
      await userEvent.click(screen.getByTestId('confirm-cancel-btn'));
      await expect(declined).resolves.toBe(false);

      const accepted = confirmDiscardUnsavedTabs();
      await userEvent.click(await screen.findByTestId('confirm-ok-btn'));
      await expect(accepted).resolves.toBe(true);

      view.unmount();
      queryClient.clear();
      answerList([{ ...shell, status: 'exited', exitCode: 0 }]);
      renderScreen();
      await userEvent.click(await screen.findByTestId('explorer-view-terminals'));
      await screen.findByTestId('terminal-exit-t1');
      await expect(confirmDiscardUnsavedTabs()).resolves.toBe(true);
      expect(screen.queryByTestId('confirm-dialog')).not.toBeInTheDocument();
    });

    it('"Abrir terminal aqui" on a folder row opens a shell in that folder', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [{ name: 'console', kind: 'dir' }];
        if (method === 'launchConfig.list') return null;
        if (method === 'terminal.list') return [];
        if (method === 'terminal.create') return { ...shell, relCwd: 'console' };
        if (method === 'terminal.status') return { ...shell, relCwd: 'console', outputBuffer: '' };
        return undefined;
      });
      renderScreen();
      fireEvent.contextMenu(await screen.findByText('console'));
      await user.click(await screen.findByText('Abrir terminal aqui'));
      expect(ipc.callIpc).toHaveBeenCalledWith('terminal.create', { relCwd: 'console' });
      expect(await screen.findByTestId('workbench-tab-terminal:t1')).toBeInTheDocument();
    });
  });

  it('never shows a Control Panel scope chip — a workspace is a single folder', async () => {
    renderScreen();
    await screen.findByTestId('workspace-customizations');
    expect(screen.queryByTestId('control-panel-scope-chip')).not.toBeInTheDocument();
  });

  describe('Início (no workspace open)', () => {
    it('shows the navigation menu on the left and the Personal Instruction on the right, never a file tree', async () => {
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return null;
        return undefined;
      });
      renderScreen();
      const workspacesList = await screen.findByTestId('workspaces-list');
      // The app's destinations live in the rail, not in the list body.
      expect(screen.getByTestId('explorer-rail')).toContainElement(await screen.findByTestId('explorer-area-diagnostico'));
      expect(workspacesList).not.toContainElement(screen.getByTestId('explorer-area-diagnostico'));
      expect(workspacesList).not.toContainElement(screen.getByTestId('personal-instruction-row'));
      expect(screen.getByTestId('workspace-customizations')).toContainElement(screen.getByTestId('personal-instruction-row'));
      expect(screen.queryByTestId('folder-tree')).not.toBeInTheDocument();
    });

    it('the rail’s Workspaces item shows the list without opening a tab', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return null;
        if (method === 'workspace.list') return [];
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('explorer-view-notes'));
      await user.click(screen.getByTestId('explorer-area-workspaces'));
      expect(await screen.findByTestId('workspaces-list')).toBeInTheDocument();
      expect(screen.getByTestId('explorer-area-workspaces')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryAllByTestId(OPEN_TAB_BUTTONS)).toHaveLength(0);
    });

    it('has no scope title on the right panel, and lists every running session but only its own closed ones', async () => {
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return null;
        if (method === 'session.list') {
          return [
            { sessionId: 'personal', conversationId: 'c1', anchor: { kind: 'personal' }, cwd: '/home/u', label: 'Início', status: 'running', browserEnabled: false },
            { sessionId: 'workspace:w9', conversationId: 'c2', anchor: { kind: 'workspace', workspaceId: 'w9' }, cwd: '/repos/x', label: 'X', status: 'running', browserEnabled: false },
          ];
        }
        return undefined;
      });
      renderScreen();
      expect(await screen.findByTestId('tree-session-personal')).toBeInTheDocument();
      expect(await screen.findByTestId('tree-session-workspace:w9')).toBeInTheDocument();
      await waitFor(() =>
        expect(ipc.callIpc).toHaveBeenCalledWith('sessionHistory.list', expect.objectContaining({ scope: { kind: 'personal' } })),
      );
    });

    it('lists the recent workspaces in the menu', async () => {
      const acmeWorkspace = { id: 'w1', name: 'Acme', rootPath: '/repos/acme', createdAt: '' };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return null;
        if (method === 'workspace.list') return [acmeWorkspace];
        return undefined;
      });
      renderScreen();
      expect(await screen.findByTestId('workspace-list-row-w1')).toHaveTextContent('Acme');
    });

    it('switching workspaces from the menu refreshes the screen in place, with no extra navigation needed', async () => {
      const user = userEvent.setup();
      const acmeWorkspace = { id: 'w1', name: 'Acme', rootPath: '/repos/acme', createdAt: '' };
      let active: typeof acmeWorkspace | null = null;
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return active;
        if (method === 'workspace.list') return [acmeWorkspace];
        if (method === 'workspace.listDir') return [];
        if (method === 'workspace.switchTo') {
          active = (params as { id: string }).id === 'w1' ? acmeWorkspace : null;
          return active;
        }
        return undefined;
      });
      renderScreen();
      await screen.findByTestId('workspace-list-row-w1');
      await user.click(screen.getByTestId('workspace-list-row-w1'));
      // The screen re-renders in place for the newly opened workspace — its
      // file tree and overview show up and the Início-only list is gone.
      expect(await screen.findByTestId('workspace-overview')).toBeInTheDocument();
      expect(await screen.findByTestId('folder-tree')).toBeInTheDocument();
      expect(screen.queryByTestId('workspaces-list')).not.toBeInTheDocument();
    });

    it('shows the Personal Instruction row, empty, and opens the editor on click', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return null;
        if (method === 'workspace.list') return [];
        if (method === 'instruction.list') return [];
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('personal-instruction-row'));
      expect(await screen.findByTestId('editor-panel')).toBeInTheDocument();
    });

    it('shows the workspace list in its own toggleable Files panel, matching the open-workspace treatment', async () => {
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return null;
        if (method === 'workspace.list') return [];
        return undefined;
      });
      renderScreen();
      const panel = await screen.findByTestId('workspace-files-panel');
      expect(panel).toContainElement(await screen.findByTestId('workspaces-list'));
      // The panel is collapsible, not unmounted, so it stays in the DOM
      // (react-resizable-panels shrinks it to 0 rather than removing it).
      togglePanel('explorer');
      await waitFor(() => expect(screen.getByTestId('workspace-files-panel')).toHaveAttribute('data-collapsed', 'true'));
      togglePanel('explorer');
      await waitFor(() => expect(screen.getByTestId('workspace-files-panel')).toHaveAttribute('data-collapsed', 'false'));
    });

    it('opens the editor in edit mode when a Personal Instruction already exists', async () => {
      const user = userEvent.setup();
      const personal = {
        urn: 'urn:instruction:default', kind: 'instruction' as const, name: 'default',
        description: 'personal profile', scopes: ['personal' as const], metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
        source: { kind: 'workspace' as const }, content: '## Section A\n',
      };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return null;
        if (method === 'workspace.list') return [];
        if (method === 'instruction.list') return [personal];
        if (method === 'instruction.get') return personal;
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('personal-instruction-row'));
      // Edit mode (vs. a fresh "create" tab) shows the already-saved body —
      // a blank/seeded tab would have no content to render here.
      expect(await screen.findByText(/Section A/)).toBeInTheDocument();
    });
  });

  describe('Skills/Agents/Hooks/MCP/Plugins tree nodes', () => {
    it('shows one editable list at Início, with no origin filter and no section titles', async () => {
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return null;
        if (method === 'workspace.list') return [];
        if (method === 'session.list') return [];
        return undefined;
      });
      renderScreen();
      await screen.findByTestId('workspaces-list');
      expect(screen.queryByTestId('control-panel-kicker')).not.toBeInTheDocument();
      expect(screen.queryByTestId('control-panel-origin')).not.toBeInTheDocument();
      expect(screen.queryByTestId('control-panel-chip-all')).not.toBeInTheDocument();
      expect(screen.getByTestId('personal-instruction-row')).toBeInTheDocument();
      expect(screen.getByTestId('workspace-sessions-panel')).toBeInTheDocument();
    });

    it('inside a workspace, keeps Global entities out of Skills and lists them after the workspace\'s own, editable with a Global notice', async () => {
      const user = userEvent.setup();
      const globalSkill = { urn: 'urn:skill:global', kind: 'skill', name: 'global', description: '', scopes: ['personal'], metadata: { version: '0.1.0', createdAt: '', updatedAt: '' }, source: { kind: 'workspace' }, content: '# Global body' };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'skill.list') {
          return [
            { urn: 'urn:skill:local', kind: 'skill', name: 'local', description: '', scopes: ['workspace'], scopeId: 'w1', metadata: { version: '0.1.0', createdAt: '', updatedAt: '' }, source: { kind: 'workspace' }, content: '' },
            globalSkill,
          ];
        }
        return undefined;
      });
      renderScreen();
      expect(await screen.findByTestId('tree-row-local::urn:skill:local')).toBeInTheDocument();
      expect(screen.queryByTestId('tree-row-local::urn:skill:global')).not.toBeInTheDocument();

      expect(await screen.findByTestId('tree-row-global::urn:skill:global')).toBeVisible();
      await user.click(screen.getByTestId('tree-row-global::urn:skill:global'));

      // Opens editable right here, its path line saying it is Global's file.
      expect(await screen.findByTestId('workbench-tab-entity:personal:urn:skill:global')).toBeInTheDocument();
      expect(within(screen.getByTestId('editor-panel')).getByText('Global')).toBeInTheDocument();
      expect(screen.getByTestId('body-editor')).toBeInTheDocument();
    });
  });

  describe('Session tabs', () => {
    it('clicking "+" twice in a row spawns two independent sessions, each its own Workbench tab (regression: coexistence, not refocus)', async () => {
      const user = userEvent.setup();
      let spawnCount = 0;
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') return [];
        if (method === 'session.spawn') {
          spawnCount += 1;
          return {
            sessionId: `sess-${spawnCount}`,
            anchor: { kind: 'workspace', workspaceId: 'w1' },
            cwd: '/repos/acme',
            label: spawnCount === 1 ? 'Acme' : `Acme (${spawnCount})`,
            status: 'running',
            outputBuffer: '',
          };
        }
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('workspace-sessions-new'));
      await screen.findByTestId('workbench-tab-session:sess-1');
      await user.click(await screen.findByTestId('workspace-sessions-new'));
      await screen.findByTestId('workbench-tab-session:sess-2');

      const tabButtons = screen.getAllByTestId(OPEN_TAB_BUTTONS);
      expect(tabButtons).toHaveLength(2);
    });

    it('closing a session tab drops it from the Workbench without affecting other open tabs', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') return [];
        if (method === 'session.spawn') {
          return { sessionId: 'workspace:w1', anchor: { kind: 'workspace', workspaceId: 'w1' }, cwd: '/repos/acme', label: 'Acme', status: 'running', outputBuffer: '' };
        }
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('workspace-sessions-new'));
      expect(await screen.findByTestId('workbench-tab-session:workspace:w1')).toBeInTheDocument();
      await user.click(screen.getByTestId('workbench-tab-close-session:workspace:w1'));
      expect(screen.queryByTestId('workbench-tab-session:workspace:w1')).not.toBeInTheDocument();
      expect(screen.getByTestId('workbench-tab-overview')).toHaveAttribute('aria-pressed', 'true');
    });

    it('labels the close action "Fechar" once the session has exited', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') return [];
        if (method === 'session.spawn') {
          return { sessionId: 'workspace:w1', anchor: { kind: 'workspace', workspaceId: 'w1' }, cwd: '/repos/acme', label: 'Acme', status: 'running', outputBuffer: '' };
        }
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('workspace-sessions-new'));
      expect(await screen.findByTestId('workbench-tab-close-session:workspace:w1')).toHaveAttribute(
        'aria-label',
        expect.stringContaining('Fechar'),
      );
    });

    it('offers a consolidated Sessões tree node, and opening a running session from it focuses its Workbench tab with no extra IPC call', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') {
          return [{ sessionId: 'workspace:w1', anchor: { kind: 'workspace', workspaceId: 'w1' }, scopeId: 'w1', cwd: '/repos/acme', label: 'Acme', status: 'running' }];
        }
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('tree-session-workspace:w1'));
      expect(await screen.findByTestId('workbench-tab-session:workspace:w1')).toBeInTheDocument();
      expect(ipc.callIpc).not.toHaveBeenCalledWith('session.resume', expect.anything());
      expect(ipc.callIpc).not.toHaveBeenCalledWith('session.spawn', expect.anything());
    });

    it('opening a running session of another scope opens its tab here, without switching scope and labelled with its origin', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') {
          return [{ sessionId: 'personal', anchor: { kind: 'personal' }, scopeId: null, cwd: '/home/u', label: 'Início', status: 'running', harness: 'claude', conversationId: 'c-home' }];
        }
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('tree-session-personal'));
      const tab = await screen.findByTestId('workbench-tab-session:personal');
      expect(tab).toHaveTextContent('Início');
      expect(ipc.callIpc).not.toHaveBeenCalledWith('workspace.goHome', {});
      expect(ipc.callIpc).not.toHaveBeenCalledWith('workspace.switchTo', expect.anything());
    });

    it('never saves a foreign session tab with the active scope\'s open editors', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') {
          return [
            { sessionId: 'personal', anchor: { kind: 'personal' }, scopeId: null, cwd: '/home/u', label: 'Início', status: 'running', harness: 'claude', conversationId: 'c-home' },
            { sessionId: 'workspace:w1', anchor: { kind: 'workspace', workspaceId: 'w1' }, scopeId: 'w1', cwd: '/repos/acme', label: 'Acme', status: 'running', harness: 'claude', conversationId: 'c-w1' },
          ];
        }
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('tree-session-personal'));
      await user.click(await screen.findByTestId('tree-session-workspace:w1'));
      await screen.findByTestId('workbench-tab-session:workspace:w1');
      await waitFor(() => {
        const saves = (ipc.callIpc as ReturnType<typeof vi.fn>).mock.calls.filter(([m]) => m === 'openEditors.save');
        const last = saves.at(-1)?.[1] as { tabs: Array<{ id: string }> } | undefined;
        expect(last?.tabs.map((t) => t.id)).toEqual(['session:workspace:w1']);
      });
    });

    it('clicking an exited session in the tree resumes it via session.resume and opens its Workbench tab', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') {
          return [{ sessionId: 'workspace:w1', anchor: { kind: 'workspace', workspaceId: 'w1' }, scopeId: 'w1', cwd: '/repos/acme', label: 'Acme', status: 'exited' }];
        }
        if (method === 'session.resume') {
          return { sessionId: 'workspace:w1', anchor: { kind: 'workspace', workspaceId: 'w1' }, cwd: '/repos/acme', label: 'Acme', status: 'running', outputBuffer: '' };
        }
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('sessions-filter-exited'));
      await user.click(await screen.findByTestId('tree-session-workspace:w1'));
      await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('session.resume', { sessionId: 'workspace:w1' }));
      expect(await screen.findByTestId('workbench-tab-session:workspace:w1')).toBeInTheDocument();
    });

    it('apagar a session whose tab is open closes that tab too, once the undo window ends', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
        let status = 'running';
        (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
          if (method === 'workspace.getActive') return projectWorkspace;
          if (method === 'workspace.listDir') return [];
          if (method === 'session.list') {
            return [{ sessionId: 'workspace:w1', anchor: { kind: 'workspace', workspaceId: 'w1' }, scopeId: 'w1', cwd: '/repos/acme', label: 'Acme', status }];
          }
          if (method === 'session.spawn') {
            return { sessionId: 'workspace:w1', anchor: { kind: 'workspace', workspaceId: 'w1' }, cwd: '/repos/acme', label: 'Acme', status: 'running', outputBuffer: '' };
          }
          if (method === 'session.kill') status = 'exited';
          return undefined;
        });
        renderScreen();
        await user.click(await screen.findByTestId('workspace-sessions-new'));
        expect(await screen.findByTestId('workbench-tab-session:workspace:w1')).toBeInTheDocument();

        await user.click(await screen.findByTestId('row-actions-tree-session-workspace:w1-btn'));
        await user.click(await screen.findByTestId('row-context-menu-stop'));
        await user.click(await screen.findByTestId('sessions-filter-exited'));
        await user.click(await screen.findByTestId('row-actions-tree-session-workspace:w1-btn'));
        await user.click(await screen.findByTestId('row-context-menu-remove'));
        await vi.advanceTimersByTimeAsync(6100);

        await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('session.remove', { sessionId: 'workspace:w1' }));
        expect(screen.queryByTestId('workbench-tab-session:workspace:w1')).not.toBeInTheDocument();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('Customizations open as tabs in the editor canvas', () => {
    it('opening the instruction editor opens a tab and keeps the tree mounted alongside it', async () => {
      const user = userEvent.setup();
      renderScreen();
      await openNewMenu(user);
      await user.click(await screen.findByTestId('control-panel-new-instruction'));
      expect(await screen.findByTestId('editor-panel')).toBeInTheDocument();
      expect(screen.getByTestId('workbench-tabs')).toBeInTheDocument();
      expect(screen.getByTestId('folder-tree')).toBeInTheDocument();
    });

    it('creating a new skill opens a tab without replacing the tree group', async () => {
      const user = userEvent.setup();
      renderScreen();
      await openNewMenu(user);
      await user.click(await screen.findByTestId('control-panel-new-skill'));
      expect(await screen.findByTestId('editor-panel')).toBeInTheDocument();
      expect(screen.getByTestId('control-panel-customizations')).toBeInTheDocument();
    });

    it('editing the same entity twice focuses the existing tab instead of duplicating it', async () => {
      const user = userEvent.setup();
      const workspaceInstruction = {
        urn: 'urn:instruction:acme', kind: 'instruction' as const, name: 'acme',
        description: '', scopes: ['workspace' as const], scopeId: 'w1',
        metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
        source: { kind: 'workspace' as const }, content: '# Instructions\n',
      };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'instruction.list') return [workspaceInstruction];
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('workspace-instruction-row-acme'));
      await user.click(await screen.findByTestId('workspace-instruction-row-acme'));
      const tabButtons = screen.getAllByTestId(OPEN_TAB_BUTTONS);
      expect(tabButtons).toHaveLength(1);
    });
  });

  describe('Tab breadcrumb', () => {
    it('shows the file path for a file tab, and updates when switching to a different tab', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') {
          const path = (params as { path?: string } | undefined)?.path ?? '';
          return path === '' ? [{ name: 'apps', kind: 'dir' }] : path === 'apps' ? [{ name: 'a.md', kind: 'file' }] : [];
        }
        if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: 'hi' };
        return undefined;
      });
      renderScreen();
      await openFolderFile(user, 'a.md');
      expect(await screen.findByTestId('workbench-breadcrumb')).toHaveTextContent('apps/a.md');

      // The pinned Workspace INSTRUCTIONS row's own tab has no relation to
      // "apps" — the breadcrumb must follow the newly active tab, not stick
      // to the previous one.
      await openNewMenu(user);
      await user.click(await screen.findByTestId('control-panel-new-instruction'));
      expect(await screen.findByTestId('workbench-breadcrumb')).toHaveTextContent('Acme › INSTRUCTIONS');
    });

    it('renders no breadcrumb row for a session tab', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') return [];
        if (method === 'session.spawn') {
          return { sessionId: 'sess-w1', anchor: { kind: 'workspace', workspaceId: 'w1' }, cwd: '/repos/acme', label: 'Acme', status: 'running', outputBuffer: '' };
        }
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('workspace-sessions-new'));
      await screen.findByTestId('workbench-tab-session:sess-w1');
      expect(screen.queryByTestId('workbench-breadcrumb')).toBeNull();
    });
  });

  describe('Preview via right-click', () => {
    it('right-clicking a file row opens a separate, read-only preview tab alongside its own editing tab', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') {
          const path = (params as { path?: string } | undefined)?.path ?? '';
          return path === '' ? [{ name: 'apps', kind: 'dir' }] : path === 'apps' ? [{ name: 'a.md', kind: 'file' }] : [];
        }
        if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: '# Hello' };
        return undefined;
      });
      renderScreen();
      await openFolderFile(user, 'a.md');
      await screen.findByTestId('workbench-tab-file:apps/a.md');

      const folderTree = await screen.findByTestId('folder-tree');
      fireEvent.contextMenu(await within(folderTree).findByText('a.md'));
      await user.click(await screen.findByTestId('row-context-menu-preview'));

      // Both tabs coexist — opening the preview never disturbed the editing tab.
      expect(await screen.findByTestId('workbench-tab-preview:file:apps/a.md')).toBeInTheDocument();
      expect(screen.getByTestId('workbench-tab-file:apps/a.md')).toBeInTheDocument();
      expect(screen.queryByTestId('workbench-tab-dirty-preview:file:apps/a.md')).not.toBeInTheDocument();
      expect(screen.getByTestId('markdown-preview')).toBeInTheDocument();
    });
  });

  describe('Opening a customization row', () => {
    it('clicking a skill row opens (or focuses) its page, with no modal', async () => {
      const user = userEvent.setup();
      const acmeSkill = {
        urn: 'urn:skill:acme', kind: 'skill' as const, name: 'acme', description: '',
        scopes: ['workspace' as const], scopeId: 'w1', metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
        source: { kind: 'workspace' as const }, content: '# Skill body',
      };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'skill.list') return [acmeSkill];
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('tree-row-local::urn:skill:acme'));

      expect(await screen.findByTestId('workbench-tab-entity:workspace:urn:skill:acme')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByTestId('page-title')).toHaveTextContent('acme');
    });

    it('clicking a configured workspace INSTRUCTIONS row opens its page', async () => {
      const user = userEvent.setup();
      const workspaceInstruction = {
        urn: 'urn:instruction:w1', kind: 'instruction' as const, name: 'Acme',
        description: '', scopes: ['workspace' as const], scopeId: 'w1',
        metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
        source: { kind: 'workspace' as const }, content: '# Team instructions',
      };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'instruction.list') return [workspaceInstruction];
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('workspace-instruction-row-Acme'));

      expect(await screen.findByTestId('workbench-tab-entity:workspace:urn:instruction:w1')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Descrição')).toBeInTheDocument();
    });
  });

  describe('one item, one tab, highlighted', () => {
    const skillOf = (name: string, pluginId?: string) => ({
      urn: `urn:skill:${name}`, kind: 'skill' as const, name, description: '',
      scopes: ['workspace' as const], scopeId: 'w1', metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
      source: pluginId
        ? { kind: 'plugin' as const, pluginId, provenance: 'workspace-managed' as const }
        : { kind: 'workspace' as const },
      content: '# Body',
    });
    const reviewer = {
      urn: 'urn:agent:reviewer', kind: 'agent' as const, name: 'reviewer', description: '',
      scopes: ['workspace' as const], scopeId: 'w1', metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
      source: { kind: 'workspace' as const }, systemPrompt: '',
    };
    const own = skillOf('tdd');
    const fromPlugin = skillOf('tdd', 'superpowers@official');
    const ownRow = 'tree-row-local::urn:skill:tdd';
    const respond = () =>
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'skill.list') return [own, fromPlugin];
        if (method === 'agent.list') return [reviewer];
        if (method === 'session.spawn') return { sessionId: 's9', anchor: { kind: 'workspace', workspaceId: 'w1' }, scopeId: 'w1', harness: 'claude', outputBuffer: 'ready' };
        return undefined;
      });
    const pluginRow = async () => {
      const rows = await screen.findAllByRole('button', { name: /^tdd/ });
      return rows.find((r) => r.dataset['testid'] !== ownRow && r.dataset['testid']?.startsWith('tree-row-'))!;
    };

    it('opens a plugin skill as its page, read-only, not as a preview', async () => {
      const user = userEvent.setup();
      respond();
      renderScreen();
      await user.click(await pluginRow());
      expect(await screen.findByTestId('workbench-tab-entity:plugin:superpowers@official:urn:skill:tdd')).toBeInTheDocument();
      expect(screen.getByText('Somente leitura')).toBeInTheDocument();
      expect(document.querySelector('[data-testid="body-editor"] .cm-content')).toHaveAttribute('contenteditable', 'false');
    });

    it('opens a second tab for a plugin skill that shares a name with an own one, and the highlight follows the tab', async () => {
      const user = userEvent.setup();
      respond();
      renderScreen();
      await user.click(await screen.findByTestId(ownRow));
      const other = await pluginRow();
      await user.click(other);
      expect(screen.getByTestId('workbench-tab-entity:workspace:urn:skill:tdd')).toBeInTheDocument();
      expect(screen.getByTestId('workbench-tab-entity:plugin:superpowers@official:urn:skill:tdd')).toBeInTheDocument();
      expect(other).toHaveAttribute('aria-current', 'true');
      expect(screen.getByTestId(ownRow)).not.toHaveAttribute('aria-current', 'true');
      await user.click(screen.getByTestId('workbench-tab-entity:workspace:urn:skill:tdd'));
      await waitFor(() => expect(screen.getByTestId(ownRow)).toHaveAttribute('aria-current', 'true'));
      expect(other).not.toHaveAttribute('aria-current', 'true');
    });

    it.each([
      ['own skill', async () => screen.findByTestId(ownRow), '/tdd '],
      ['plugin skill', pluginRow, '/superpowers:tdd '],
      ['agent', async () => screen.findByTestId('tree-row-local::urn:agent:reviewer'), 'Use o agente reviewer para '],
    ])('drafts the invocation of a new session: %s', async (_what, find, draft) => {
      const user = userEvent.setup();
      respond();
      renderScreen();
      const row = await find();
      await user.click(await screen.findByTestId(`row-new-${row.dataset['testid']}`));
      await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('session.write', { sessionId: 's9', data: draft }));
    });
  });

  describe('deleting what is open', () => {
    const tdd = {
      urn: 'urn:skill:tdd', kind: 'skill' as const, name: 'tdd', description: '', scopes: ['workspace' as const], scopeId: 'w1',
      metadata: { version: '0.1.0', createdAt: '', updatedAt: '' }, source: { kind: 'workspace' as const }, content: '# Body',
    };
    const shipped = { ...tdd, urn: 'urn:skill:plan', name: 'plan', source: { kind: 'plugin' as const, pluginId: 'kit', provenance: 'workspace-managed' as const } };
    const kit = { id: 'kit', origin: 'imported', scope: 'project', enabled: true, installedAt: '2026-05-01T00:00:00Z', installedRef: { kind: 'branch', value: 'main' } };
    const tabId = 'workbench-tab-entity:workspace:urn:skill:tdd';
    const respond = (failing = false) =>
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'skill.list') return (params as { scope?: string } | undefined)?.scope === 'project' ? [] : [tdd, shipped];
        if (method === 'plugin.list') return (params as { scope?: string } | undefined)?.scope === 'project' ? [kit] : [];
        if (method === 'skill.delete' && failing) throw new Error('disco cheio');
        return undefined;
      });
    const setup = () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    };
    afterEach(() => vi.useRealTimers());
    const openAndType = async (user: ReturnType<typeof userEvent.setup>) => {
      await user.click(await screen.findByTestId('tree-row-local::urn:skill:tdd'));
      await screen.findByTestId(tabId);
      const editor = document.querySelector('[data-testid="body-editor"] .cm-content') as HTMLElement;
      editor.focus();
      await user.type(editor, 'zzz', { skipClick: true });
    };
    const remove = async (user: ReturnType<typeof userEvent.setup>, row: string) => {
      fireEvent.contextMenu(await screen.findByTestId(row));
      await user.click(await screen.findByTestId('row-context-menu-delete'));
    };

    it('conceals the tab while the undo window is open, and Desfazer brings it back with its unsaved text', async () => {
      const user = setup();
      respond();
      renderScreen();
      await openAndType(user);
      await remove(user, 'tree-row-local::urn:skill:tdd');
      await waitFor(() => expect(screen.queryByTestId(tabId)).not.toBeInTheDocument());
      await user.click(screen.getByRole('button', { name: 'Desfazer' }));
      await user.click(await screen.findByTestId(tabId));
      expect(document.querySelector('[data-testid="body-editor"] .cm-content')).toHaveTextContent('zzz');
    });

    it('closes the tab without asking when the delete runs', async () => {
      const user = setup();
      respond();
      renderScreen();
      await openAndType(user);
      await remove(user, 'tree-row-local::urn:skill:tdd');
      await act(() => vi.advanceTimersByTimeAsync(6000));
      expect(screen.queryByTestId(tabId)).not.toBeInTheDocument();
      expect(screen.queryByTestId('body-editor')).not.toBeInTheDocument();
      expect(screen.queryByTestId('unsaved-discard-btn')).not.toBeInTheDocument();
    });

    it('keeps the tab when the delete fails', async () => {
      const user = setup();
      respond(true);
      renderScreen();
      await openAndType(user);
      await remove(user, 'tree-row-local::urn:skill:tdd');
      await act(() => vi.advanceTimersByTimeAsync(6000));
      expect(await screen.findByTestId(tabId)).toBeInTheDocument();
      expect(screen.getByTestId('body-editor')).toBeInTheDocument();
    });

    it("closes a removed plugin's tabs", async () => {
      const user = setup();
      respond();
      renderScreen();
      await user.click(await screen.findByRole('button', { name: /^kit/ }));
      await user.click(await screen.findByRole('button', { name: /^plan/ }));
      const shippedTab = 'workbench-tab-entity:plugin:kit:urn:skill:plan';
      await screen.findByTestId(shippedTab);
      fireEvent.contextMenu(screen.getByRole('button', { name: /^kit/ }));
      await user.click(await screen.findByTestId('row-context-menu-remove'));
      await waitFor(() => expect(screen.queryByTestId(shippedTab)).not.toBeInTheDocument());
      await act(() => vi.advanceTimersByTimeAsync(6000));
      expect(screen.queryByTestId(shippedTab)).not.toBeInTheDocument();
      expect(screen.queryByTestId('body-editor')).not.toBeInTheDocument();
    });
  });

  describe('a channel instruction file', () => {
    const found = {
      id: 'det-1', kind: 'instruction' as const, name: 'default', description: 'AGENTS.md', harness: 'claude' as const, scope: 'personal' as const,
      path: '/home/me/AGENTS.md', importable: true, preview: { file: 'AGENTS.md', content: '# House rules\n' },
    };
    const imported = {
      urn: 'urn:instruction:default', kind: 'instruction' as const, name: 'default', description: '', scopes: ['personal' as const],
      metadata: { version: '0.1.0', createdAt: '', updatedAt: '' }, source: { kind: 'workspace' as const }, content: '# House rules\n',
    };

    it('opens read-only from its level, and Importar replaces that tab with the instruction page', async () => {
      const user = userEvent.setup();
      let done = false;
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return null;
        if (method === 'workspace.list') return [];
        if (method === 'detected.list') return done ? [] : [found];
        if (method === 'detected.import') {
          done = true;
          return { entity: imported, syncReport: [] };
        }
        if (method === 'instruction.list') return done ? [imported] : [];
        if (method === 'instruction.get') return done ? imported : null;
        return undefined;
      });
      renderScreen();
      await user.click(await screen.findByTestId('personal-instruction-row'));
      expect(await screen.findByTestId('workbench-tab-detected:det-1')).toBeInTheDocument();
      expect(screen.getByText('Somente leitura')).toBeInTheDocument();
      await user.click(within(await screen.findByTestId('editor-panel')).getByRole('button', { name: 'Importar' }));
      await waitFor(() => expect(screen.queryByTestId('workbench-tab-detected:det-1')).not.toBeInTheDocument());
      expect(await screen.findByTestId('workbench-tab-entity:personal:urn:instruction:default')).toBeInTheDocument();
    });
  });

  describe('Files panel', () => {
    it('can be hidden and shown again from the TopNav toggle', async () => {
      renderScreen();
      expect(await screen.findByTestId('workspace-files-panel')).toHaveAttribute('data-collapsed', 'false');
      togglePanel('explorer');
      await waitFor(() => expect(screen.getByTestId('workspace-files-panel')).toHaveAttribute('data-collapsed', 'true'));
      togglePanel('explorer');
      await waitFor(() => expect(screen.getByTestId('workspace-files-panel')).toHaveAttribute('data-collapsed', 'false'));
    });

    it('opening two files keeps both tabs mounted and toggles which is visible', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') {
          const path = (params as { path?: string } | undefined)?.path ?? '';
          return path === '' ? [{ name: 'apps', kind: 'dir' }] : path === 'apps' ? [{ name: 'a.md', kind: 'file' }, { name: 'b.md', kind: 'file' }] : [];
        }
        if (method === 'workspace.readFile') {
          const path = (params as { path: string }).path;
          return { previewable: true, kind: 'text', truncated: false, content: `content of ${path}` };
        }
        return undefined;
      });
      renderScreen();
      await openFolderFile(user, 'a.md');
      expect(await screen.findByText('content of apps/a.md')).toBeVisible();

      await user.click(await screen.findByText('b.md'));
      expect(await screen.findByText('content of apps/b.md')).toBeVisible();
      expect(screen.getByText('content of apps/a.md')).not.toBeVisible();

      const tabButtons = screen.getAllByTestId(OPEN_TAB_BUTTONS);
      expect(tabButtons).toHaveLength(2);
      await user.click(tabButtons[0]!);
      expect(screen.getByText('content of apps/a.md')).toBeVisible();
      expect(screen.getByText('content of apps/b.md')).not.toBeVisible();
    });

    it('saving a newly created skill updates its tab in place instead of opening a duplicate', async () => {
      const user = userEvent.setup();
      const savedSkill = {
        urn: 'urn:skill:novo', kind: 'skill' as const, name: 'novo', description: '',
        scopes: ['personal' as const], metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
        source: { kind: 'workspace' as const }, content: '',
      };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'skill.save') return { skill: savedSkill, syncReport: [] };
        return undefined;
      });
      renderScreen();
      await openNewMenu(user);
      await user.click(await screen.findByTestId('control-panel-new-skill'));
      await screen.findByTestId('editor-panel');
      await user.keyboard('{Control>}s{/Control}');
      await waitFor(() => expect(screen.getAllByTestId(OPEN_TAB_BUTTONS)).toHaveLength(1));
    });

    it('closing the last file tab removes it and falls back to the Visão geral tab', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') {
          const path = (params as { path?: string } | undefined)?.path ?? '';
          return path === '' ? [{ name: 'apps', kind: 'dir' }] : path === 'apps' ? [{ name: 'a.md', kind: 'file' }] : [];
        }
        if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: 'hello' };
        return undefined;
      });
      renderScreen();
      await openFolderFile(user, 'a.md');
      await screen.findByText('hello');
      await user.click(screen.getByLabelText(/^Fechar /));
      expect(screen.queryByText('hello')).not.toBeInTheDocument();
      expect(screen.getByTestId('workbench-tab-overview')).toHaveAttribute('aria-pressed', 'true');
    });
  });

  describe('Unsaved changes guard', () => {
    it('shows a dirty dot on the Workbench tab once the open file has unsaved edits', async () => {
      const user = userEvent.setup();
      await openDirtyFileTab(user);
    });

    it('asks for confirmation before closing a tab with unsaved edits, and keeps it open when declined', async () => {
      const user = userEvent.setup();
      await openDirtyFileTab(user);
      await user.click(screen.getByLabelText(/^Fechar /));
      expect(await screen.findByTestId('unsaved-dialog')).toHaveTextContent('a.md');
      await user.click(screen.getByTestId('unsaved-cancel-btn'));
      expect(screen.getByTestId('workbench-tab-file:apps/a.md')).toBeInTheDocument();
    });

    it('Não salvar closes the tab without writing the file', async () => {
      const user = userEvent.setup();
      await openDirtyFileTab(user);
      await user.click(screen.getByLabelText(/^Fechar /));
      await user.click(await screen.findByTestId('unsaved-discard-btn'));
      await waitFor(() => expect(screen.queryByTestId('workbench-tab-file:apps/a.md')).not.toBeInTheDocument());
      expect(ipc.callIpc).not.toHaveBeenCalledWith('workspace.writeFile', expect.anything());
    });

    it('Salvar writes the file, then closes the tab', async () => {
      const user = userEvent.setup();
      await openDirtyFileTab(user);
      await user.click(screen.getByLabelText(/^Fechar /));
      await user.click(await screen.findByTestId('unsaved-save-btn'));
      await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('workspace.writeFile', { path: 'apps/a.md', content: expect.stringMatching(/x/) }));
      await waitFor(() => expect(screen.queryByTestId('workbench-tab-file:apps/a.md')).not.toBeInTheDocument());
    });

    it('keeps the tab open when Salvar fails', async () => {
      const user = userEvent.setup();
      await openDirtyFileTab(user);
      const base = (ipc.callIpc as ReturnType<typeof vi.fn>).getMockImplementation() as (m: string, p: unknown) => Promise<unknown>;
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.writeFile') throw new Error('EACCES: permission denied');
        return base(method, params);
      });
      await user.click(screen.getByLabelText(/^Fechar /));
      await user.click(await screen.findByTestId('unsaved-save-btn'));
      expect(await screen.findByTestId('toast')).toHaveTextContent('Não foi possível salvar a.md');
      expect(screen.getByTestId('workbench-tab-file:apps/a.md')).toBeInTheDocument();
    });

    it('closes a tab with unsaved edits once the user confirms discarding them', async () => {
      const user = userEvent.setup();
      await openDirtyFileTab(user);
      await user.click(screen.getByLabelText(/^Fechar /));
      await user.click(await screen.findByTestId('unsaved-discard-btn'));
      await waitFor(() => expect(screen.queryByTestId('workbench-tab-file:apps/a.md')).not.toBeInTheDocument());
    });

    it('clears the dirty dot once the edit is saved', async () => {
      const user = userEvent.setup();
      await openDirtyFileTab(user);
      act(() => dispatchMenuCommand('save'));
      await waitFor(() => expect(screen.queryByTestId('workbench-tab-dirty-file:apps/a.md')).not.toBeInTheDocument());
    });

    it('a context switch with unsaved edits asks for confirmation first, and declining changes nothing', async () => {
      const user = userEvent.setup();
      await openDirtyFileTab(user);
      const allowed = confirmDiscardUnsavedTabs();
      await user.click(await screen.findByTestId('unsaved-cancel-btn'));
      await expect(allowed).resolves.toBe(false);
      expect(screen.getByTestId('workbench-tab-file:apps/a.md')).toBeInTheDocument();
      expect(screen.getByTestId('workbench-tab-dirty-file:apps/a.md')).toBeInTheDocument();
    });

    it('confirming the discard on a context switch clears the tabs', async () => {
      const user = userEvent.setup();
      await openDirtyFileTab(user);
      const allowed = confirmDiscardUnsavedTabs();
      await user.click(await screen.findByTestId('unsaved-discard-btn'));
      await expect(allowed).resolves.toBe(true);
      await waitFor(() => expect(screen.queryByTestId('workbench-tab-file:apps/a.md')).not.toBeInTheDocument());
    });

    const openDirtyEntityTab = async (user: ReturnType<typeof userEvent.setup>) => {
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        return undefined;
      });
      renderScreen();
      await openNewMenu(user);
      await user.click(await screen.findByTestId('control-panel-new-skill'));
      await screen.findByTestId('editor-panel');
      const editor = document.querySelector('[data-testid="body-editor"] .cm-content') as HTMLElement;
      editor.focus();
      await user.type(editor, 'x', { skipClick: true });
      await waitFor(() => expect(screen.getByTestId('workbench-tab-dirty-entity-new:skill:1')).toBeInTheDocument());
    };

    it('shows a dirty dot on a new skill tab once it has unsaved content, and asks for confirmation before closing it', async () => {
      const user = userEvent.setup();
      await openDirtyEntityTab(user);
      await user.click(screen.getByLabelText(/^Fechar /));
      await user.click(await screen.findByTestId('unsaved-cancel-btn'));
      expect(screen.getByTestId('workbench-tab-entity-new:skill:1')).toBeInTheDocument();
    });

    it('clears the dirty dot on an entity tab once the edit is saved', async () => {
      const user = userEvent.setup();
      const savedSkill = {
        urn: 'urn:skill:novo', kind: 'skill' as const, name: 'novo', description: '',
        scopes: ['personal' as const], metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
        source: { kind: 'workspace' as const }, content: 'x',
      };
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'skill.save') return { skill: savedSkill, syncReport: [] };
        return undefined;
      });
      renderScreen();
      await openNewMenu(user);
      await user.click(await screen.findByTestId('control-panel-new-skill'));
      await screen.findByTestId('editor-panel');
      const view = EditorView.findFromDOM(document.querySelector('[data-testid="body-editor"] .cm-editor') as HTMLElement) as EditorView;
      act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '---\nname: novo\ndescription: d\n---\n\nx\n' } }));
      await waitFor(() => expect(screen.getByTestId('workbench-tab-dirty-entity-new:skill:1')).toBeInTheDocument());
      act(() => dispatchMenuCommand('save'));
      await waitFor(() => expect(document.querySelector('[data-testid^="workbench-tab-dirty-"]')).toBeNull());
    });

  });

  describe('Workbench history (back/forward)', () => {
    const renderWithTwoFiles = async (user: ReturnType<typeof userEvent.setup>) => {
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') {
          const path = (params as { path?: string } | undefined)?.path ?? '';
          return path === '' ? [{ name: 'apps', kind: 'dir' }] : path === 'apps' ? [{ name: 'a.md', kind: 'file' }, { name: 'b.md', kind: 'file' }] : [];
        }
        if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: 'hello' };
        return undefined;
      });
      renderScreen();
      await openFolderFile(user, 'a.md');
      await screen.findByTestId('workbench-tab-file:apps/a.md');
      await user.click(await screen.findByText('b.md'));
      await screen.findByTestId('workbench-tab-file:apps/b.md');
    };

    it('going back re-selects the previously active Workbench tab', async () => {
      const user = userEvent.setup();
      await renderWithTwoFiles(user);
      expect(screen.getByTestId('workbench-tab-file:apps/b.md')).toHaveAttribute('aria-pressed', 'true');
      await act(async () => {
        await navigateWorkspaceHistory('back');
      });
      expect(screen.getByTestId('workbench-tab-file:apps/a.md')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId('workbench-tab-file:apps/b.md')).toHaveAttribute('aria-pressed', 'false');
    });

    it('going forward after going back re-selects the later tab again', async () => {
      const user = userEvent.setup();
      await renderWithTwoFiles(user);
      await act(async () => {
        await navigateWorkspaceHistory('back');
        await navigateWorkspaceHistory('forward');
      });
      expect(screen.getByTestId('workbench-tab-file:apps/b.md')).toHaveAttribute('aria-pressed', 'true');
    });

    it('skips a history step pointing at a tab that has since been closed', async () => {
      const user = userEvent.setup();
      await renderWithTwoFiles(user);
      await user.click(screen.getByTestId('workbench-tab-close-file:apps/a.md'));
      expect(screen.queryByTestId('workbench-tab-file:apps/a.md')).not.toBeInTheDocument();
      // History is [root, a.md (which also derives project scope), b.md];
      // a.md's step is now stale (its tab closed), so going back from b.md
      // skips it and lands on the root step instead — b.md stays open, just
      // no longer active.
      await act(async () => {
        await navigateWorkspaceHistory('back');
      });
      expect(screen.getByTestId('workbench-tab-file:apps/b.md')).toBeInTheDocument();
      expect(screen.getByTestId('workbench-tab-file:apps/b.md')).toHaveAttribute('aria-pressed', 'false');
    });

    it('a same-scope history step never prompts to discard unsaved edits (the tab stays open, just unfocused)', async () => {
      const user = userEvent.setup();
      await renderWithTwoFiles(user);
      // Both tabs' editors are mounted at once (only their CSS display
      // toggles) — the active one (b.md) is the second, opened after a.md.
      const editors = screen.getAllByTestId('body-editor');
      const editor = editors[1]?.querySelector('.cm-content') as HTMLElement;
      editor.focus();
      await user.type(editor, 'x', { skipClick: true });
      await waitFor(() => expect(screen.getByTestId('workbench-tab-dirty-file:apps/b.md')).toBeInTheDocument());
      const confirmSpy = vi.spyOn(window, 'confirm');
      await act(async () => {
        await navigateWorkspaceHistory('back');
      });
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(screen.getByTestId('workbench-tab-file:apps/b.md')).toBeInTheDocument();
    });
  });

  describe('Explorer Panel / Control Panel identity', () => {
    it('renders each side panel as a title-less card inside its own resizable Panel', async () => {
      renderScreen();
      const explorerCard = await screen.findByTestId('workspace-explorer-panel-label');
      const controlCard = await screen.findByTestId('workspace-control-panel-label');
      expect(screen.getByTestId('workspace-files-panel')).toContainElement(explorerCard);
      expect(screen.getByTestId('workspace-customizations-aside')).toContainElement(controlCard);
      expect(explorerCard).not.toHaveTextContent('Explorer Panel');
      expect(controlCard).not.toHaveTextContent('Control Panel');
    });

    it('puts the "Reler do disco" refresh button on the Arquivos header', async () => {
      renderScreen();
      const refresh = await screen.findByTestId('workspace-refresh-files');
      expect(screen.getByTestId('explorer-files-header')).toContainElement(refresh);
    });

    it('no longer carries the workspace name, path or a "⋮" menu — those live in the TopNav switcher', async () => {
      renderScreen();
      const filesPanel = await screen.findByTestId('workspace-files-panel');
      await screen.findByTestId('folder-tree');
      expect(screen.queryByTestId('workspace-header-menu-button')).not.toBeInTheDocument();
      expect(filesPanel).not.toHaveTextContent('/repos/acme');
    });
  });

  describe('Customizations aside', () => {
    it('can be collapsed and expanded from the TopNav toggle', async () => {
      renderScreen();
      expect(await screen.findByTestId('workspace-customizations-aside')).toHaveAttribute('data-collapsed', 'false');
      togglePanel('control');
      await waitFor(() => expect(screen.getByTestId('workspace-customizations-aside')).toHaveAttribute('data-collapsed', 'true'));
      togglePanel('control');
      await waitFor(() => expect(screen.getByTestId('workspace-customizations-aside')).toHaveAttribute('data-collapsed', 'false'));
    });

    it('collapses to 0 width the same way the Explorer Panel does, and stays in the DOM (react-resizable-panels shrinks it, never unmounts it)', async () => {
      renderScreen();
      const panel = await screen.findByTestId('workspace-customizations-aside');
      expect(panel).toContainElement(await screen.findByTestId('workspace-control-panel-label'));
      togglePanel('control');
      await waitFor(() => expect(screen.getByTestId('workspace-customizations-aside')).toHaveAttribute('data-collapsed', 'true'));
      togglePanel('control');
      await waitFor(() => expect(screen.getByTestId('workspace-customizations-aside')).toHaveAttribute('data-collapsed', 'false'));
    });

    it('places Sessões before the Customizations list, with its own local collapse independent of the aside', async () => {
      const user = userEvent.setup();
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'workspace.listDir') return [];
        if (method === 'session.list') {
          return [{ sessionId: 'workspace:w1', anchor: { kind: 'workspace', workspaceId: 'w1' }, scopeId: 'w1', cwd: '/repos/acme', label: 'Acme', status: 'running' }];
        }
        return undefined;
      });
      renderScreen();
      const sessionsPanel = await screen.findByTestId('workspace-sessions-panel');
      const follows = (a: Element, b: Element) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      expect(follows(sessionsPanel, screen.getByTestId('control-panel-customizations'))).toBe(true);
      expect(await screen.findByTestId('tree-session-workspace:w1')).toBeInTheDocument();

      const collapseButton = screen.getByTestId('workspace-sessions-collapse');
      expect(collapseButton).toHaveAccessibleName('Ocultar sessões');
      await user.click(collapseButton);
      expect(screen.queryByTestId('tree-session-workspace:w1')).not.toBeInTheDocument();
      expect(screen.getByTestId('workspace-customizations-aside')).toHaveAttribute('data-collapsed', 'false');

      // The toggle itself stays visible and reachable once collapsed — its
      // label/icon flips to make the "click here to bring it back" gesture
      // discoverable, instead of looking identical to the expanded state.
      const expandButton = screen.getByTestId('workspace-sessions-collapse');
      expect(expandButton).toHaveAccessibleName('Mostrar sessões');
      await user.click(expandButton);
      expect(await screen.findByTestId('tree-session-workspace:w1')).toBeInTheDocument();
    });
  });

});

describe('Explorer Panel — re-reading the disk', () => {
  const callsTo = (method: string): number =>
    (ipc.callIpc as Mock).mock.calls.filter(([m]) => m === method).length;

  it('re-lists the workspace root when the refresh button is clicked', async () => {
    const user = userEvent.setup();
    renderScreen();
    await waitFor(() => expect(callsTo('workspace.listDir')).toBe(1));

    await user.click(await screen.findByTestId('workspace-refresh-files'));

    await waitFor(() => expect(callsTo('workspace.listDir')).toBe(2));
  });

  it('re-reads an open file tab too, not just the tree', async () => {
    const user = userEvent.setup();
    (ipc.callIpc as Mock).mockImplementation(async (method: string, params: unknown) => {
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'workspace.listDir') {
        const path = (params as { path?: string } | undefined)?.path ?? '';
        return path === '' ? [{ name: 'apps', kind: 'dir' }] : path === 'apps' ? [{ name: 'a.md', kind: 'file' }] : [];
      }
      if (method === 'workspace.readFile')
        return { previewable: true, kind: 'text', truncated: false, content: 'hello' };
      if (method === 'session.list') return [];
      return undefined;
    });
    renderScreen();
    await openFolderFile(user, 'a.md');
    await screen.findByText('hello');
    const readsBefore = callsTo('workspace.readFile');

    await user.click(screen.getByTestId('workspace-refresh-files'));

    await waitFor(() => expect(callsTo('workspace.readFile')).toBeGreaterThan(readsBefore));
  });
});

describe('WorkspaceScreen instruction part tabs', () => {
  const part = {
    id: 'workspace:tests',
    level: { scope: 'workspace' },
    name: 'tests',
    content: 'Run the tests.',
    absPath: '/repos/acme/.air-ide/instructions/tests.md',
    target: '.air-ide/instructions/tests.md',
    ownerUrn: null,
    order: 0,
    usedByOthers: 0,
    type: 'part',
    owner: { kind: 'instruction' },
  };
  const style = { ...part, id: 'workspace:style', name: 'style' };
  const openPart = async (user: ReturnType<typeof userEvent.setup>, id: string): Promise<void> => {
    await screen.findByTestId('workspace-files-panel');
    await user.click(await screen.findByTestId(`instruction-part-row-${id}`, {}, { timeout: 5000 }));
  };
  const tabIds = (): string[] =>
    screen.queryAllByTestId(OPEN_TAB_BUTTONS).map((tab) => tab.dataset['testid']!.replace('workbench-tab-', ''));

  beforeEach(() => {
    vi.mocked(ipc.callIpc).mockImplementation(async (method: string) => {
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'part.list') return [part, style];
      if (method === 'part.usage') return { users: [], unreachable: [] };
      if (method === 'part.rename') {
        return { part: { ...part, id: 'workspace:specs', name: 'specs', target: '.air-ide/instructions/specs.md' }, updated: 0, unreachable: [] };
      }
      if (['workspace.listDir', 'session.list', 'browser.list', 'instruction.list', 'skill.list', 'agent.list'].includes(method)) return [];
      return undefined;
    });
  });

  it('Editar com IA on a part page starts the instructions skill on that part\'s own file, and asking again lands on the same session tab', async () => {
    const user = userEvent.setup();
    const session = { sessionId: 's-parts', anchor: { kind: 'workspace', workspaceId: 'w1' }, scopeId: 'w1', harness: 'claude', cwd: '/repos/acme', label: 'Instruções', status: 'running', browserEnabled: false, outputBuffer: 'ready', appSkill: { name: 'instructions', args: part.absPath } };
    const base = vi.mocked(ipc.callIpc).getMockImplementation()!;
    vi.mocked(ipc.callIpc).mockImplementation(async (method: string, params?: unknown) => (method === 'session.spawn' ? session : base(method, params)));
    renderScreen();
    await openPart(user, 'workspace:tests');
    await user.click(await screen.findByRole('button', { name: 'Editar com IA' }));
    await waitFor(() =>
      expect(ipc.callIpc).toHaveBeenCalledWith('session.spawn', {
        anchor: { kind: 'workspace', workspaceId: 'w1' },
        harness: 'claude',
        skill: { name: 'instructions', args: part.absPath },
      }),
    );
    expect(await screen.findByTestId('workbench-tab-session:s-parts')).toBeInTheDocument();
    await user.click(screen.getByTestId('workbench-tab-part:workspace:tests'));
    await user.click(await screen.findByRole('button', { name: 'Editar com IA' }));
    await waitFor(() => expect(vi.mocked(ipc.callIpc).mock.calls.filter(([m]) => m === 'session.spawn')).toHaveLength(2));
    // The service answers with the running session, so the tab is focused, not duplicated.
    expect(screen.getAllByTestId('workbench-tab-session:s-parts')).toHaveLength(1);
  });

  it('opens a part right after the current tab, once', async () => {
    const user = userEvent.setup();
    renderScreen();
    await openPart(user, 'workspace:tests');
    await openPart(user, 'workspace:style');
    await user.click(screen.getByTestId('workbench-tab-part:workspace:tests'));
    await openPart(user, 'workspace:style');
    await openPart(user, 'workspace:tests');
    expect(tabIds()).toEqual(['part:workspace:tests', 'part:workspace:style']);
    expect(screen.getAllByText('Acme › Instruções › tests.md').length).toBeGreaterThan(0);
  });

  it('an open tab follows a rename', async () => {
    const user = userEvent.setup();
    renderScreen();
    await openPart(user, 'workspace:tests');
    await user.click(screen.getByTestId('row-actions-instruction-part-row-workspace:tests-btn'));
    await user.click(screen.getByRole('menuitem', { name: 'Renomear' }));
    const field = await screen.findByRole('textbox', { name: 'Novo nome da parte' });
    await waitFor(() => expect(field).toHaveFocus());
    // No click first: without layout the resizable panels take every click for a separator and steal the focus.
    await user.type(field, 'specs{Enter}', { skipClick: true, initialSelectionStart: 0, initialSelectionEnd: 5 });
    expect((await screen.findAllByText('Acme › Instruções › specs.md')).length).toBeGreaterThan(0);
    expect(tabIds()).toHaveLength(1);
  });

  it('a link opens its part right after the current tab, which stays open', async () => {
    const user = userEvent.setup();
    renderScreen();
    await openPart(user, 'workspace:tests');
    await openPart(user, 'workspace:style');
    await user.click(screen.getByTestId('workbench-tab-part:workspace:tests'));
    act(() => emitPartOpen({ ...part, id: 'workspace:deploy', name: 'deploy' } as never));
    await waitFor(() =>
      expect(tabIds()).toEqual(['part:workspace:tests', 'part:workspace:deploy', 'part:workspace:style']),
    );
  });

  it('closes the part tabs of a deleted level', async () => {
    const user = userEvent.setup();
    renderScreen();
    await openPart(user, 'workspace:tests');
    act(() => emitPartsRemoved((p) => p.level.scope === 'workspace'));
    await waitFor(() => expect(tabIds()).toEqual([]));
  });
});

describe('WorkspaceScreen edit reviews', () => {
  const pending = (id: string, name: string) => ({ id, path: `/repos/acme/${name}`, tool: 'Write', requestedAt: 1 });
  const session = (sessionId: string, over: Record<string, unknown> = {}) => ({
    sessionId,
    harness: 'claude',
    conversationId: `conv-${sessionId}`,
    anchor: { kind: 'workspace', workspaceId: 'w1' },
    scopeId: 'w1',
    cwd: '/repos/acme',
    label: `Sessão ${sessionId}`,
    status: 'running',
    browserEnabled: false,
    reviewAvailable: true,
    ...over,
  });

  let list: Array<Record<string, unknown>>;

  beforeEach(() => {
    list = [session('s1'), session('s2')];
    (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'workspace.listDir') return [];
      if (method === 'session.list') return list;
      if (method === 'browser.list') return [];
      if (method === 'review.get') {
        const id = (params as { reviewId: string }).reviewId;
        return { ...pending(id, `${id}.ts`), sessionId: 's1', workspacePath: `${id}.ts`, stale: false, diff: { kind: 'binary', path: id } };
      }
      return undefined;
    });
  });

  /** What main does when a session's state changes: the list is re-read. */
  const update = async (next: Array<Record<string, unknown>>) => {
    list = next;
    await act(() => queryClient.invalidateQueries({ queryKey: ['sessions'] }));
  };

  const openSessionRow = async (sessionId: string) => {
    const user = userEvent.setup();
    await user.click(await screen.findByTestId(`tree-session-${sessionId}`));
    await screen.findByTestId(`workbench-tab-session:${sessionId}`);
    return user;
  };

  const tab = (id: string) => screen.queryByTestId(`workbench-tab-review:${id}`);

  it('opens a new review of the session in front, and focuses it', async () => {
    renderScreen();
    await openSessionRow('s1');
    await update([session('s1', { pendingReviews: [pending('r1', 'a.ts')] }), session('s2')]);
    expect(await screen.findByTestId('workbench-tab-review:r1')).toHaveAttribute('aria-pressed', 'true');
    expect(tab('r1')).toHaveTextContent('Revisão: a.ts');
  });

  it('opens a review of another session of this scope without taking focus', async () => {
    renderScreen();
    await openSessionRow('s2');
    await update([session('s1', { pendingReviews: [pending('r1', 'a.ts')] }), session('s2')]);
    expect(await screen.findByTestId('workbench-tab-review:r1')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('workbench-tab-session:s2')).toHaveAttribute('aria-pressed', 'true');
  });

  it('opens nothing for a session of another scope that has no tab here', async () => {
    renderScreen();
    await screen.findByTestId('tree-session-s1');
    await update([session('s1'), session('s2', { scopeId: 'other', pendingReviews: [pending('r9', 'z.ts')] })]);
    expect(tab('r9')).not.toBeInTheDocument();
  });

  it('does not reopen a closed review by itself, but does from the session row', async () => {
    renderScreen();
    const user = await openSessionRow('s1');
    const waiting = session('s1', { activity: 'needs-input', attention: { kind: 'review', detail: 'a.ts' }, pendingReviews: [pending('r1', 'a.ts')] });
    await update([waiting, session('s2')]);
    await user.click(await screen.findByTestId('workbench-tab-close-review:r1'));
    await update([{ ...waiting, activitySince: 2 }, session('s2')]);
    expect(tab('r1')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('tree-session-s1-review'));
    expect(await screen.findByTestId('workbench-tab-review:r1')).toHaveAttribute('aria-pressed', 'true');
  });

  it('closes the tab when the review ends, moving to the next one, then to the session', async () => {
    renderScreen();
    await openSessionRow('s1');
    await update([session('s1', { pendingReviews: [pending('r1', 'a.ts'), pending('r2', 'b.ts')] }), session('s2')]);
    expect(await screen.findByTestId('workbench-tab-review:r1')).toHaveAttribute('aria-pressed', 'true');
    await update([session('s1', { pendingReviews: [pending('r2', 'b.ts')] }), session('s2')]);
    await waitFor(() => expect(tab('r1')).not.toBeInTheDocument());
    expect(tab('r2')).toHaveAttribute('aria-pressed', 'true');
    await update([session('s1'), session('s2')]);
    await waitFor(() => expect(tab('r2')).not.toBeInTheDocument());
    expect(screen.getByTestId('workbench-tab-session:s1')).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('WorkspaceScreen editor bridge', () => {
  let emit: (event: { sessionId: string; path: string; line?: number }) => void;
  const live = {
    sessionId: 's1', harness: 'claude', conversationId: 'c1', anchor: { kind: 'workspace', workspaceId: 'w1' },
    scopeId: 'w1', cwd: '/repos/acme', label: 'Sessão', status: 'running', browserEnabled: false,
  };

  beforeEach(() => {
    // The reporter is module state and skips what it already sent.
    resetEditorStateReporterForTests();
    (window.api as unknown as { ide: unknown }).ide = {
      onOpenFile: (listener: typeof emit) => {
        emit = listener;
        return () => {};
      },
    };
    (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'workspace.listDir') return [];
      if (method === 'session.list') return [live];
      if (method === 'browser.list') return [];
      if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: 'one\ntwo\nthree' };
      return undefined;
    });
  });

  const selectedLine = (): number => {
    const view = EditorView.findFromDOM(document.querySelector('[data-testid="body-editor"] .cm-editor') as HTMLElement)!;
    return view.state.doc.lineAt(view.state.selection.main.from).number;
  };

  const openSession = async () => {
    const user = userEvent.setup();
    await user.click(await screen.findByTestId('tree-session-s1'));
    await screen.findByTestId('workbench-tab-session:s1');
    return user;
  };

  it('opens the asked file at its line, taking focus when the asking session is in front', async () => {
    renderScreen();
    await openSession();
    act(() => emit({ sessionId: 's1', path: 'a.txt', line: 2 }));
    expect(await screen.findByTestId('workbench-tab-file:a.txt')).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(selectedLine()).toBe(2));
  });

  it('opens it in the background for another session, and reveals when the user goes there', async () => {
    renderScreen();
    const user = await openSession();
    act(() => emit({ sessionId: 'other', path: 'a.txt', line: 3 }));
    const tab = await screen.findByTestId('workbench-tab-file:a.txt');
    expect(tab).toHaveAttribute('aria-pressed', 'false');
    await screen.findByText('three');
    await user.click(tab);
    await waitFor(() => expect(selectedLine()).toBe(3));
  });

  it('reports the open files', async () => {
    renderScreen();
    await openSession();
    act(() => emit({ sessionId: 's1', path: 'a.txt' }));
    await waitFor(() =>
      expect(ipc.callIpc).toHaveBeenCalledWith('ide.setEditorState', {
        workspaceId: 'w1',
        selection: null,
        openFiles: [{ path: 'a.txt', external: false, unsaved: false }],
      }),
    );
  });
});

describe('WorkspaceScreen instructions for a customization', () => {
  const meta = { version: '0.1.0', createdAt: '', updatedAt: '' };
  const tdd = { urn: 'urn:skill:tdd', kind: 'skill' as const, name: 'tdd', description: '', scopes: ['workspace' as const], scopeId: 'w1', metadata: meta, source: { kind: 'workspace' as const }, content: '# Body' };
  const homeTdd = { ...tdd, scopes: ['personal' as const], scopeId: undefined };
  const guideAt = (scope: 'workspace' | 'personal') => ({
    id: `${scope}:tdd`, level: { scope }, name: 'tdd', content: '# Como usar tdd\n', absPath: `/x/${scope}/tdd.md`,
    target: `.air-ide/instructions/tdd.md`, ownerUrn: null, order: null, usedByOthers: 0, type: 'part', owner: { kind: 'instruction' },
  });
  const agentsFile = {
    id: 'det-1', kind: 'instruction', name: 'default', description: 'AGENTS.md', harness: 'claude', scope: 'personal',
    path: '/home/me/AGENTS.md', importable: true, preview: { file: 'AGENTS.md', content: '# rules' },
  };
  let parts: unknown[];
  let detectedFiles: unknown[];

  const respond = (workspace: typeof projectWorkspace | null, skill: unknown) =>
    vi.mocked(ipc.callIpc).mockImplementation(async (method: string) => {
      if (method === 'workspace.getActive') return workspace;
      if (method === 'skill.list') return [skill];
      if (method === 'part.list') return parts;
      if (method === 'detected.list') return detectedFiles;
      if (method === 'guidance.save') {
        parts = [guideAt(workspace === null ? 'personal' : 'workspace')];
        return parts[0];
      }
      if (method === 'detected.import') {
        detectedFiles = [];
        return { entity: { urn: 'urn:instruction:default', kind: 'instruction', name: 'default', scopes: ['personal'], content: '# rules' }, syncReport: [] };
      }
      if (['workspace.listDir', 'session.list', 'browser.list', 'instruction.list', 'agent.list'].includes(method)) return [];
      return undefined;
    });
  const rowOf = () => screen.findByTestId('tree-row-local::urn:skill:tdd');
  const choose = async (user: ReturnType<typeof userEvent.setup>) => {
    // The list remounts once the scope resolves, so a right-click that lands before then is lost: retry until the menu is open.
    await waitFor(async () => {
      fireEvent.contextMenu(await rowOf());
      expect(screen.getByTestId('row-context-menu-instructions')).toBeInTheDocument();
    }, { timeout: 15000 });
    await user.click(screen.getByTestId('row-context-menu-instructions'));
  };
  const calls = (method: string) => vi.mocked(ipc.callIpc).mock.calls.filter(([m]) => m === method);

  beforeEach(() => {
    parts = [];
    detectedFiles = [];
  });

  it('asks where it applies, opens a draft part page, and saving leaves the row saying instruções', async () => {
    const user = userEvent.setup();
    respond(projectWorkspace, tdd);
    renderScreen();
    await choose(user);
    await user.click(await screen.findByRole('button', { name: 'Neste workspace' }));
    expect(await screen.findByTestId('workbench-tab-part:workspace:tdd')).toBeInTheDocument();
    expect(screen.getByTestId('page-status')).toHaveTextContent('Ainda não salvo');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls('guidance.save')).toHaveLength(1));
    expect(calls('guidance.save')[0]![1]).toMatchObject({ level: { scope: 'workspace' }, name: 'tdd', seed: { kind: 'instruction', scopes: ['workspace'], scopeId: 'w1' } });
    await waitFor(() => expect(within(screen.getByTestId('tree-row-local::urn:skill:tdd')).getByRole('button', { name: 'instruções' })).toBeInTheDocument());
    fireEvent.contextMenu(screen.getByTestId('tree-row-local::urn:skill:tdd'));
    expect(await screen.findByTestId('row-context-menu-instructions')).toHaveTextContent('Abrir instruções');
  });

  it('Global writes it into Global\'s instruction', async () => {
    const user = userEvent.setup();
    respond(projectWorkspace, tdd);
    renderScreen();
    await choose(user);
    await user.click(await screen.findByRole('button', { name: 'Global' }));
    expect(await screen.findByTestId('workbench-tab-part:personal:tdd')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(calls('guidance.save')[0]![1]).toMatchObject({ level: { scope: 'personal' }, seed: { scopes: ['personal'] } }));
  });

  it('at Início there is no choice to make', async () => {
    const user = userEvent.setup();
    respond(null, homeTdd);
    renderScreen();
    await choose(user);
    expect(await screen.findByTestId('workbench-tab-part:personal:tdd')).toBeInTheDocument();
    expect(screen.queryByTestId('guide-level-dialog')).not.toBeInTheDocument();
  });

  it('Abrir instruções opens the part that exists, not a new draft', async () => {
    const user = userEvent.setup();
    parts = [guideAt('workspace')];
    respond(projectWorkspace, tdd);
    renderScreen();
    // The list remounts once the scope resolves, which swallows an early click: click again until the tab is there.
    await waitFor(async () => {
      await user.click(within(await rowOf()).getByRole('button', { name: 'instruções' }));
      expect(screen.getByTestId('workbench-tab-part:workspace:tdd')).toBeInTheDocument();
    }, { timeout: 15000 });
    expect(screen.getByTestId('page-status')).toHaveTextContent('Salvo');
    expect(screen.queryByTestId('guide-level-dialog')).not.toBeInTheDocument();
  });

  describe('a level with a file of a channel the app has not imported', () => {
    beforeEach(() => {
      detectedFiles = [agentsFile];
    });

    it('asks to import it first, and does nothing when refused', async () => {
      const user = userEvent.setup();
      respond(null, homeTdd);
      renderScreen();
      await choose(user);
      const dialog = await screen.findByTestId('guide-import-dialog');
      expect(dialog).toHaveTextContent('AGENTS.md');
      await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
      await waitFor(() => expect(screen.queryByTestId('guide-import-dialog')).not.toBeInTheDocument());
      expect(calls('detected.import')).toHaveLength(0);
      expect(screen.queryByTestId('workbench-tab-part:personal:tdd')).not.toBeInTheDocument();
    });

    it('imports it, then goes on to the draft', async () => {
      const user = userEvent.setup();
      respond(null, homeTdd);
      renderScreen();
      await choose(user);
      await user.click(await screen.findByRole('button', { name: 'Importar e continuar' }));
      await waitFor(() => expect(calls('detected.import')).toHaveLength(1));
      expect(await screen.findByTestId('workbench-tab-part:personal:tdd')).toBeInTheDocument();
    });
  });
  describe('drawing tabs', () => {
    const tree: Record<string, Array<{ name: string; kind: 'file' | 'dir' }>> = {
      '': [{ name: 'daily', kind: 'dir' }],
      daily: [{ name: 'a.excalidraw.svg', kind: 'file' }],
    };
    const respondNotes = () =>
      (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
        const p = (params ?? {}) as Record<string, string>;
        if (method === 'workspace.getActive') return projectWorkspace;
        if (method === 'notes.list') return tree[p['dir'] ?? ''] ?? [];
        if (method === 'notes.rename') return { path: p['newName'] };
        if (method === 'notes.trash') return { failed: [] };
        return undefined;
      });
    const drawingTab = () => screen.queryByTestId(/^workbench-tab-drawing:/);
    const openDrawing = async (user: ReturnType<typeof userEvent.setup>) => {
      respondNotes();
      renderScreen();
      await user.click(await screen.findByTestId('explorer-view-notes'));
      await user.click(await screen.findByTestId('note-row-daily'));
      await user.click(await screen.findByTestId('note-row-daily/a.excalidraw.svg'));
      await screen.findByTestId('drawing-mock');
    };
    beforeEach(() => {
      drawingMock.result = true;
      drawingMock.saves = [];
      drawingMock.instances = 0;
    });
    afterEach(() => vi.useRealTimers());

    it('opens the same drawing once', async () => {
      const user = userEvent.setup();
      await openDrawing(user);
      await user.click(screen.getByTestId('note-row-daily/a.excalidraw.svg'));
      expect(screen.getAllByTestId('drawing-mock')).toHaveLength(1);
    });

    it('follows a renamed folder: same mounted instance, new path', async () => {
      const user = userEvent.setup();
      await openDrawing(user);
      const before = screen.getByTestId('drawing-mock').dataset['instance'];
      await user.hover(screen.getByTestId('note-row-daily'));
      await user.click(screen.getByRole('button', { name: 'Renomear daily' }));
      const input = screen.getByRole('textbox', { name: 'Nome' });
      await user.clear(input);
      // skipClick: the resizable panels' pointer handling hijacks focus without layout.
      await user.type(input, 'diario{Enter}', { skipClick: true });
      await waitFor(() => expect(screen.getByTestId('drawing-mock')).toHaveAttribute('data-path', 'diario/a.excalidraw.svg'));
      expect(screen.getByTestId('drawing-mock').dataset['instance']).toBe(before);
    });

    it('saves a dirty drawing silently when its tab closes', async () => {
      const user = userEvent.setup();
      await openDrawing(user);
      await user.click(screen.getByTestId('drawing-mock-dirty'));
      await user.click(screen.getByLabelText(/^Fechar a\.excalidraw\.svg/));
      await waitFor(() => expect(drawingTab()).not.toBeInTheDocument());
      expect(drawingMock.saves).toEqual(['daily/a.excalidraw.svg']);
      expect(screen.queryByTestId('unsaved-dialog')).not.toBeInTheDocument();
    });

    it('asks, naming the file, only when that save fails', async () => {
      const user = userEvent.setup();
      await openDrawing(user);
      drawingMock.result = false;
      await user.click(screen.getByTestId('drawing-mock-dirty'));
      await user.click(screen.getByLabelText(/^Fechar a\.excalidraw\.svg/));
      expect(await screen.findByTestId('unsaved-dialog')).toHaveTextContent('a.excalidraw.svg');
      await user.click(screen.getByTestId('unsaved-cancel-btn'));
      expect(drawingTab()).toBeInTheDocument();
    });

    it('saves a dirty drawing before a scope switch goes ahead', async () => {
      const user = userEvent.setup();
      await openDrawing(user);
      await user.click(screen.getByTestId('drawing-mock-dirty'));
      await expect(confirmDiscardUnsavedTabs()).resolves.toBe(true);
      expect(drawingMock.saves).toEqual(['daily/a.excalidraw.svg']);
      expect(screen.queryByTestId('unsaved-dialog')).not.toBeInTheDocument();
    });

    it.each([
      ['the drawing', 'note-row-daily/a.excalidraw.svg', 'Excluir a.excalidraw.svg'],
      ['its folder', 'note-row-daily', 'Excluir daily'],
    ])('hides the tab while deleting %s can be undone, and closes it once the window ends', async (_what, row, label) => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      await openDrawing(user);
      await user.hover(screen.getByTestId(row));
      await user.click(screen.getByRole('button', { name: label }));
      await waitFor(() => expect(drawingTab()).not.toBeInTheDocument());
      await user.click(screen.getByRole('button', { name: 'Desfazer' }));
      await waitFor(() => expect(drawingTab()).toBeInTheDocument());
      await user.hover(screen.getByTestId(row));
      await user.click(screen.getByRole('button', { name: label }));
      await act(() => vi.advanceTimersByTimeAsync(6000));
      await waitFor(() => expect(screen.queryByTestId('drawing-mock')).not.toBeInTheDocument());
      expect(drawingTab()).not.toBeInTheDocument();
    });
  });
});

// Closing a session's tab ends the session, behind a 6 s undo.
describe('WorkspaceScreen — closing a session tab', () => {
  type Sessions = Array<Record<string, unknown> & { sessionId: string }>;
  let sessions: Sessions;
  let user: ReturnType<typeof userEvent.setup>;
  let replaced: ((event: unknown) => void) | undefined;
  let originalOnReplaced: typeof window.api.session.onReplaced;

  const session = (sessionId: string, scopeId: string | null = 'w1') => ({
    sessionId,
    conversationId: `conv-${sessionId}`,
    harness: 'claude',
    anchor: scopeId === null ? { kind: 'personal' } : { kind: 'workspace', workspaceId: scopeId },
    scopeId,
    cwd: '/repos/acme',
    label: sessionId,
    status: 'running',
  });

  const serve = (extra: Record<string, unknown> = {}): void => {
    (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
      if (method in extra) return extra[method];
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'workspace.list') return [projectWorkspace, { id: 'w2', name: 'site', rootPath: '/repos/site', createdAt: '' }];
      if (method === 'workspace.listDir') return [];
      if (method === 'session.list') return sessions.map((s) => ({ ...s }));
      const id = (params as { sessionId?: string } | undefined)?.sessionId;
      if (method === 'session.kill') sessions = sessions.map((s) => (s.sessionId === id ? { ...s, status: 'exited' } : s));
      if (method === 'session.remove') sessions = sessions.filter((s) => s.sessionId !== id);
      return undefined;
    });
  };

  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    queryClient.clear();
    sessions = [session('s1'), session('s2'), session('s3')];
    replaced = undefined;
    originalOnReplaced = window.api.session.onReplaced;
    window.api.session.onReplaced = ((callback: (event: unknown) => void) => {
      replaced = callback;
      return () => {};
    }) as typeof window.api.session.onReplaced;
    serve();
  });

  afterEach(async () => {
    cleanup();
    await act(async () => {
      await vi.runOnlyPendingTimersAsync();
    });
    window.api.session.onReplaced = originalOnReplaced;
    vi.useRealTimers();
  });

  const tab = (id: string) => screen.queryByTestId(`workbench-tab-session:${id}`);
  const open = async (...ids: string[]): Promise<void> => {
    for (const id of ids) {
      await user.click(await screen.findByTestId(`tree-session-${id}`));
      await screen.findByTestId(`workbench-tab-session:${id}`);
    }
  };
  const close = (id: string) => user.click(screen.getByTestId(`workbench-tab-close-session:${id}`));
  const tabMenu = async (id: string, key: string): Promise<void> => {
    fireEvent.contextMenu(screen.getByTestId(`workbench-tab-session:${id}`));
    await user.click(await screen.findByTestId(`row-context-menu-${key}`));
  };
  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  const callsTo = (method: string) => (ipc.callIpc as ReturnType<typeof vi.fn>).mock.calls.filter(([m]) => m === method);
  const killed = () => callsTo('session.kill').map(([, params]) => (params as { sessionId: string }).sessionId);

  it('labels the close action "Fechar" for a running session', async () => {
    renderScreen();
    await open('s1');
    expect(screen.getByTestId('workbench-tab-close-session:s1')).toHaveAttribute('aria-label', expect.stringContaining('Fechar'));
  });

  it.each([
    ['×', () => close('s1')],
    ['⌘W', async () => act(() => dispatchMenuCommand('close-tab'))],
    ['Fechar in the tab menu', () => tabMenu('s1', 'tab-close')],
  ])('%s ends a running session after the undo window', async (_name, gesture) => {
    renderScreen();
    await open('s1');
    await gesture();
    expect(tab('s1')).toBeNull();
    expect(await screen.findByText('Sessão encerrada')).toBeInTheDocument();
    expect(killed()).toEqual([]);
    await advance(6100);
    expect(killed()).toEqual(['s1']);
  });

  it('Desfazer brings the tab back, in front, with no kill', async () => {
    renderScreen();
    await open('s1', 's2');
    await close('s2');
    await user.click(await screen.findByTestId('toast-action'));
    expect(tab('s2')).toHaveAttribute('aria-pressed', 'true');
    await advance(7000);
    expect(killed()).toEqual([]);
  });

  it('opening the session from its row is the same as Desfazer', async () => {
    renderScreen();
    await open('s1');
    await close('s1');
    await user.click(screen.getByTestId('tree-session-s1'));
    expect(tab('s1')).toHaveAttribute('aria-pressed', 'true');
    await advance(7000);
    expect(killed()).toEqual([]);
  });

  it.each([
    ['w2', 'Sessão encerrada em site'],
    [null, 'Sessão encerrada no Início'],
  ])('names the scope of a session from elsewhere (%s)', async (scopeId, message) => {
    sessions = [session('far', scopeId)];
    renderScreen();
    await open('far');
    await close('far');
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it('Fechar outras ends several with one toast', async () => {
    sessions = [session('s1'), session('s2'), session('s3'), session('s4')];
    renderScreen();
    await open('s1', 's2', 's3', 's4');
    await tabMenu('s4', 'tab-close-others');
    expect(await screen.findByText('3 sessões encerradas')).toBeInTheDocument();
    await advance(6100);
    expect(killed()).toEqual(['s1', 's2', 's3']);
    expect(tab('s4')).not.toBeNull();
  });

  it('Fechar salvas leaves running sessions open', async () => {
    renderScreen();
    await open('s1', 's2');
    await tabMenu('s2', 'tab-close-saved');
    await advance(7000);
    expect(tab('s1')).not.toBeNull();
    expect(tab('s2')).not.toBeNull();
    expect(killed()).toEqual([]);
  });

  it('ends a session session.list does not know yet', async () => {
    sessions = [];
    serve({ 'session.spawn': { ...session('new'), outputBuffer: '' } });
    renderScreen();
    await user.click(await screen.findByTestId('workspace-sessions-new'));
    await screen.findByTestId('workbench-tab-session:new');
    await close('new');
    await advance(6100);
    expect(killed()).toEqual(['new']);
  });

  it('only closes the tab of an ended session', async () => {
    renderScreen();
    await open('s1');
    await user.click(screen.getByTestId('row-actions-tree-session-s1-btn'));
    await user.click(await screen.findByTestId('row-context-menu-stop'));
    await screen.findByTestId('sessions-filter-exited');
    await close('s1');
    await advance(7000);
    expect(killed()).toEqual(['s1']);
    expect(screen.queryByText('Sessão encerrada')).toBeNull();
  });

  it('only closes the tab of an external session', async () => {
    serve({
      'externalSession.state': {
        consent: 'exact',
        sessions: [{ id: 'ext', harness: 'claude', cwd: '/x', label: 'x', title: 'outside work', closed: false, precision: 'measured', lastEventAt: 1 }],
      },
    });
    renderScreen();
    await user.click(await screen.findByTestId('tree-external-session-ext'));
    await user.click(await screen.findByTestId('workbench-tab-close-external:ext'));
    expect(screen.queryByTestId('workbench-tab-external:ext')).toBeNull();
    await advance(7000);
    expect(killed()).toEqual([]);
    expect(screen.queryByText('Sessão encerrada')).toBeNull();
  });

  it('Apagar from the list closes the tab without a second close', async () => {
    renderScreen();
    await open('s1');
    await user.click(screen.getByTestId('row-actions-tree-session-s1-btn'));
    await user.click(await screen.findByTestId('row-context-menu-stop'));
    await user.click(await screen.findByTestId('sessions-filter-exited'));
    await user.click(await screen.findByTestId('row-actions-tree-session-s1-btn'));
    await user.click(await screen.findByTestId('row-context-menu-remove'));
    await advance(6100);
    expect(tab('s1')).toBeNull();
    expect(killed()).toEqual(['s1']);
    expect(screen.queryByText('Sessão encerrada')).toBeNull();
  });

  it('closing another tab meanwhile never focuses the hidden one', async () => {
    renderScreen();
    await open('s2', 's1');
    await close('s1');
    await open('s3');
    await close('s3');
    expect(tab('s2')).toHaveAttribute('aria-pressed', 'true');
  });

  it('Fechar outras during the window kills the pending session once', async () => {
    renderScreen();
    await open('s1', 's2', 's3');
    await close('s1');
    await tabMenu('s3', 'tab-close-others');
    await advance(7000);
    expect(killed()).toEqual(['s1', 's2']);
  });

  it('going to Início ends the pending session and no other', async () => {
    renderScreen();
    await open('s1', 's2');
    await close('s1');
    act(() => dispatchMenuCommand('close-workspace'));
    await waitFor(() => expect(callsTo('workspace.goHome')).toHaveLength(1));
    expect(killed()).toEqual(['s1']);
  });

  it('does not save a closing session among the open editors', async () => {
    renderScreen();
    await open('s1', 's2');
    await close('s1');
    await advance(500);
    const last = callsTo('openEditors.save').at(-1)?.[1] as { tabs: Array<{ id: string }> };
    expect(last.tabs.map((t) => t.id)).toEqual(['session:s2']);
  });

  it('confirmQuit ends the pending session before resolving', async () => {
    renderScreen();
    await open('s1');
    await close('s1');
    await act(async () => {
      expect(await confirmQuit()).toBe(true);
    });
    expect(killed()).toEqual(['s1']);
  });

  it('/clear during the window ends the fresh session, with no tab for it', async () => {
    renderScreen();
    await open('s1');
    await close('s1');
    sessions = [...sessions, session('s9')];
    act(() => replaced!({ oldSessionId: 's1', session: session('s9') }));
    expect(tab('s9')).toBeNull();
    await advance(6100);
    expect(killed()).toEqual(['s9']);
    expect(tab('s9')).toBeNull();
  });
});

describe('Workspace management tab', () => {
  const listed = (over: Record<string, unknown> = {}) => ({ ...projectWorkspace, missingFolders: [] as string[], ...over });
  const other = { id: 'w2', name: 'loja', rootPath: '/repos/loja', createdAt: '', missingFolders: ['/repos/loja'] };

  const mockWorkspaces = (list: () => unknown[], startupMissing: string | null = null): void => {
    (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string, params: unknown) => {
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'workspace.list') return list();
      if (method === 'workspace.takeStartupMissing') return startupMissing;
      if (method === 'workspace.listDir') return appsTree(params);
      if (method === 'workspace.readFile') return { previewable: true, kind: 'text', truncated: false, content: 'hi' };
      if (method === 'session.list' || method === 'browser.list') return [];
      return undefined;
    });
  };

  it('opens once, is titled with the name and follows a rename', async () => {
    let name = 'Acme';
    mockWorkspaces(() => [listed({ name })]);
    renderScreen();
    await screen.findByTestId('workspace-files-panel');
    act(() => openWorkspaceManage('w1'));
    act(() => openWorkspaceManage('w1'));
    expect(screen.getAllByTestId('workbench-tab-workspace:w1')).toHaveLength(1);
    await waitFor(() => expect(screen.getByTestId('workbench-tab-workspace:w1')).toHaveTextContent('Acme'));
    expect(await screen.findByTestId('workspace-manage')).toBeInTheDocument();
    name = 'Store';
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(screen.getByTestId('workbench-tab-workspace:w1')).toHaveTextContent('Store'));
  });

  it('closes when its workspace leaves the list', async () => {
    let list: unknown[] = [listed(), other];
    mockWorkspaces(() => list);
    renderScreen();
    await screen.findByTestId('workspace-files-panel');
    act(() => openWorkspaceManage('w2'));
    await screen.findByTestId('workbench-tab-workspace:w2');
    list = [listed()];
    await act(() => queryClient.invalidateQueries());
    await waitFor(() => expect(screen.queryByTestId('workbench-tab-workspace:w2')).not.toBeInTheDocument());
  });

  it('opens at startup for the workspace that could not reopen', async () => {
    mockWorkspaces(() => [listed(), other], 'w2');
    renderScreen();
    expect(await screen.findByTestId('workbench-tab-workspace:w2')).toHaveAttribute('aria-pressed', 'true');
  });

  it('is where history goes for a workspace with a missing folder, keeping the open tabs', async () => {
    const user = userEvent.setup();
    mockWorkspaces(() => [listed(), other]);
    renderScreen();
    await openFolderFile(user, 'a.md');
    await screen.findByTestId('workbench-tab-file:apps/a.md');
    pushWorkspaceHistoryEntry({ workspaceId: 'w2', activeTabId: 'overview' });
    pushWorkspaceHistoryEntry({ workspaceId: 'w1', activeTabId: 'file:apps/a.md' });
    await act(async () => {
      await navigateWorkspaceHistory('back');
    });
    expect(await screen.findByTestId('workbench-tab-workspace:w2')).toBeInTheDocument();
    expect(screen.getByTestId('workbench-tab-file:apps/a.md')).toBeInTheDocument();
    expect(ipc.callIpc).not.toHaveBeenCalledWith('workspace.switchTo', expect.anything());
  });

  it('does not ask about terminals a caller already asked about', async () => {
    (ipc.callIpc as ReturnType<typeof vi.fn>).mockImplementation(async (method: string) => {
      if (method === 'workspace.getActive') return projectWorkspace;
      if (method === 'terminal.list') return [{ terminalId: 't1', workspaceId: 'w1', status: 'running', name: 'zsh', folder: '/repos/acme', relCwd: '', kind: 'shell' }];
      if (method === 'session.list' || method === 'browser.list' || method === 'workspace.listDir') return [];
      return undefined;
    });
    renderScreen();
    await waitFor(() => expect(ipc.callIpc).toHaveBeenCalledWith('terminal.list'));
    await act(async () => {});
    await act(async () => {
      await expect(confirmDiscardUnsavedTabs({ terminalsConfirmed: true })).resolves.toBe(true);
    });
    expect(screen.queryByText('Encerrar terminais?')).not.toBeInTheDocument();
  });
});
