import { callIpc } from './ipc.js';
import { DEFAULT_PROFILE_ID } from '../../shared/account.js';

// Module-scoped, not a React Context — same reasoning as
// `workspace-area-store.ts`: `WorkspaceScreen` owns the Workbench tab strip
// every browser tab actually opens into, but the things that ask for one
// (a `SessionPanel` toggle deep inside the Workbench; a marketplace/footer
// link, or the `TopNav` button, elsewhere entirely) have no prop path down
// into it — so they register a callback here the same way
// `registerAreaOpener` already lets `TopNav`'s sync pill focus the
// Diagnóstico tab. This store also holds the list of tabs that exist, for
// `WorkspaceScreen` to render into `OpenTab`/`WorkbenchTab` entries.

/** One embedded browser tab. `sessionId` set only for a tab opened via a `SessionPanel` toggle — the agent-drivable kind; absent for a manually opened one. */
export interface BrowserTab {
  readonly tabId: string;
  readonly sessionId?: string;
  readonly url: string;
  /** Browser profile (cookie jar) the tab runs in. */
  readonly profileId: string;
}

export interface BrowserTabsSnapshot {
  readonly tabs: readonly BrowserTab[];
}

let tabs: BrowserTab[] = [];
let snapshot: BrowserTabsSnapshot = { tabs };
const listeners = new Set<() => void>();

/**
 * Called by `WorkspaceScreen` while mounted; pass `null` on unmount — mirrors
 * `registerAreaOpener`. `focus` defaults to `true` (open-and-select, the
 * right behavior for a deliberate user action); `reconcileBrowserTabs` below
 * passes `false` so recovering a tab after a reload doesn't steal focus from
 * whatever the user was actually looking at.
 */
let workbenchOpener: ((tabId: string, focus?: boolean) => void) | null = null;

function notify(): void {
  snapshot = { tabs };
  listeners.forEach((listener) => listener());
}

export function subscribeBrowserTabs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getBrowserTabsSnapshot(): BrowserTabsSnapshot {
  return snapshot;
}

export function registerBrowserWorkbenchOpener(fn: ((tabId: string, focus?: boolean) => void) | null): void {
  workbenchOpener = fn;
}

function removeTab(tabId: string): void {
  if (!tabs.some((tab) => tab.tabId === tabId)) return;
  tabs = tabs.filter((tab) => tab.tabId !== tabId);
  notify();
}

/** Appends `tab` unless a tab with that `tabId` is already known. Returns whether it was added. */
function upsertTab(tab: BrowserTab): boolean {
  if (tabs.some((t) => t.tabId === tab.tabId)) return false;
  tabs = [...tabs, tab];
  return true;
}

/**
 * Re-establishes a session's already-existing tab without opening a
 * Workbench tab for it — used when a `SessionPanel` re-attaches to a session
 * whose browser was already enabled before this mount (its tab lives on,
 * main-process side; the renderer's own store just forgot about it). Mostly
 * superseded by `reconcileBrowserTabs` below, which also reopens the tab;
 * kept as a defensive no-op-if-redundant fallback for whichever of the two
 * happens to run first.
 */
export function registerSessionTab(sessionId: string): void {
  if (upsertTab({ tabId: sessionId, sessionId, url: '', profileId: DEFAULT_PROFILE_ID })) notify();
}

interface MainTab {
  tabId: string;
  sessionId?: string;
  url: string;
  profileId?: string;
}

async function listMainTabs(): Promise<MainTab[]> {
  const result = await callIpc<MainTab[]>('browser.list');
  return Array.isArray(result) ? result : [];
}

/**
 * Corrects the `profileId` of tabs this store already knows (a tab opened through `focusManualTab` or
 * `registerSessionTab` starts with the default one, because only main knows the new-tab default).
 */
export async function syncBrowserTabProfiles(): Promise<void> {
  const list = await listMainTabs();
  let changed = false;
  tabs = tabs.map((tab) => {
    const profileId = list.find((t) => t.tabId === tab.tabId)?.profileId;
    if (profileId === undefined || profileId === tab.profileId) return tab;
    changed = true;
    return { ...tab, profileId };
  });
  if (changed) notify();
}

/** Forgets tabs main no longer has (e.g. closed with a deleted profile) and corrects the profile of tabs it moved. */
export async function pruneBrowserTabs(): Promise<void> {
  const list = await listMainTabs();
  const alive = new Map(list.map((t) => [t.tabId, t.profileId]));
  const next = tabs
    .filter((tab) => alive.has(tab.tabId))
    .map((tab) => {
      const profileId = alive.get(tab.tabId);
      return profileId === undefined || profileId === tab.profileId ? tab : { ...tab, profileId };
    });
  const changed = next.length !== tabs.length || next.some((tab, i) => tab !== tabs[i]);
  if (!changed) return;
  tabs = next;
  notify();
}

