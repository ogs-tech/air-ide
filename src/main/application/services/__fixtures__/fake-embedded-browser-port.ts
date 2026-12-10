import type {
  EmbeddedBrowserBounds,
  EmbeddedBrowserPort,
  EmbeddedBrowserStatus,
  EmbeddedBrowserTabInfo,
  SavedSite,
} from '../../ports/embedded-browser-port.js';

export class FakeEmbeddedBrowserPort implements EmbeddedBrowserPort {
  createCalls: string[] = [];
  destroyCalls: string[] = [];
  openTabCalls: Array<string | undefined> = [];
  openTabProfileCalls: Array<string | undefined> = [];
  setTabProfileCalls: Array<[string, string]> = [];
  closeTabsOfProfileCalls: string[] = [];
  clearProfileDataCalls: string[] = [];
  clearSitesCalls: string[] = [];
  removeSiteCalls: Array<[string, string]> = [];
  toggleDevToolsCalls: Array<[string, boolean]> = [];
  setDevToolsBoundsCalls: Array<[string, EmbeddedBrowserBounds]> = [];
  /** What `closeTabsOfProfile` reports; tests override. */
  closeTabsOfProfileResult = { closed: 0, moved: 0 };
  sites = new Map<string, SavedSite[]>();
  tabCounts = new Map<string, number>();
  callLog: string[] = [];
  private readonly profiles = new Map<string, string>();
  closeTabCalls: string[] = [];
  navigateCalls: Array<[string, string]> = [];
  setBoundsCalls: Array<[string, EmbeddedBrowserBounds]> = [];
  destroyAllCalls = 0;
  hideAllCalls = 0;

  private nextCreateFailure: Error | null = null;
  private readonly created = new Set<string>();
  private readonly manualTabs = new Set<string>();
  private readonly statuses = new Map<string, EmbeddedBrowserStatus>();
  private pathCounter = 0;
  private tabCounter = 0;

  failNextCreate(error: Error): void {
    this.nextCreateFailure = error;
  }

  async create(sessionId: string, profileId?: string): Promise<{ mcpConfigPath: string }> {
    this.createCalls.push(sessionId);
    this.profiles.set(sessionId, profileId ?? 'default');
    if (this.nextCreateFailure) {
      const err = this.nextCreateFailure;
      this.nextCreateFailure = null;
      throw err;
    }
    this.created.add(sessionId);
    this.pathCounter += 1;
    return { mcpConfigPath: `/tmp/browser-mcp-${sessionId}-${this.pathCounter}/config.json` };
  }

  async destroy(sessionId: string): Promise<void> {
    this.destroyCalls.push(sessionId);
    this.created.delete(sessionId);
    this.statuses.delete(sessionId);
  }

  async openTab(url?: string, profileId?: string): Promise<{ tabId: string; profileId: string }> {
    this.openTabCalls.push(url);
    this.openTabProfileCalls.push(profileId);
    this.tabCounter += 1;
    const tabId = `tab-${this.tabCounter}`;
    this.manualTabs.add(tabId);
    this.profiles.set(tabId, profileId ?? 'default');
    if (url) this.statuses.set(tabId, { url });
    return { tabId, profileId: profileId ?? 'default' };
  }

  async closeTab(tabId: string): Promise<void> {
    this.closeTabCalls.push(tabId);
    this.manualTabs.delete(tabId);
    this.statuses.delete(tabId);
  }

  async destroyAll(): Promise<void> {
    this.destroyAllCalls += 1;
    this.created.clear();
    this.manualTabs.clear();
    this.statuses.clear();
  }

  async navigate(id: string, url: string): Promise<void> {
    this.navigateCalls.push([id, url]);
    this.statuses.set(id, { url });
  }

  setBounds(id: string, bounds: EmbeddedBrowserBounds): void {
    this.setBoundsCalls.push([id, bounds]);
  }

  hideAll(): void {
    this.hideAllCalls += 1;
  }

  status(id: string): EmbeddedBrowserStatus | null {
    return this.statuses.get(id) ?? null;
  }

  list(): EmbeddedBrowserTabInfo[] {
    const url = (id: string): string => this.statuses.get(id)?.url ?? 'about:blank';
    return [
      ...Array.from(this.created, (sessionId) => ({ tabId: sessionId, sessionId, url: url(sessionId), profileId: this.profiles.get(sessionId) ?? 'default' })),
      ...Array.from(this.manualTabs, (tabId) => ({ tabId, url: url(tabId), profileId: this.profiles.get(tabId) ?? 'default' })),
    ];
  }

  async setTabProfile(tabId: string, profileId: string): Promise<void> {
    this.setTabProfileCalls.push([tabId, profileId]);
    this.profiles.set(tabId, profileId);
  }

  async closeTabsOfProfile(profileId: string): Promise<{ closed: number; moved: number }> {
    this.closeTabsOfProfileCalls.push(profileId);
    this.callLog.push(`closeTabsOfProfile:${profileId}`);
    return this.closeTabsOfProfileResult;
  }

  countTabsOfProfile(profileId: string): number {
    return this.tabCounts.get(profileId) ?? 0;
  }

  async listSites(profileId: string): Promise<SavedSite[]> {
    return this.sites.get(profileId) ?? [];
  }

  async removeSite(profileId: string, site: string): Promise<void> {
    this.removeSiteCalls.push([profileId, site]);
  }

  async clearSites(profileId: string): Promise<void> {
    this.clearSitesCalls.push(profileId);
  }

  async clearProfileData(profileId: string): Promise<void> {
    this.clearProfileDataCalls.push(profileId);
    this.callLog.push(`clearProfileData:${profileId}`);
  }

  async toggleDevTools(tabId: string, open: boolean): Promise<{ open: boolean }> {
    this.toggleDevToolsCalls.push([tabId, open]);
    return { open };
  }

  setDevToolsBounds(tabId: string, bounds: EmbeddedBrowserBounds): void {
    this.setDevToolsBoundsCalls.push([tabId, bounds]);
  }
}
