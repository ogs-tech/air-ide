import { entityTabId } from '../../lib/customization-identity.js';
import type { PreviewSource } from '../../components/workspace/EditorPanel.js';
import type { WorkspaceAreaTab } from '../../lib/workspace-area-store.js';
import type { Agent, Instruction, Skill } from '../../../shared/entity.js';
import type { Part } from '../../../shared/parts.js';
import type { PartDraft } from '../../components/workspace/PartPage.js';
import type { DetectedEntity } from '../../../shared/detected.js';
import type { GitDiffSource } from '../../../shared/git.js';
import type { PersistedTab } from '../../../shared/open-editors.js';
import type { SessionAnchor } from '../../../shared/session.js';

export type EntityKind = 'skill' | 'agent';

export type OpenTab =
  // `pinned`: kept compact on the left and spared by bulk closes. `removed`: the file left the
  // disk but the tab (and any unsaved text) stays. `external`: `relPath` is an absolute path
  // outside the workspace roots, granted by a drop or "Abrir arquivo…"; never restored.
  | { id: string; kind: 'file'; relPath: string; dirty?: boolean; pinned?: boolean; removed?: boolean; external?: boolean }
  // A note's drawing (`path` is relative to the notes root and follows renames; the id never changes, or the canvas would remount). Not persisted, like notes.
  | { id: string; kind: 'drawing'; path: string; dirty?: boolean }
  | { id: string; kind: EntityKind; entity: Skill | Agent; isCreate: boolean; dirty?: boolean }
  | { id: string; kind: 'instruction'; entity: Instruction; isCreate: boolean; dirty?: boolean }
  // A renamed part keeps the tab's id, so `part.id` is what says which part it shows.
  /** `draft`: not on disk yet — an item's instructions, written by the flow that started it. Saving clears it. */
  | { id: string; kind: 'part'; part: Part; dirty?: boolean; draft?: PartDraft }
  // `scopeId`: the scope that owns the session (`null` = Início), known when it was opened from the list.
  // A session tab whose scope is not the active one is "foreign": it follows the user across switches
  // and is never saved with the active scope's tabs.
  | { id: string; kind: 'session'; anchor: SessionAnchor; sessionId: string; label: string; scopeId?: string | null }
  // A conversation running outside the app, read-only until assumed. Not persisted: it lives and dies with the external process list.
  | { id: string; kind: 'external-session'; externalId: string }
  | { id: string; kind: 'terminal'; terminalId: string }
  | { id: string; kind: 'preview'; label: string; source: PreviewSource }
  | { id: string; kind: 'history' }
  | { id: string; kind: 'config'; page: string }
  // One per workspace. Not persisted.
  | { id: `workspace:${string}`; kind: 'workspace-manage'; workspaceId: string }
  // A file a channel keeps, read-only until imported. Not persisted: it exists while the channel's file does.
  | { id: string; kind: 'detected'; item: DetectedEntity }
  // Not persisted: a server's id follows its scope and source, which a later launch may not have.
  | { id: string; kind: 'mcp'; serverId: string; label: string }
  | { id: string; kind: 'browser'; tabId: string }
  | { id: string; kind: 'git-diff'; path: string; source: GitDiffSource }
  // A proposed edit awaiting an answer. Not persisted: it dies with the process that asked.
  | { id: string; kind: 'review'; reviewId: string; sessionId: string; path: string }
  | { id: string; kind: WorkspaceAreaTab };

/** What a restore checks a saved reference against — what still exists right now. */
export interface RestoreContext {
  /** Keyed by `entityTabId`, and by the bare urn for own items (tabs saved without an identity). */
  entitiesByIdentity: ReadonlyMap<string, Skill | Agent | Instruction>;
  partsById: ReadonlyMap<string, Part>;
  terminalIds: ReadonlySet<string>;
  sessionIds: ReadonlySet<string>;
  fileExists: (relPath: string) => Promise<boolean>;
}

/** A session tab opened from another scope than `activeScopeId` (`null` = Início). */
export function isForeignSessionTab(tab: OpenTab, activeScopeId: string | null): boolean {
  return tab.kind === 'session' && tab.scopeId !== undefined && tab.scopeId !== activeScopeId;
}

