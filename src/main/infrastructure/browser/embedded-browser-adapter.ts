import type { BrowserWindow } from 'electron';
import { WebContentsView, session } from 'electron';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { DEFAULT_PROFILE_ID } from '../../../shared/account.js';
import type { WritableFileSystemPort } from '../../application/ports/writable-filesystem-port.js';
import type {
  EmbeddedBrowserBounds,
  EmbeddedBrowserPort,
  EmbeddedBrowserStatus,
  EmbeddedBrowserTabInfo,
  SavedSite,
} from '../../application/ports/embedded-browser-port.js';

interface Tab {
  view: WebContentsView;
  profileId: string;
  /** The URL the view was last asked to load — `getURL()` is empty until the navigation commits. */
  requestedUrl: string;
  /** Second, untouched view the page's DevTools are rendered into while open. */
  devtools?: { view: WebContentsView };
  /** Set only for a session tab — `undefined` for a manual one. */
  tempDir?: string;
  mcpConfigPath?: string;
}

export interface EmbeddedBrowserAdapterOptions {
  /** The app's single main window — every tab's view is added to it as a child view. */
  getMainWindow: () => BrowserWindow | null;
  fs: WritableFileSystemPort;
  /** Absolute path to the pinned `@playwright/mcp` binary (this app's own `node_modules/.bin`) — never resolved via `npx`. */
  playwrightMcpBin: string;
  /** The app-wide `--remote-debugging-port` value, set once at Electron startup before `app.whenReady()`. */
  cdpPort: number;
  /** Electron partition for a profile (`undefined` = the default session). Throws for an unknown profile. Default: every profile is the default session. */
  profilePartition?: (profileId: string) => string | undefined;
  /** Profile a tab starts with when none is given. Default `default`. */
  getNewTabProfileId?: () => string;
  /** True for hosts that belong to the app itself, hidden from the default profile's saved sites. */
  isAppHost?: (host: string) => boolean;
}

/** `.GitHub.com:443` → `github.com`; leading dot, `www.` and port are not part of a site's identity. */
const normalizeHost = (raw: string): string => {
  let host = raw.trim().toLowerCase().replace(/^\./, '');
  if (!host.startsWith('[')) host = host.replace(/:\d+$/, '');
  return host.replace(/^www\./, '');
};

const DEFAULT_URL = 'about:blank';
const ZERO_BOUNDS: EmbeddedBrowserBounds = { x: 0, y: 0, width: 0, height: 0 };

/**
 * Owns every embedded browser tab: one `WebContentsView` each, added as a
 * child view of the app's single main window. Positioning is purely a
 * function of the renderer's own `setBounds` calls (one per tab, driven by
 * that tab's `BrowserPane` — zero while its Workbench tab is hidden, real
 * once shown) — this class has no notion of "the active tab", just a pool of
 * independently-positioned views, so a session's agent can keep driving its
 * own tab in the background regardless of which one the user is looking at.
 *
 * A session tab additionally owns the ephemeral `--mcp-config` file that
 * points a `claude` CLI spawn at this app's own CDP endpoint (`app-wide
 * --remote-debugging-port`, set once at startup — see `index.ts`). Manual
 * navigation and the agent's Playwright MCP tool act on the same
 * `WebContentsView`, neither a proxy of the other.
 *
 * Deliberately does *not* call `webContents.debugger.attach()` on a session
 * tab's view: that's Electron's separate in-process CDP channel, and
 * attaching it alongside the network-exposed `--remote-debugging-port` an
 * external CDP client (the spawned `@playwright/mcp` process) also targets
 * risks the two sessions fighting over the same target. The network port
 * alone is what `@playwright/mcp --cdp-endpoint` needs.
 */
export class EmbeddedBrowserAdapter implements EmbeddedBrowserPort {
  private readonly tabs = new Map<string, Tab>();

  constructor(private readonly opts: EmbeddedBrowserAdapterOptions) {}

