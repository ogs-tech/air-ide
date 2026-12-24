import type { Workspace } from '../../shared/workspace.js';
import type { WorkspaceService } from './services/workspace-service.js';

/**
 * Which workspace the app reopens. One with a missing folder is not reopened —
 * the app starts at Início and `missingId` says which one to show as broken.
 */
export async function resolveStartupWorkspace(
  service: Pick<WorkspaceService, 'getActive' | 'missingFolders' | 'goHome'>,
): Promise<{ active: Workspace | null; missingId: string | null }> {
  const active = await service.getActive();
  if (active === null || (await service.missingFolders(active)).length === 0) return { active, missingId: null };
  await service.goHome();
  return { active: null, missingId: active.id };
}
