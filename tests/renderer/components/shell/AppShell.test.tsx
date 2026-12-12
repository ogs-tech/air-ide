import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppShell } from '../../../../src/renderer/components/shell/AppShell.js';
import { dispatchMenuCommand } from '../../../../src/renderer/lib/menu-commands.js';
import { registerConfigOpener } from '../../../../src/renderer/lib/workspace-area-store.js';
import { openManualTab } from '../../../../src/renderer/lib/browser-tabs-store.js';
import { registerUnsavedTabsGuard } from '../../../../src/renderer/lib/workspace-tabs-guard.js';
import { fail, mockApi, ok, renderWithShell, type CallSpy } from '../../test-utils.js';

vi.mock('../../../../src/renderer/lib/browser-tabs-store.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../src/renderer/lib/browser-tabs-store.js')>()),
  openManualTab: vi.fn(async () => {}),
}));

let call: CallSpy;
beforeEach(() => {
  call = mockApi();
  call.mockImplementation(async (method: string) => {
    if (method === 'workspace.list') return ok([]);
    if (method === 'workspace.getActive') return ok(undefined);
    return ok({ ui: { theme: 'light' }, adapters: { claude: { enabled: true } }, language: 'off' });
  });
});

describe('AppShell', () => {
  it('renders TopNav, the given children, and the global status bar', () => {
    renderWithShell(
      <AppShell>
        <div data-testid="screen" />
      </AppShell>,
    );
    expect(screen.getByTestId('app-shell')).toBeInTheDocument();
    expect(screen.getByTestId('screen')).toBeInTheDocument();
    expect(screen.queryByTestId('nav-settings')).not.toBeInTheDocument();
    expect(screen.getByTestId('status-bar')).toBeInTheDocument();
    // getActive is still loading here: nothing is known to be the current page yet.
    expect(screen.getByTestId('nav-home')).not.toHaveAttribute('aria-current');
  });

  it('opens the Config view via the open-settings menu command', async () => {
    const opener = vi.fn();
    registerConfigOpener(opener);
    renderWithShell(
      <AppShell>
        <div data-testid="screen" />
      </AppShell>,
    );
    act(() => dispatchMenuCommand('open-settings'));
    expect(opener).toHaveBeenCalledOnce();
    registerConfigOpener(null);
  });

  it('opens the command palette when the menu asks for it', async () => {
    renderWithShell(
      <AppShell>
        <div data-testid="screen" />
      </AppShell>,
    );
    act(() => dispatchMenuCommand('command-palette'));
    expect(screen.getByTestId('command-palette')).toBeInTheDocument();
  });
});

describe('AppShell external links', () => {
  it('opens a URL pushed by main in the embedded browser and unsubscribes on unmount', async () => {
    const unsubscribe = vi.fn();
    let push: (url: string) => void = () => undefined;
    (window.api.externalLink.onOpen as ReturnType<typeof vi.fn>).mockImplementation((listener: (url: string) => void) => {
      push = listener;
      return unsubscribe;
    });
    const { unmount } = renderWithShell(
      <AppShell>
        <div />
      </AppShell>,
    );
    push('https://login.test/oauth');
    push('file:///etc/passwd');
    expect(openManualTab).toHaveBeenCalledTimes(1);
    expect(openManualTab).toHaveBeenCalledWith('https://login.test/oauth');
    unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });
});

describe('AppShell home button', () => {
  const ACME = { id: 'w1', name: 'Acme', rootPath: '/repos/acme', createdAt: '' };

  afterEach(() => registerUnsavedTabsGuard(null));

  function renderInWorkspace(goHomeResult: unknown = ok(null)) {
    call.mockImplementation(async (method: string) => {
      if (method === 'workspace.list') return ok([ACME]);
      if (method === 'workspace.getActive') return ok(ACME);
      if (method === 'workspace.goHome') return goHomeResult;
      return ok({ ui: { theme: 'light' }, adapters: { claude: { enabled: true } }, language: 'off' });
    });
    renderWithShell(
      <AppShell>
        <div />
      </AppShell>,
    );
    return waitFor(() => expect(screen.getByTestId('context-switcher')).toHaveTextContent('Acme'));
  }

  const wentHome = () => call.mock.calls.some(([method]) => method === 'workspace.goHome');

  it('goes home through the header button', async () => {
    await renderInWorkspace();
    await userEvent.click(screen.getByTestId('nav-home'));
    await waitFor(() => expect(wentHome()).toBe(true));
  });

  it('stays in the workspace when discarding unsaved tabs is declined', async () => {
    const guard = vi.fn(async () => false);
    registerUnsavedTabsGuard(guard);
    await renderInWorkspace();
    await userEvent.click(screen.getByTestId('nav-home'));
    await waitFor(() => expect(guard).toHaveBeenCalled());
    expect(wentHome()).toBe(false);
  });

  it('shows a toast when going home fails', async () => {
    await renderInWorkspace(fail('io', 'disk gone'));
    await userEvent.click(screen.getByTestId('nav-home'));
    expect(await screen.findByText('disk gone')).toBeInTheDocument();
  });
});