  async create(sessionId: string, profileId?: string): Promise<{ mcpConfigPath: string }> {
    const existing = this.tabs.get(sessionId);
    if (existing?.mcpConfigPath) return { mcpConfigPath: existing.mcpConfigPath };

    // Written before the view is attached to the window: if this fails
    // (e.g. disk full), there is nothing to tear down yet — no orphaned view
    // left behind, unreachable by `destroy` because it was never tracked.
    const tempDir = await this.opts.fs.makeTempDir('browser-mcp-');
    const mcpConfigPath = join(tempDir, 'config.json');
    const config = {
      mcpServers: {
        playwright: {
          command: this.opts.playwrightMcpBin,
          args: ['--cdp-endpoint', `ws://127.0.0.1:${this.opts.cdpPort}/`],
        },
      },
    };
    await this.opts.fs.writeFile(mcpConfigPath, JSON.stringify(config, null, 2));

    const profile = profileId ?? this.newTabProfileId();
    const view = this.createView(DEFAULT_URL, profile);
    this.tabs.set(sessionId, { view, profileId: profile, requestedUrl: DEFAULT_URL, tempDir, mcpConfigPath });
    return { mcpConfigPath };
  }

  async destroy(sessionId: string): Promise<void> {
    const tab = this.tabs.get(sessionId);
    if (!tab) return;
    this.tabs.delete(sessionId);
    this.teardownTab(tab);
    if (tab.tempDir) await this.opts.fs.remove(tab.tempDir).catch(() => {});
  }

  async openTab(url?: string, profileId?: string): Promise<{ tabId: string; profileId: string }> {
    const tabId = randomUUID();
    const profile = profileId ?? this.newTabProfileId();
    this.tabs.set(tabId, { view: this.createView(url ?? DEFAULT_URL, profile), profileId: profile, requestedUrl: url ?? DEFAULT_URL });
    return { tabId, profileId: profile };
  }

  async closeTab(tabId: string): Promise<void> {
    const tab = this.tabs.get(tabId);
    // A session tab only ever goes through `destroy` — closing one here would
    // tear the view down without also clearing `browserMcpConfigPaths` on the
    // `SessionService` side, leaving that session pointed at a dead config.
    if (!tab || tab.mcpConfigPath) return;
    this.tabs.delete(tabId);
    this.teardownTab(tab);
  }

  async destroyAll(): Promise<void> {
    await Promise.all(
      Array.from(this.tabs.entries(), ([id, tab]) =>
        tab.mcpConfigPath ? this.destroy(id) : this.closeTab(id),
      ),
    );
  }

  async navigate(tabId: string, url: string): Promise<void> {
    const tab = this.tabs.get(tabId);
    if (!tab) return;
    tab.requestedUrl = url;
    await tab.view.webContents.loadURL(url);
  }

  setBounds(tabId: string, bounds: EmbeddedBrowserBounds): void {
    this.tabs.get(tabId)?.view.setBounds(bounds);
  }

  hideAll(): void {
    for (const tab of this.tabs.values()) {
      tab.view.setBounds(ZERO_BOUNDS);
      tab.devtools?.view.setBounds(ZERO_BOUNDS);
    }
  }

  async setTabProfile(tabId: string, profileId: string): Promise<void> {
    const tab = this.tabs.get(tabId);
    if (!tab || tab.profileId === profileId) return;
    // Resolve first: an unknown profile throws here, before the old view is touched.
    this.partitionFor(profileId);
    const url = tab.view.webContents.getURL() || tab.requestedUrl;
    this.teardownTab(tab);
    tab.view = this.createView(url, profileId);
    tab.requestedUrl = url;
    tab.profileId = profileId;
    delete tab.devtools;
  }

  async closeTabsOfProfile(profileId: string): Promise<{ closed: number; moved: number }> {
    let closed = 0;
    let moved = 0;
    for (const [tabId, tab] of Array.from(this.tabs.entries())) {
      if (tab.profileId !== profileId) continue;
      if (tab.mcpConfigPath) {
        await this.setTabProfile(tabId, DEFAULT_PROFILE_ID);
        moved += 1;
      } else {
        await this.closeTab(tabId);
        closed += 1;
      }
    }
    return { closed, moved };
  }

  countTabsOfProfile(profileId: string): number {
    return Array.from(this.tabs.values()).filter((t) => t.profileId === profileId).length;
  }

  async listSites(profileId: string): Promise<SavedSite[]> {
    const cookies = await this.sessionFor(profileId).cookies.get({});
    const counts = new Map<string, number>();
    for (const c of cookies) {
      const site = normalizeHost(c.domain ?? '');
      if (site === '') continue;
      if (profileId === DEFAULT_PROFILE_ID && this.opts.isAppHost?.(site)) continue;
      counts.set(site, (counts.get(site) ?? 0) + 1);
    }
    return Array.from(counts, ([site, cookieCount]) => ({ site, cookieCount })).sort((a, b) => a.site.localeCompare(b.site));
  }

