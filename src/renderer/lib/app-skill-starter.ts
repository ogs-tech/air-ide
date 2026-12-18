// Same shape as `review-opener.ts`: a ✦ sits far from the Workbench's tab state, so the screen registers how to
// start a skill session while mounted.
import type { PartLevel } from '../../shared/parts.js';
import type { SessionAnchor } from '../../shared/session.js';

export type AppSkillRequest =
  | { name: 'commit'; folder?: string }
  /** `file`: the part to edit (its `absPath`); without it, the level's main instruction file. */
  | { name: 'instructions'; level?: PartLevel; file?: string };

let starter: ((request: AppSkillRequest) => void) | null = null;

export function registerAppSkillStarter(next: ((request: AppSkillRequest) => void) | null): void {
  starter = next;
}

/** Starts a session with the skill already invoked. A no-op if WorkspaceScreen isn't mounted. */
export function startAppSkill(request: AppSkillRequest): void {
  starter?.(request);
}

/** Where the session of a request runs: the folder it is about, else the open workspace, else Início. */
export function appSkillAnchor(request: AppSkillRequest, open: { workspaceId: string; folders: readonly string[] } | null): SessionAnchor {
  const level = request.name === 'instructions' ? request.level : undefined;
  if (!open || level?.scope === 'personal') return { kind: 'personal' };
  const workspace = { kind: 'workspace' as const, workspaceId: open.workspaceId };
  const folder = request.name === 'commit' ? request.folder : level?.folder;
  if (folder !== undefined) return { ...workspace, folders: [folder] };
  // The shared level of a multi-folder workspace is about all of its folders.
  if (level && open.folders.length > 1) return { ...workspace, folders: [...open.folders] };
  return workspace;
}
