import type { Area } from '../components/shell/nav.js';
import type { WorkspaceListing } from '../../shared/workspace.js';

// Module-scoped, not a React Context — same rationale as
// `workspace-tabs-guard.ts`: the TopNav sync pill sits ABOVE WorkspaceScreen
// and has no prop path down into its locally-owned Workbench tab state, so
// asking WorkspaceScreen to open its Diagnóstico tab goes through the same
// registered-callback shape WorkspaceScreen already uses for its unsaved-tabs
// guard and history applier. Starter Pack/Marketplaces/Diagnóstico's own
// entry points (the Explorer Panel's pinned rows) are already inside
// WorkspaceScreen, so they call its `openAreaTab` directly — no registry
// needed there.

export type WorkspaceAreaTab = Exclude<Area, 'workspace'>;

let opener: ((area: WorkspaceAreaTab) => void) | null = null;

/** Called by `WorkspaceScreen` while mounted; pass `null` on unmount. */
export function registerAreaOpener(next: ((area: WorkspaceAreaTab) => void) | null): void {
  opener = next;
}

/** Opens (or focuses) the given area's Workbench tab. A no-op if WorkspaceScreen isn't mounted. */
export function openWorkspaceArea(area: WorkspaceAreaTab): void {
  opener?.(area);
}

// Config works the same way: the header button and ⌘, sit outside
// WorkspaceScreen, which owns the Explorer view and the Workbench tabs.
let configOpener: ((page?: string) => void) | null = null;

/** Called by `WorkspaceScreen` while mounted; pass `null` on unmount. */
export function registerConfigOpener(next: ((page?: string) => void) | null): void {
  configOpener = next;
}

/**
 * Shows the Explorer's Config view and focuses a Config tab: `page`, else the
 * last one in front, else the default. A no-op if WorkspaceScreen isn't mounted.
 */
export function openConfig(page?: string): void {
  configOpener?.(page);
}

// An MCP server's page: its row sits deep in the customizations tree, which has no prop path to the Workbench tabs.
let mcpOpener: ((server: { id: string; name: string }) => void) | null = null;

/** Called by `WorkspaceScreen` while mounted; pass `null` on unmount. */
export function registerMcpOpener(next: ((server: { id: string; name: string }) => void) | null): void {
  mcpOpener = next;
}

/** Opens (or focuses) the server's Workbench tab — one per server. A no-op if WorkspaceScreen isn't mounted. */
export function openMcpPage(server: { id: string; name: string }): void {
  mcpOpener?.(server);
}

// A workspace's management tab: asked for from the footer, the lists and any switch that cannot happen.
let manageOpener: ((id: string) => void) | null = null;

/** Called by `WorkspaceScreen` while mounted; pass `null` on unmount. */
export function registerWorkspaceManageOpener(next: ((id: string) => void) | null): void {
  manageOpener = next;
}

/** Opens (or focuses) the workspace's management tab — one per workspace. A no-op if WorkspaceScreen isn't mounted. */
export function openWorkspaceManage(id: string): void {
  manageOpener?.(id);
}

/**
 * A workspace with a missing folder does not open: its management tab does.
 * Asked before anything is torn down; returns whether that was the case.
 */
export function openManageIfMissing(workspace: WorkspaceListing | undefined): boolean {
  if (!workspace?.missingFolders?.length) return false;
  openWorkspaceManage(workspace.id);
  return true;
}