/** The references worth keeping; see `PersistedTab` for what is deliberately left out. */
export function toPersisted(tabs: readonly OpenTab[]): PersistedTab[] {
  return tabs.flatMap((tab): PersistedTab[] => {
    switch (tab.kind) {
      case 'file':
        if (tab.external === true) return [];
        return [{ id: tab.id, kind: 'file', relPath: tab.relPath, ...(tab.pinned === true ? { pinned: true } : {}) }];
      case 'preview':
        return [{ id: tab.id, kind: 'file-preview', relPath: tab.source.path }];
      case 'skill':
      case 'agent':
      case 'instruction':
        return tab.isCreate ? [] : [{ id: tab.id, kind: 'entity', entityKind: tab.kind, urn: tab.entity.urn, identity: entityTabId(tab.entity) }];
      case 'part':
        return tab.draft !== undefined ? [] : [{ id: tab.id, kind: 'part', partId: tab.part.id }];
      case 'session':
        return [{ id: tab.id, kind: 'session', anchor: tab.anchor, sessionId: tab.sessionId, label: tab.label }];
      case 'terminal':
        return [{ id: tab.id, kind: 'terminal', terminalId: tab.terminalId }];
      case 'git-diff':
        return [{ id: tab.id, kind: 'git-diff', path: tab.path, source: tab.source }];
      case 'history':
        return [{ id: tab.id, kind: 'history' }];
      case 'config':
        return [{ id: tab.id, kind: 'config', page: tab.page }];
      case 'browser':
        return []; // recovered from the main process by `reconcileBrowserTabs`
      case 'drawing':
      case 'mcp':
      case 'detected':
      case 'external-session':
      case 'review':
      case 'workspace-manage':
        return [];
      default:
        return [{ id: tab.id, kind: 'area', area: tab.kind }];
    }
  });
}

/** Rebuilds the tabs whose subject still exists, in saved order. Entities come back with their current on-disk content. */
export async function restoreTabs(saved: readonly PersistedTab[], ctx: RestoreContext): Promise<OpenTab[]> {
  const restored = await Promise.all(
    saved.map(async (tab): Promise<OpenTab | null> => {
      switch (tab.kind) {
        case 'file':
          return (await ctx.fileExists(tab.relPath))
            ? { id: tab.id, kind: 'file', relPath: tab.relPath, ...(tab.pinned === true ? { pinned: true } : {}) }
            : null;
        case 'file-preview':
          return (await ctx.fileExists(tab.relPath))
            ? { id: tab.id, kind: 'preview', label: tab.relPath.split('/').pop() || tab.relPath, source: { kind: 'file', path: tab.relPath } }
            : null;
        case 'entity': {
          const entity = ctx.entitiesByIdentity.get(tab.identity ?? tab.urn);
          if (entity === undefined) return null;
          const id = entityTabId(entity);
          return tab.entityKind === 'instruction'
            ? { id, kind: 'instruction', entity: entity as Instruction, isCreate: false }
            : { id, kind: tab.entityKind, entity: entity as Skill | Agent, isCreate: false };
        }
        case 'part': {
          const part = ctx.partsById.get(tab.partId);
          return part === undefined ? null : { id: tab.id, kind: 'part', part };
        }
        case 'session':
          return ctx.sessionIds.has(tab.sessionId)
            ? { id: tab.id, kind: 'session', anchor: tab.anchor, sessionId: tab.sessionId, label: tab.label }
            : null;
        case 'terminal':
          return ctx.terminalIds.has(tab.terminalId) ? { id: tab.id, kind: 'terminal', terminalId: tab.terminalId } : null;
        case 'git-diff':
          return { id: tab.id, kind: 'git-diff', path: tab.path, source: tab.source };
        case 'history':
          return { id: tab.id, kind: 'history' };
        case 'config':
          return { id: tab.id, kind: 'config', page: tab.page };
        case 'area':
          return { id: tab.id, kind: tab.area };
      }
    }),
  );
  return restored.filter((tab): tab is OpenTab => tab !== null);
}
