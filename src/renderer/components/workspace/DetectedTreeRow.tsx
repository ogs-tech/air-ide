import { useState } from 'react';
import { CustomizationRow } from './CustomizationRow.js';
import { RowLabel, RowSignal } from './RowBadgeSlot.js';
import { customizationMenu, toRowActions } from './customization-menu.js';
import { Toast, type ToastMessage } from '../Toast.js';
import { useImportDetected } from '../../hooks/use-detected.js';
import { IpcCallError } from '../../lib/ipc.js';
import type { TreeItem } from '../../lib/customization-tree.js';
import type { Agent, Skill } from '../../../shared/entity.js';

interface DetectedTreeRowProps {
  item: TreeItem;
  depth?: number;
  /** The imported item, to open it. */
  onImported: (entity: Skill | Agent) => void;
}

/**
 * A skill or agent found in Claude's or Cursor's own folders, read-only until imported (menu: Importar). Where it was
 * found is in the tooltip, not on the row.
 */
export function DetectedTreeRow({ item, depth = 1, onImported }: DetectedTreeRowProps): React.ReactElement | null {
  const importer = useImportDetected();
  const [toast, setToast] = useState<ToastMessage | null>(null);
  if (item.entity.kind !== 'detected') return null;
  const detected = item.entity.value;

  // A promise, not `mutate`'s callbacks: the import takes this row off the list before they would run.
  const runImport = (): void =>
    void importer.mutateAsync({ id: detected.id }).then(
      (result) => {
        const entity = (result as { entity?: Skill | Agent } | undefined)?.entity;
        if (entity) onImported(entity);
      },
      (err: unknown) => setToast({ variant: 'error', message: err instanceof IpcCallError ? err.message : String(err) }),
    );
  const menu = customizationMenu({
    entity: { kind: detected.kind === 'agent' ? 'agent' : 'skill', name: detected.name, scopes: ['personal'] },
    enabled: true,
    readOnly: false,
    detected: true,
    canInstallOver: false,
    hasUndo: false,
    newAction: false,
  });

  return (
    <>
      <CustomizationRow
        item={item}
        depth={depth}
        label={<RowLabel item={item} />}
        description={detected.path}
        menu={() => (detected.importable ? toRowActions(menu, { import: runImport }) : [])}
        badge={<RowSignal item={item} />}
      />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
