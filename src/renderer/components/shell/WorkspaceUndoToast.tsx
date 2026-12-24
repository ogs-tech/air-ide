import { useEffect, useState } from 'react';
import { Toast } from '../Toast.js';
import { UNDO_DELETE_WINDOW_MS } from '../../hooks/use-undoable-delete.js';
import { useActiveWorkspace, useRestoreWorkspace } from '../../hooks/use-workspaces.js';
import { useContextNavigation } from '../../hooks/use-context-navigation.js';
import { useSessions } from '../../hooks/use-sessions.js';
import { useTerminals } from '../../hooks/use-terminals.js';
import { clearWorkspaceUndo, useWorkspaceUndoOffer, type WorkspaceUndoOffer } from '../../lib/workspace-undo-store.js';
import { confirmDiscardUnsavedTabs, confirmQuit } from '../../lib/workspace-tabs-guard.js';
import { openWorkspaceManage } from '../../lib/workspace-area-store.js';

/** The "Desfazer" of removing a folder or a workspace. Lives in the shell, so it outlasts the tab that offered it. */
export function WorkspaceUndoToast(): React.ReactElement {
  const offer = useWorkspaceUndoOffer();
  const { data: activeWorkspace } = useActiveWorkspace();
  const { data: sessions } = useSessions();
  const { data: terminals } = useTerminals(activeWorkspace != null);
  const restore = useRestoreWorkspace();
  const { switchTo } = useContextNavigation();
  const [error, setError] = useState<string | null>(null);

  const id = offer?.before.id;
  const isOpen = id !== undefined && activeWorkspace?.id === id;
  // Undo rebuilds the workspace, which would end whatever has started in it since.
  const busy =
    id !== undefined &&
    ((sessions ?? []).some((s) => s.scopeId === id && s.status === 'running') ||
      (isOpen && (terminals ?? []).some((t) => t.workspaceId === id && t.status === 'running')));
  useEffect(() => {
    if (busy) clearWorkspaceUndo();
  }, [busy]);

  const undo = async ({ before, reopen, leavesMissing }: WorkspaceUndoOffer): Promise<void> => {
    clearWorkspaceUndo();
    // Restoring the open workspace rebuilds it: unsaved edits are settled first. With a folder
    // missing, main goes to Início instead, so the tabs have to go with the workspace.
    const goesHome = isOpen && leavesMissing === true;
    if (isOpen && !(await (goesHome ? confirmDiscardUnsavedTabs({ terminalsConfirmed: true }) : confirmQuit()))) return;
    await restore.mutateAsync(before);
    if (goesHome) openWorkspaceManage(before.id);
    if (reopen) await switchTo(before.id);
  };

  if (error !== null) return <Toast toast={{ variant: 'error', message: error }} onDismiss={() => setError(null)} />;
  return (
    <Toast
      key={offer?.key}
      durationMs={UNDO_DELETE_WINDOW_MS}
      onDismiss={clearWorkspaceUndo}
      toast={
        offer === null || busy
          ? null
          : {
              variant: 'success',
              message: offer.message,
              action: {
                label: 'Desfazer',
                onClick: () => {
                  undo(offer).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
                },
              },
            }
      }
    />
  );
}