  async removeSite(profileId: string, site: string): Promise<void> {
    const target = normalizeHost(site);
    const ses = this.sessionFor(profileId);
    const cookies = await ses.cookies.get({});
    for (const c of cookies) {
      if (normalizeHost(c.domain ?? '') !== target) continue;
      const host = (c.domain ?? '').replace(/^\./, '');
      await ses.cookies.remove(`${c.secure ? 'https' : 'http'}://${host}${c.path ?? '/'}`, c.name);
    }
    await ses.clearStorageData({ origin: `https://${target}` });
    await ses.clearStorageData({ origin: `http://${target}` });
  }

  async clearSites(profileId: string): Promise<void> {
    await this.sessionFor(profileId).clearStorageData();
  }

  async clearProfileData(profileId: string): Promise<void> {
    await this.clearSites(profileId);
  }

  async toggleDevTools(tabId: string, open: boolean): Promise<{ open: boolean }> {
    const tab = this.tabs.get(tabId);
    if (!tab) return { open: false };
    if (open) {
      if (tab.devtools) return { open: true };
      const mainWindow = this.opts.getMainWindow();
      if (!mainWindow) return { open: false };
      const view = new WebContentsView({ webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
      mainWindow.contentView.addChildView(view);
      view.setBounds(ZERO_BOUNDS);
      // Electron needs the target un-navigated, handed over before DevTools open.
      tab.view.webContents.setDevToolsWebContents(view.webContents);
      tab.view.webContents.openDevTools({ mode: 'detach' });
      tab.devtools = { view };
      return { open: true };
    }
    this.closeDevTools(tab);
    return { open: false };
  }

  setDevToolsBounds(tabId: string, bounds: EmbeddedBrowserBounds): void {
    this.tabs.get(tabId)?.devtools?.view.setBounds(bounds);
  }

  list(): EmbeddedBrowserTabInfo[] {
    return Array.from(this.tabs.entries(), ([tabId, tab]) => ({
      tabId,
      ...(tab.mcpConfigPath ? { sessionId: tabId } : {}),
      url: tab.view.webContents.getURL(),
      profileId: tab.profileId,
    }));
  }

  status(tabId: string): EmbeddedBrowserStatus | null {
    const tab = this.tabs.get(tabId);
    if (!tab) return null;
    return { url: tab.view.webContents.getURL() };
  }

  private newTabProfileId(): string {
    return this.opts.getNewTabProfileId?.() ?? DEFAULT_PROFILE_ID;
  }

  private partitionFor(profileId: string): string | undefined {
    return this.opts.profilePartition ? this.opts.profilePartition(profileId) : undefined;
  }

  private sessionFor(profileId: string): Electron.Session {
    const partition = this.partitionFor(profileId);
    return partition === undefined ? session.defaultSession : session.fromPartition(partition);
  }

  private createView(url: string, profileId: string): WebContentsView {
    const partition = this.partitionFor(profileId);
    const mainWindow = this.opts.getMainWindow();
    if (!mainWindow) {
      throw new Error('Cannot create an embedded browser before the app window exists');
    }
    const view = new WebContentsView({
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        ...(partition === undefined ? {} : { partition }),
      },
    });
    mainWindow.contentView.addChildView(view);
    // Hidden until the renderer's BrowserPane reports its real position via
    // `browser.setBounds` — a zero-size view avoids a visible flash at (0,0).
    view.setBounds(ZERO_BOUNDS);
    void view.webContents.loadURL(url);
    return view;
  }

  /** DevTools view first (it renders into the page's webContents), then the page. */
  private teardownTab(tab: Tab): void {
    this.closeDevTools(tab);
    this.teardownView(tab.view);
  }

  private closeDevTools(tab: Tab): void {
    if (!tab.devtools) return;
    const { view } = tab.devtools;
    delete tab.devtools;
    if (!tab.view.webContents.isDestroyed()) tab.view.webContents.closeDevTools();
    this.teardownView(view);
  }

  private teardownView(view: WebContentsView): void {
    this.opts.getMainWindow()?.contentView.removeChildView(view);
    if (!view.webContents.isDestroyed()) view.webContents.close();
  }
}
