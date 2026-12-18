import { useState } from 'react';
import { itemIdentity } from '../../lib/customization-identity.js';
import { CustomizationRow } from './CustomizationRow.js';
import { RowLabel, RowSignal } from './RowBadgeSlot.js';
import { customizationMenu, toRowActions } from './customization-menu.js';
import { useSetEntityEnabled } from '../../hooks/use-set-entity-enabled.js';
import type { RowContextMenuAction } from './RowContextMenu.js';
import { useDeleteHook } from '../../hooks/use-hooks.js';
import { useImportDetected } from '../../hooks/use-detected.js';
import { useRequestDelete } from '../../hooks/use-undoable-delete.js';
import { describeHookHandler } from '../../lib/describe-hook-handler.js';
import { Toast, type ToastMessage } from '../Toast.js';
import { IpcCallError } from '../../lib/ipc.js';
import type { TreeItem } from '../../lib/customization-tree.js';
import { HookEditorDialog } from '../../screens/hooks/HookEditorDialog.js';

/** One hook: a click edits the user's own; detected ones import from the menu; a plugin's is read-only. */
export function HookTreeRow({ item, depth = 1 }: { item: TreeItem; depth?: number }): React.ReactElement | null {
  const del = useDeleteHook();
  const requestDelete = useRequestDelete();
  const setEnabled = useSetEntityEnabled();
  const importer = useImportDetected();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [editing, setEditing] = useState(false);
  if (item.entity.kind !== 'hook') return null;
  const hook = item.entity.value;
  const onMutationError = (err: unknown): void => setToast({ variant: 'error', message: err instanceof IpcCallError ? err.message : String(err) });
  const detectedId = hook.source.kind === 'detected' && hook.source.importable ? hook.source.detectedId : undefined;
  const runImport = detectedId !== undefined ? (): void => importer.mutate({ id: detectedId }, { onError: onMutationError }) : undefined;

  const handleDelete = (): void =>
    requestDelete({ key: itemIdentity(item), message: `"${item.name}" excluído`, commit: () => del.mutateAsync(hook) });
  const own = hook.source.kind === 'workspace';
  const enabled = hook.enabled !== false;
  const toggle = (): void => setEnabled.mutate({ urn: item.urn, enabled: !enabled }, { onError: onMutationError });
  const actions = (): RowContextMenuAction[] =>
    toRowActions(
      customizationMenu({
        entity: { kind: 'hook', name: hook.id, scopes: ['personal'] },
        enabled,
        readOnly: hook.source.kind === 'plugin' ? 'plugin' : false,
        detected: hook.source.kind === 'detected',
        canInstallOver: false,
        hasUndo: false,
        newAction: false,
      }),
      {
        ...(runImport !== undefined ? { import: runImport } : {}),
        ...(own ? { toggle, delete: handleDelete } : {}),
      },
    );

  return (
    <>
      <CustomizationRow
        item={item}
        depth={depth}
        label={<RowLabel item={item} />}
        description={describeHookHandler(hook.handler)}
        menu={actions}
        {...(own ? { onOpen: () => setEditing(true), onActivate: toggle } : {})}
        badge={<RowSignal item={item} />}
      />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
      {editing && (
        <HookEditorDialog open mode="edit" initial={hook} scope="personal" onClose={() => setEditing(false)} onSaved={() => undefined} />
      )}
    </>
  );
}
