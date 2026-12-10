import { describe, it, expect, vi } from 'vitest';
import type { WritableFileSystemPort } from '../../../../src/main/application/ports/writable-filesystem-port.js';
import { session } from 'electron';
import { EmbeddedBrowserAdapter } from '../../../../src/main/infrastructure/browser/embedded-browser-adapter.js';

const { MockWebContentsView, partitions } = vi.hoisted(() => {
  class MockWebContents {
    loadURL = vi.fn().mockResolvedValue(undefined);
    getURL = vi.fn().mockReturnValue('about:blank');
    isDestroyed = vi.fn().mockReturnValue(false);
    close = vi.fn();
    setDevToolsWebContents = vi.fn();
    openDevTools = vi.fn();
    closeDevTools = vi.fn();
  }

  class MockWebContentsView {
    static instances: MockWebContentsView[] = [];
    webContents = new MockWebContents();
    setBounds = vi.fn();
    constructor(public readonly options?: { webPreferences?: Record<string, unknown> }) {
      MockWebContentsView.instances.push(this);
    }
  }

  const partitions = new Map<
    string,
    { cookies: { get: ReturnType<typeof vi.fn>; remove: ReturnType<typeof vi.fn> }; clearStorageData: ReturnType<typeof vi.fn> }
  >();
  return { MockWebContentsView, partitions };
});

vi.mock('electron', () => ({
  WebContentsView: MockWebContentsView,
  session: {
    fromPartition: (name: string) => {
      let s = partitions.get(name);
      if (!s) {
        s = { cookies: { get: vi.fn().mockResolvedValue([]), remove: vi.fn().mockResolvedValue(undefined) }, clearStorageData: vi.fn().mockResolvedValue(undefined) };
        partitions.set(name, s);
      }
      return s;
    },
    defaultSession: undefined as unknown,
  },
}));

function fakeMainWindow() {
  return {
    contentView: {
      addChildView: vi.fn(),
      removeChildView: vi.fn(),
    },
  };
}

function fakeFs() {
  const written: Array<{ path: string; content: string }> = [];
  const removed: string[] = [];
  let counter = 0;
  const fs = {
    makeTempDir: vi.fn(async (prefix: string) => {
      counter += 1;
      return `/tmp/${prefix}${counter}`;
    }),
    writeFile: vi.fn(async (path: string, content: string) => {
      written.push({ path, content });
    }),
    remove: vi.fn(async (path: string) => {
      removed.push(path);
    }),
  } as unknown as WritableFileSystemPort;
  return { fs, written, removed };
}

const setup = () => {
  const mainWindow = fakeMainWindow();
  const { fs, written, removed } = fakeFs();
  const adapter = new EmbeddedBrowserAdapter({
    getMainWindow: () => mainWindow as never,
    fs,
    playwrightMcpBin: '/app/node_modules/.bin/playwright-mcp',
    cdpPort: 9333,
  });
  return { adapter, mainWindow, fs, written, removed };
};