/**
 * Reconciles this store against whichever tabs actually survived a renderer
 * reload — a reload doesn't touch the main-process `WebContentsView`s
 * themselves (see `EmbeddedBrowserPort.hideAll`), only this module's own
 * bookkeeping. Called once by `WorkspaceScreen` on mount: registers any tab
 * this store doesn't already know about, then opens *every* returned tab
 * (session and manual alike) as a Workbench tab — including one
 * `registerSessionTab` already reclaimed silently before this resolved,
 * since `workbenchOpener` is itself idempotent and calling it is the only
 * way such a tab's Workbench pane actually becomes visible again. Never
 * focuses any of them (`focus: false`) — several tabs can come back at once
 * and none of them was the thing the user was just looking at, unlike a
 * fresh `openSessionTab`/`openManualTab` call.
 */
export async function reconcileBrowserTabs(): Promise<void> {
  const list = await listMainTabs();
  let added = false;
  for (const tab of list) {
    const profileId = tab.profileId ?? DEFAULT_PROFILE_ID;
    const wasAdded = upsertTab(
      tab.sessionId !== undefined
        ? { tabId: tab.tabId, sessionId: tab.sessionId, url: tab.url, profileId }
        : { tabId: tab.tabId, url: tab.url, profileId },
    );
    added = added || wasAdded;
  }
  if (added) notify();
  for (const tab of list) workbenchOpener?.(tab.tabId, false);
}

/**
 * A fresh, user-initiated enable — call once `browser.enable` has resolved
 * (the IPC call is `SessionPanel`'s own, not repeated here). Registers the
 * tab if needed and opens/focuses its Workbench tab.
 */
export function openSessionTab(sessionId: string): void {
  registerSessionTab(sessionId);
  workbenchOpener?.(sessionId);
}

/** Call once `browser.disable` has resolved (again, `SessionPanel`'s own IPC call) — just forgets the tab here. */
export function closeSessionTab(sessionId: string): void {
  removeTab(sessionId);
}

function commitTab(tabId: string, url: string, profileId: string = DEFAULT_PROFILE_ID): void {
  if (upsertTab({ tabId, url, profileId })) notify();
  workbenchOpener?.(tabId);
}

/** Focuses (opening it first if it was closed) the Workbench tab of an already-known browser tab. */
export function focusBrowserTab(tabId: string): void {
  workbenchOpener?.(tabId);
}

/** Opens a manual tab (the "+" affordance, or a redirected external link), and opens/focuses its Workbench tab. */
export async function openManualTab(url?: string, profileId?: string): Promise<void> {
  const params = { ...(url ? { url } : {}), ...(profileId ? { profileId } : {}) };
  const opened = await callIpc<{ tabId: string; profileId?: string }>('browser.openTab', params);
  commitTab(opened.tabId, url ?? '', opened.profileId ?? profileId);
}

/** Reopens one tab in another profile (main recreates only that tab's view, same URL and `tabId`). */
export async function setTabProfileId(tabId: string, profileId: string): Promise<void> {
  await callIpc('browser.setTabProfile', { tabId, profileId });
  const idx = tabs.findIndex((tab) => tab.tabId === tabId);
  if (idx === -1) return;
  tabs = [...tabs.slice(0, idx), { ...tabs[idx]!, profileId }, ...tabs.slice(idx + 1)];
  notify();
}

/**
 * Registers and focuses a manual tab that was minted by a different IPC call
 * than `browser.openTab` — e.g. `openWith.openInBrowser`, which resolves a
 * file tree row to a sandboxed `file://` URL before opening the tab. Mirrors
 * the finishing half of `openManualTab`; the actual URL is picked up once
 * `BrowserPane` mounts and reads it back via `browser.status`.
 */
export function focusManualTab(tabId: string): void {
  commitTab(tabId, '');
}

/**
 * Closes a browser tab — the Workbench tab's own close button, the one place
 * a session's browser can be turned off besides `SessionPanel`'s toggle
 * (unlike a manual tab, which has no other way to close). Unlike
 * `closeSessionTab`, this makes the IPC call itself, since nothing else
 * already has by the time a tab strip's own 'x' is clicked.
 */
export async function closeBrowserTab(tabId: string): Promise<void> {
  const tab = tabs.find((t) => t.tabId === tabId);
  if (!tab) return;
  if (tab.sessionId !== undefined) {
    await callIpc('browser.disable', { sessionId: tab.sessionId });
  } else {
    await callIpc('browser.closeTab', { tabId });
  }
  removeTab(tabId);
}

/** Called by `BrowserPane` after a successful navigation, so the tab strip's label tracks what the tab is actually showing. */
export function setTabUrl(tabId: string, url: string): void {
  const idx = tabs.findIndex((tab) => tab.tabId === tabId);
  if (idx === -1) return;
  tabs = [...tabs.slice(0, idx), { ...tabs[idx]!, url }, ...tabs.slice(idx + 1)];
  notify();
}

/** Test-only: clears the whole module-scoped singleton between test files. */
export function resetBrowserTabsForTests(): void {
  tabs = [];
  snapshot = { tabs };
  listeners.clear();
  workbenchOpener = null;
}
