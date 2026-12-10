import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserPane } from '../../../src/renderer/components/BrowserPane.js';
import { mockApi, ok, renderWithShell, type CallSpy } from '../test-utils.js';
import { registerBrowserWorkbenchOpener, focusManualTab, getBrowserTabsSnapshot, resetBrowserTabsForTests } from '../../../src/renderer/lib/browser-tabs-store.js';
import { DEVTOOLS_WIDTH_KEY } from '../../../src/renderer/lib/devtools-width-store.js';
const renderWithQuery = renderWithShell;

class MockResizeObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  constructor(_callback: () => void) {}
}

let call: CallSpy;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', MockResizeObserver);
  call = mockApi();
  call.mockImplementation(async (method: string) =>
    method === 'profile.list'
      ? ok({ profiles: [{ id: 'default', name: 'Padrão' }, { id: 'work', name: 'Trabalho' }], newTabProfileId: 'default' })
      : method === 'browser.toggleDevTools'
        ? ok({ open: true })
        : ok(null),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetBrowserTabsForTests();
  localStorage.clear();
});

describe('<BrowserPane>', () => {
  it('renders an address bar and the view-region placeholder', () => {
    renderWithQuery(<BrowserPane tabId="tab-1" />);
    expect(screen.getByTestId('browser-address-bar')).toBeInTheDocument();
    expect(screen.getByTestId('browser-view-region')).toBeInTheDocument();
  });

  it('seeds the address bar from browser.status on mount', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'browser.status') return ok({ url: 'https://example.com/docs' });
      return ok(null);
    });

    renderWithQuery(<BrowserPane tabId="tab-1" />);

    await waitFor(() =>
      expect(screen.getByTestId('browser-address-bar')).toHaveValue('https://example.com/docs'),
    );
  });

  it('reports its bounds to browser.setBounds on mount', async () => {
    renderWithQuery(<BrowserPane tabId="tab-1" />);
    await waitFor(() =>
      expect(call).toHaveBeenCalledWith('browser.setBounds', {
        tabId: 'tab-1',
        bounds: { x: 0, y: 0, width: 0, height: 0 },
      }),
    );
  });

  it('pressing Enter navigates to the typed address, adding https:// when no scheme is given', async () => {
    const user = userEvent.setup();
    renderWithQuery(<BrowserPane tabId="tab-1" />);

    const addressBar = screen.getByTestId('browser-address-bar');
    await user.type(addressBar, 'example.com{Enter}');

    await waitFor(() =>
      expect(call).toHaveBeenCalledWith('browser.navigate', { tabId: 'tab-1', url: 'https://example.com' }),
    );
  });

  it('leaves an address that already has a scheme untouched', async () => {
    const user = userEvent.setup();
    renderWithQuery(<BrowserPane tabId="tab-1" />);

    const addressBar = screen.getByTestId('browser-address-bar');
    await user.type(addressBar, 'http://localhost:3000{Enter}');

    await waitFor(() =>
      expect(call).toHaveBeenCalledWith('browser.navigate', { tabId: 'tab-1', url: 'http://localhost:3000' }),
    );
  });

  it('does not navigate on an empty address', async () => {
    const user = userEvent.setup();
    renderWithQuery(<BrowserPane tabId="tab-1" />);

    await user.type(screen.getByTestId('browser-address-bar'), '{Enter}');

    expect(call).not.toHaveBeenCalledWith('browser.navigate', expect.anything());
  });

  describe('profile pill', () => {
    beforeEach(() => {
      registerBrowserWorkbenchOpener(vi.fn());
      focusManualTab('tab-1');
    });

    it('shows the tab profile and reopens the tab in another one with an undo toast', async () => {
      const user = userEvent.setup();
      renderWithQuery(<BrowserPane tabId="tab-1" />);
      await user.click(await screen.findByTestId('browser-profile-pill'));
      await user.click(screen.getByTestId('browser-profile-option-work'));

      await waitFor(() => expect(call).toHaveBeenCalledWith('browser.setTabProfile', { tabId: 'tab-1', profileId: 'work' }));
      expect(await screen.findByText(/Aba reaberta como Trabalho/)).toBeInTheDocument();
      expect(getBrowserTabsSnapshot().tabs[0]?.profileId).toBe('work');

      await user.click(screen.getByTestId('toast-action'));
      await waitFor(() => expect(call).toHaveBeenCalledWith('browser.setTabProfile', { tabId: 'tab-1', profileId: 'default' }));
    });

    it('re-reports the bounds after the profile changes, because the view is new', async () => {
      const user = userEvent.setup();
      renderWithQuery(<BrowserPane tabId="tab-1" />);
      await waitFor(() => expect(call).toHaveBeenCalledWith('browser.setBounds', expect.anything()));
      const before = call.mock.calls.filter(([m]) => m === 'browser.setBounds').length;
      await user.click(await screen.findByTestId('browser-profile-pill'));
      await user.click(screen.getByTestId('browser-profile-option-work'));
      await waitFor(() => expect(call.mock.calls.filter(([m]) => m === 'browser.setBounds').length).toBeGreaterThan(before));
    });
  });

  describe('DevTools dock', () => {
    const rects = (): void => {
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
        const id = this.getAttribute('data-testid');
        if (id === 'browser-view-region') return { x: 0, y: 40, width: 570, height: 500 } as DOMRect;
        if (id === 'browser-body') return { x: 0, y: 40, width: 1000, height: 500 } as DOMRect;
        if (id === 'browser-devtools-region') return { x: 580, y: 40, width: 420, height: 500 } as DOMRect;
        return { x: 0, y: 0, width: 0, height: 0 } as DOMRect;
      });
    };

    it('toggle opens DevTools through the IPC and shows the dock, reporting both regions', async () => {
      rects();
      const user = userEvent.setup();
      renderWithQuery(<BrowserPane tabId="tab-1" />);
      expect(screen.queryByTestId('browser-devtools-region')).toBeNull();

      await user.click(screen.getByTestId('browser-devtools-toggle'));

      expect(call).toHaveBeenCalledWith('browser.toggleDevTools', { tabId: 'tab-1', open: true });
      expect(await screen.findByTestId('browser-devtools-region')).toBeInTheDocument();
      await waitFor(() =>
        expect(call).toHaveBeenCalledWith('browser.setDevToolsBounds', { tabId: 'tab-1', bounds: { x: 580, y: 40, width: 420, height: 500 } }),
      );
      expect(call).toHaveBeenCalledWith('browser.setBounds', { tabId: 'tab-1', bounds: { x: 0, y: 40, width: 570, height: 500 } });
    });

    it('closing zeroes the DevTools bounds and removes the dock', async () => {
      rects();
      const user = userEvent.setup();
      renderWithQuery(<BrowserPane tabId="tab-1" />);
      await user.click(screen.getByTestId('browser-devtools-toggle'));
      await screen.findByTestId('browser-devtools-region');
      call.mockImplementation(async (m: string) => (m === 'browser.toggleDevTools' ? ok({ open: false }) : ok(null)));
      await user.click(screen.getByTestId('browser-devtools-toggle'));
      await waitFor(() => expect(screen.queryByTestId('browser-devtools-region')).toBeNull());
      expect(call).toHaveBeenCalledWith('browser.setDevToolsBounds', { tabId: 'tab-1', bounds: { x: 0, y: 0, width: 0, height: 0 } });
    });

    it('F12 toggles DevTools while the pane is on screen', async () => {
      rects();
      renderWithQuery(<BrowserPane tabId="tab-1" />);
      await waitFor(() => expect(call).toHaveBeenCalledWith('browser.setBounds', expect.anything()));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F12' }));
      await waitFor(() => expect(call).toHaveBeenCalledWith('browser.toggleDevTools', { tabId: 'tab-1', open: true }));
    });

    it('⌘⌥I toggles DevTools too', async () => {
      rects();
      renderWithQuery(<BrowserPane tabId="tab-1" />);
      await waitFor(() => expect(call).toHaveBeenCalledWith('browser.setBounds', expect.anything()));
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyI', key: 'i', metaKey: true, altKey: true }));
      await waitFor(() => expect(call).toHaveBeenCalledWith('browser.toggleDevTools', { tabId: 'tab-1', open: true }));
    });

    it('ignores the shortcut while the pane is hidden (zero-size region)', async () => {
      renderWithQuery(<BrowserPane tabId="tab-1" />);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F12' }));
      await new Promise((r) => setTimeout(r, 20));
      expect(call).not.toHaveBeenCalledWith('browser.toggleDevTools', expect.anything());
    });

    it('dragging the divider resizes the dock within limits and remembers the width', async () => {
      rects();
      const user = userEvent.setup();
      renderWithQuery(<BrowserPane tabId="tab-1" />);
      await user.click(screen.getByTestId('browser-devtools-toggle'));
      const divider = await screen.findByTestId('browser-devtools-divider');
      fireEvent.mouseDown(divider, { clientX: 575 });
      fireEvent.mouseMove(window, { clientX: 475 });
      fireEvent.mouseUp(window);
      // the dock grew by 100px relative to its 420px start: 520, inside [280, 70% of the 1000px row]
      expect(screen.getByTestId('browser-devtools-region')).toHaveStyle({ width: '520px' });
      expect(localStorage.getItem(DEVTOOLS_WIDTH_KEY)).toBe('520');

      fireEvent.mouseDown(divider, { clientX: 475 });
      fireEvent.mouseMove(window, { clientX: -4000 });
      fireEvent.mouseUp(window);
      expect(screen.getByTestId('browser-devtools-region')).toHaveStyle({ width: '700px' });
    });

    it('restores a stored width, clamped to the window', async () => {
      rects();
      localStorage.setItem(DEVTOOLS_WIDTH_KEY, '5000');
      const user = userEvent.setup();
      renderWithQuery(<BrowserPane tabId="tab-1" />);
      await user.click(screen.getByTestId('browser-devtools-toggle'));
      expect(await screen.findByTestId('browser-devtools-region')).toHaveStyle({ width: '700px' });
    });
  });
});