describe('EmbeddedBrowserAdapter', () => {
  it('create adds a WebContentsView as a child of the main window and writes an ephemeral mcp config pointing at the CDP port', async () => {
    const { adapter, mainWindow, written } = setup();

    const { mcpConfigPath } = await adapter.create('sess-1');

    expect(mainWindow.contentView.addChildView).toHaveBeenCalledTimes(1);
    expect(mcpConfigPath).toBe('/tmp/browser-mcp-1/config.json');
    expect(written).toHaveLength(1);
    const parsedConfig = JSON.parse(written[0]!.content);
    expect(parsedConfig).toEqual({
      mcpServers: {
        playwright: {
          command: '/app/node_modules/.bin/playwright-mcp',
          args: ['--cdp-endpoint', 'ws://127.0.0.1:9333/'],
        },
      },
    });
  });

  it('create is idempotent for an already-created sessionId — returns the same path, creates no second view', async () => {
    const { adapter, mainWindow } = setup();

    const first = await adapter.create('sess-1');
    const second = await adapter.create('sess-1');

    expect(second).toEqual(first);
    expect(mainWindow.contentView.addChildView).toHaveBeenCalledTimes(1);
  });

  it('create throws when the main window does not exist yet', async () => {
    const { fs } = fakeFs();
    const adapter = new EmbeddedBrowserAdapter({
      getMainWindow: () => null,
      fs,
      playwrightMcpBin: '/app/node_modules/.bin/playwright-mcp',
      cdpPort: 9333,
    });

    await expect(adapter.create('sess-1')).rejects.toThrow();
  });

  it('destroy removes the view from the main window and deletes the temp dir', async () => {
    const { adapter, mainWindow, removed } = setup();
    await adapter.create('sess-1');

    await adapter.destroy('sess-1');

    expect(mainWindow.contentView.removeChildView).toHaveBeenCalledTimes(1);
    expect(removed).toEqual(['/tmp/browser-mcp-1']);
  });

  it('destroy on an unknown sessionId is a no-op', async () => {
    const { adapter, mainWindow, removed } = setup();
    await expect(adapter.destroy('nope')).resolves.toBeUndefined();
    expect(mainWindow.contentView.removeChildView).not.toHaveBeenCalled();
    expect(removed).toEqual([]);
  });

  it('a session destroyed once cannot be destroyed again (state is forgotten)', async () => {
    const { adapter, mainWindow } = setup();
    await adapter.create('sess-1');
    await adapter.destroy('sess-1');
    await adapter.destroy('sess-1');
    expect(mainWindow.contentView.removeChildView).toHaveBeenCalledTimes(1);
  });

  it('destroyAll tears down every live session', async () => {
    const { adapter, mainWindow, removed } = setup();
    await adapter.create('sess-1');
    await adapter.create('sess-2');

    await adapter.destroyAll();

    expect(mainWindow.contentView.removeChildView).toHaveBeenCalledTimes(2);
    expect(removed.slice().sort()).toEqual(['/tmp/browser-mcp-1', '/tmp/browser-mcp-2']);
    expect(adapter.status('sess-1')).toBeNull();
    expect(adapter.status('sess-2')).toBeNull();
  });

  it('navigate loads the URL in that session’s view; no-ops for an unknown sessionId', async () => {
    const { adapter } = setup();
    await adapter.create('sess-1');

    await adapter.navigate('sess-1', 'https://example.com');
    await expect(adapter.navigate('nope', 'https://example.com')).resolves.toBeUndefined();

    expect(adapter.status('sess-1')).toEqual({ url: 'about:blank' });
  });

  it('setBounds positions that session’s view; no-ops for an unknown sessionId', async () => {
    const { adapter } = setup();
    await adapter.create('sess-1');

    expect(() => adapter.setBounds('sess-1', { x: 1, y: 2, width: 300, height: 400 })).not.toThrow();
    expect(() => adapter.setBounds('nope', { x: 0, y: 0, width: 0, height: 0 })).not.toThrow();
  });

  it('status returns null for a sessionId that was never created', () => {
    const { adapter } = setup();
    expect(adapter.status('nope')).toBeNull();
  });

  it('hideAll zeroes every tracked view’s bounds without tearing any of them down', async () => {
    const { adapter, mainWindow } = setup();
    await adapter.create('sess-1');
    const { tabId } = await adapter.openTab('https://example.com');

    adapter.hideAll();

    const sessionView = mainWindow.contentView.addChildView.mock.calls[0]![0];
    const manualView = mainWindow.contentView.addChildView.mock.calls[1]![0];
    expect(sessionView.setBounds).toHaveBeenCalledWith({ x: 0, y: 0, width: 0, height: 0 });
    expect(manualView.setBounds).toHaveBeenCalledWith({ x: 0, y: 0, width: 0, height: 0 });
    expect(mainWindow.contentView.removeChildView).not.toHaveBeenCalled();
    expect(adapter.status('sess-1')).not.toBeNull();
    expect(adapter.status(tabId)).not.toBeNull();
  });

  it('hideAll is a no-op when there are no tabs', () => {
    const { adapter } = setup();
    expect(() => adapter.hideAll()).not.toThrow();
  });

  it('list enumerates every tab, tagging session tabs with their sessionId and leaving manual ones untagged', async () => {
    const { adapter } = setup();
    await adapter.create('sess-1');
    const { tabId } = await adapter.openTab('https://example.com');

    expect(adapter.list()).toEqual([
      { tabId: 'sess-1', sessionId: 'sess-1', url: 'about:blank', profileId: 'default' },
      { tabId, url: 'about:blank', profileId: 'default' },
    ]);
  });

  it('list is empty when there are no tabs', () => {
    const { adapter } = setup();
    expect(adapter.list()).toEqual([]);
  });

  describe('manual tabs', () => {
    it('openTab adds a view as a child of the main window, navigated to the given url, and mints a fresh tabId per call', async () => {
      const { adapter, mainWindow } = setup();

      const first = await adapter.openTab('https://example.com');
      const second = await adapter.openTab();

      expect(first.tabId).not.toBe(second.tabId);
      expect(mainWindow.contentView.addChildView).toHaveBeenCalledTimes(2);
      expect(mainWindow.contentView.addChildView.mock.calls[0]![0].webContents.loadURL).toHaveBeenCalledWith(
        'https://example.com',
      );
      expect(mainWindow.contentView.addChildView.mock.calls[1]![0].webContents.loadURL).toHaveBeenCalledWith(
        'about:blank',
      );
    });

    it('closeTab tears the view down and forgets it; no-ops for an unknown tabId', async () => {
      const { adapter, mainWindow } = setup();
      const { tabId } = await adapter.openTab();

      await adapter.closeTab(tabId);
      await expect(adapter.closeTab('nope')).resolves.toBeUndefined();

      expect(mainWindow.contentView.removeChildView).toHaveBeenCalledTimes(1);
      expect(adapter.status(tabId)).toBeNull();
    });

    it('closeTab refuses to tear down a session tab — only destroy does', async () => {
      const { adapter, mainWindow } = setup();
      await adapter.create('sess-1');

      await adapter.closeTab('sess-1');

      expect(mainWindow.contentView.removeChildView).not.toHaveBeenCalled();
      expect(adapter.status('sess-1')).not.toBeNull();
    });

    it('navigate and setBounds and status all work against a manual tabId the same as a sessionId', async () => {
      const { adapter } = setup();
      const { tabId } = await adapter.openTab();

      await adapter.navigate(tabId, 'https://example.com');
      expect(() => adapter.setBounds(tabId, { x: 1, y: 2, width: 300, height: 400 })).not.toThrow();
      expect(adapter.status(tabId)).toEqual({ url: 'about:blank' });
    });

    it('destroyAll tears down manual tabs alongside session tabs', async () => {
      const { adapter, mainWindow } = setup();
      await adapter.create('sess-1');
      const { tabId } = await adapter.openTab();

      await adapter.destroyAll();

      expect(mainWindow.contentView.removeChildView).toHaveBeenCalledTimes(2);
      expect(adapter.status('sess-1')).toBeNull();
      expect(adapter.status(tabId)).toBeNull();
    });
  });
});

describe('EmbeddedBrowserAdapter — profiles, sites and DevTools', () => {
  const known = new Set(['default', 'work', 'home']);
  const build = (isAppHost: (h: string) => boolean = () => false) => {
    const mainWindow = fakeMainWindow();
    const { fs } = fakeFs();
    const adapter = new EmbeddedBrowserAdapter({
      getMainWindow: () => mainWindow as never,
      fs,
      playwrightMcpBin: '/bin/pw',
      cdpPort: 9333,
      profilePartition: (id) => {
        if (!known.has(id)) throw new Error(`Unknown profile ${id}`);
        return id === 'default' ? undefined : `persist:profile-${id}`;
      },
      getNewTabProfileId: () => 'default',
      isAppHost,
    });
    return { adapter, mainWindow };
  };
  const part = (id: string) => {
    const name = `persist:profile-${id}`;
    if (!partitions.has(name)) {
      partitions.set(name, { cookies: { get: vi.fn().mockResolvedValue([]), remove: vi.fn().mockResolvedValue(undefined) }, clearStorageData: vi.fn().mockResolvedValue(undefined) });
    }
    return partitions.get(name)!;
  };
  const last = () => MockWebContentsView.instances[MockWebContentsView.instances.length - 1]!;
  const cookie = (domain: string, name = 'c', extra: Record<string, unknown> = {}) => ({ domain, name, path: '/', secure: true, ...extra });

  it('builds a profile tab with its persist partition and the default profile with none', async () => {
    const { adapter } = build();
    await adapter.openTab(undefined, 'work');
    expect(last().options?.webPreferences?.['partition']).toBe('persist:profile-work');
    await adapter.openTab();
    expect('partition' in (last().options?.webPreferences ?? {})).toBe(false);
  });

  it('list carries the profileId of each tab', async () => {
    const { adapter } = build();
    const { tabId } = await adapter.openTab(undefined, 'home');
    expect(adapter.list().find((t) => t.tabId === tabId)?.profileId).toBe('home');
    expect(adapter.countTabsOfProfile('home')).toBe(1);
    expect(adapter.countTabsOfProfile('work')).toBe(0);
  });

  it('openTab rejects an unknown profile', async () => {
    const { adapter } = build();
    await expect(adapter.openTab(undefined, 'ghost')).rejects.toThrow();
  });

  it('setTabProfile recreates only that tab in the new partition, keeping its id and URL', async () => {
    const { adapter, mainWindow } = build();
    const { tabId } = await adapter.openTab('https://a.test/');
    const first = last();
    first.webContents.getURL.mockReturnValue('https://a.test/page');
    const other = await adapter.openTab('https://b.test/');
    const otherView = last();

    await adapter.setTabProfile(tabId, 'work');

    expect(mainWindow.contentView.removeChildView).toHaveBeenCalledWith(first);
    expect(first.webContents.close).toHaveBeenCalled();
    expect(otherView.webContents.close).not.toHaveBeenCalled();
    expect(last().options?.webPreferences?.['partition']).toBe('persist:profile-work');
    expect(last().webContents.loadURL).toHaveBeenCalledWith('https://a.test/page');
    expect(adapter.list().find((t) => t.tabId === tabId)?.profileId).toBe('work');
    expect(adapter.list().some((t) => t.tabId === other.tabId)).toBe(true);
  });

  it('a second profile change right after the first still reopens the page, even before the new view committed its URL', async () => {
    const { adapter } = build();
    const { tabId } = await adapter.openTab('https://a.test/');
    last().webContents.getURL.mockReturnValue('https://a.test/page');
    await adapter.setTabProfile(tabId, 'work');
    last().webContents.getURL.mockReturnValue(''); // loadURL not committed yet

    await adapter.setTabProfile(tabId, 'home');

    expect(last().webContents.loadURL).toHaveBeenCalledWith('https://a.test/page');
  });

  it('setTabProfile to the same profile creates no new view', async () => {
    const { adapter } = build();
    const { tabId } = await adapter.openTab(undefined, 'work');
    const count = MockWebContentsView.instances.length;
    await adapter.setTabProfile(tabId, 'work');
    expect(MockWebContentsView.instances.length).toBe(count);
  });

  it('setTabProfile to an unknown profile rejects and leaves the tab alone', async () => {
    const { adapter } = build();
    const { tabId } = await adapter.openTab();
    const view = last();
    await expect(adapter.setTabProfile(tabId, 'ghost')).rejects.toThrow();
    expect(view.webContents.close).not.toHaveBeenCalled();
    expect(adapter.list()[0]?.profileId).toBe('default');
  });

  it('a session tab keeps its sessionId and mcp config across a profile change', async () => {
    const { adapter } = build();
    const { mcpConfigPath } = await adapter.create('sess-1');
    await adapter.setTabProfile('sess-1', 'work');
    expect(adapter.list().find((t) => t.tabId === 'sess-1')).toMatchObject({ sessionId: 'sess-1', profileId: 'work' });
    expect((await adapter.create('sess-1')).mcpConfigPath).toBe(mcpConfigPath);
  });

  it('listSites groups hosts, normalises dots and www, and exposes only site and cookieCount', async () => {
    const { adapter } = build();
    partitions.clear();
    part('work');
    await adapter.openTab(undefined, 'work');
    part('work').cookies.get.mockResolvedValue([
      cookie('.github.com', 'a', { value: 'secret' }),
      cookie('www.github.com', 'b'),
      cookie('github.com', 'c'),
      cookie('notgithub.com'),
      cookie('localhost'),
    ]);

    const sites = await adapter.listSites('work');

    expect(sites).toEqual([
      { site: 'github.com', cookieCount: 3 },
      { site: 'localhost', cookieCount: 1 },
      { site: 'notgithub.com', cookieCount: 1 },
    ]);
    expect(Object.keys(sites[0]!).sort()).toEqual(['cookieCount', 'site']);
  });

  it('listSites hides the app own hosts on the default profile only', async () => {
    const { adapter } = build((h) => h === 'localhost');
    const fake = { cookies: { get: vi.fn().mockResolvedValue([cookie('localhost'), cookie('a.test')]), remove: vi.fn() }, clearStorageData: vi.fn() };
    (session as unknown as { defaultSession: unknown }).defaultSession = fake;
    expect((await adapter.listSites('default')).map((x) => x.site)).toEqual(['a.test']);

    partitions.clear();
    part('work').cookies.get.mockResolvedValue([cookie('localhost')]);
    expect((await adapter.listSites('work')).map((x) => x.site)).toEqual(['localhost']);
  });

  it('removeSite removes only that host cookies and clears its storage origins', async () => {
    const { adapter } = build();
    partitions.clear();
    part('work');
    await adapter.openTab(undefined, 'work');
    const s = part('work');
    s.cookies.get.mockResolvedValue([
      cookie('.github.com', 'a'),
      cookie('www.github.com', 'b', { path: '/x' }),
      cookie('github.com', 'c', { secure: false }),
      cookie('notgithub.com', 'd'),
    ]);

    await adapter.removeSite('work', '.GitHub.com:443');

    expect(s.cookies.remove.mock.calls).toEqual([
      ['https://github.com/', 'a'],
      ['https://www.github.com/x', 'b'],
      ['http://github.com/', 'c'],
    ]);
    expect(s.clearStorageData).toHaveBeenCalledWith({ origin: 'https://github.com' });
    expect(s.clearStorageData).toHaveBeenCalledWith({ origin: 'http://github.com' });
  });

  it('clearSites and clearProfileData clear the whole partition', async () => {
    const { adapter } = build();
    partitions.clear();
    part('work');
    await adapter.clearSites('work');
    await adapter.clearProfileData('work');
    const s = part('work');
    expect(s.clearStorageData).toHaveBeenCalledTimes(2);
    expect(s.clearStorageData.mock.calls.every((c) => c.length === 0)).toBe(true);
  });

  it('closeTabsOfProfile closes manual tabs and moves a session tab to the default profile', async () => {
    const { adapter } = build();
    const manual = await adapter.openTab(undefined, 'work');
    await adapter.create('sess-1');
    await adapter.setTabProfile('sess-1', 'work');
    await adapter.openTab(undefined, 'home');

    const result = await adapter.closeTabsOfProfile('work');

    expect(result).toEqual({ closed: 1, moved: 1 });
    const tabs = adapter.list();
    expect(tabs.some((t) => t.tabId === manual.tabId)).toBe(false);
    expect(tabs.find((t) => t.tabId === 'sess-1')?.profileId).toBe('default');
    expect(tabs.filter((t) => t.profileId === 'home')).toHaveLength(1);
  });

  it('toggleDevTools binds a second untouched view before opening DevTools, and closing removes it', async () => {
    const { adapter, mainWindow } = build();
    const { tabId } = await adapter.openTab();
    const page = last();

    const opened = await adapter.toggleDevTools(tabId, true);

    const dev = last();
    expect(dev).not.toBe(page);
    expect(opened).toEqual({ open: true });
    expect(dev.webContents.loadURL).not.toHaveBeenCalled();
    const bind = page.webContents.setDevToolsWebContents.mock.invocationCallOrder[0]!;
    const open = page.webContents.openDevTools.mock.invocationCallOrder[0]!;
    expect(bind).toBeLessThan(open);
    expect(page.webContents.openDevTools).toHaveBeenCalledWith({ mode: 'detach' });

    const closed = await adapter.toggleDevTools(tabId, false);
    expect(closed).toEqual({ open: false });
    expect(mainWindow.contentView.removeChildView).toHaveBeenCalledWith(dev);
    expect(dev.webContents.close).toHaveBeenCalled();
  });

  it('setDevToolsBounds is a no-op before DevTools open and positions the view after', async () => {
    const { adapter } = build();
    const { tabId } = await adapter.openTab();
    adapter.setDevToolsBounds(tabId, { x: 1, y: 2, width: 3, height: 4 });
    await adapter.toggleDevTools(tabId, true);
    const dev = last();
    dev.setBounds.mockClear();
    adapter.setDevToolsBounds(tabId, { x: 1, y: 2, width: 3, height: 4 });
    expect(dev.setBounds).toHaveBeenCalledWith({ x: 1, y: 2, width: 3, height: 4 });
  });

  it('closing a tab or changing its profile tears the DevTools view down first', async () => {
    const { adapter, mainWindow } = build();
    const { tabId } = await adapter.openTab();
    await adapter.toggleDevTools(tabId, true);
    const dev = last();

    await adapter.setTabProfile(tabId, 'work');
    expect(mainWindow.contentView.removeChildView).toHaveBeenCalledWith(dev);

    await adapter.toggleDevTools(tabId, true);
    const dev2 = last();
    await adapter.closeTab(tabId);
    expect(mainWindow.contentView.removeChildView).toHaveBeenCalledWith(dev2);
  });
});
