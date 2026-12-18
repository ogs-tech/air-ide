import { Box, Typography } from '@mui/material';
import { useState } from 'react';
import { Download, Folder, ScrollText } from 'lucide-react';
import { entityTabId } from '../../lib/customization-identity.js';
import { CustomizationRow } from './CustomizationRow.js';
import { RowLabel, RowSignal, useInstallOver } from './RowBadgeSlot.js';
import type { TreeItem } from '../../lib/customization-tree.js';
import { Toast, type ToastMessage } from '../Toast.js';
import type { RowContextMenuAction } from './RowContextMenu.js';
import { customizationMenu, toRowActions } from './customization-menu.js';
import { useSetEntityEnabled } from '../../hooks/use-set-entity-enabled.js';
import { callIpc, IpcCallError } from '../../lib/ipc.js';
import { useInvalidateInstructions } from '../../hooks/use-instructions.js';
import { useRequestDelete } from '../../hooks/use-undoable-delete.js';
import { SessionStatusBadge } from '../SessionStatusBadge.js';
import { emitPartsRemoved } from '../../lib/part-links/index.js';
import { partId } from '../../../shared/parts.js';
import { useImportDetected } from '../../hooks/use-detected.js';
import type { DetectedEntity } from '../../../shared/detected.js';
import type { Instruction } from '../../../shared/entity.js';

type InstructionRowKind = 'personal' | 'workspace' | 'folder';

const ROW_COPY: Record<InstructionRowKind, { label: string; removeLabel?: (name: string) => string }> = {
  personal: { label: 'global.md' },
  workspace: {
    label: 'workspace.md',
    removeLabel: (name) => `Remover as instruções deste workspace (${name})?`,
  },
  folder: {
    label: 'instructions.md',
    removeLabel: (name) => `Remover as instruções desta pasta (${name})?`,
  },
};

/** An "Importar" button at the end of the row; the detected file's name is its tooltip, and importing it is also the row menu's first item. */
function DetectedFile({ detected, onImport }: { detected: DetectedEntity; onImport: () => void }): React.ReactElement {
  return (
    <Box
      component="button"
      type="button"
      data-testid="detected-file"
      title={String(detected.preview['file'] ?? detected.description)}
      onClick={(e: React.MouseEvent) => {
        e.stopPropagation();
        onImport();
      }}
      sx={(theme) => ({ flexShrink: 0, px: 0.75, borderRadius: 0.5, border: 1, borderColor: 'divider', background: 'none', cursor: 'pointer', fontSize: '0.6875rem', lineHeight: 1.6, color: 'text.secondary', whiteSpace: 'nowrap', fontFamily: theme.typography.fontFamily, '&:hover': { color: 'text.primary' } })}
    >
      Importar
    </Box>
  );
}

interface InstructionTreeRowProps {
  kind: InstructionRowKind;
  instruction: Instruction | null | undefined;
  seed: () => Instruction;
  onOpen: (entity: Instruction, isCreate: boolean) => void;
  /** Opens the file a channel keeps at this level, read-only. */
  onOpenDetected?: (item: DetectedEntity) => void;
  /** Right-click → "New Action" — opens a brand-new session with a draft first message referencing this instruction. Gated on `instruction` being configured (nothing to reference otherwise), and offered for `kind="personal"` too, since starting a session from it is meaningful too. */
  onNewAction?: (entity: Instruction) => void;
  /** Overrides the default `data-testid` (`${kind}-instruction-row`). */
  testId?: string;
  /** Overrides the row's "instructions" label — e.g. the instruction's own name, when a workspace lists several. */
  label?: string;
  /** Tree nesting level, matching `FolderTree`'s `TreeNode` indent formula (`pl: 1.5 + depth * 2`). Defaults to `0` (top-level, unindented). */
  depth?: number;
  /**
   * A file of this level that the app does not own, found in a harness's own config. While the
   * level has no Instruction, the row offers it ("Importar"); a click on the row itself still
   * starts an empty one.
   */
  detected?: DetectedEntity | undefined;
  /** The row in the Customizações tree: its label (with the folder tag) and trailing tag. */
  item?: TreeItem;
  /** Given only when the instruction has parts: the chevron that folds them, apart from the name that opens. */
  partsToggle?: { count: number; expanded: boolean; onToggle: () => void };
  /** The row's ✦: a session that edits this level's instructions. Absent = no channel can run it. */
  onAskAi?: () => void;
}

const TAG_SX = { flexShrink: 0, fontSize: '0.75rem', whiteSpace: 'nowrap', mr: 0.5 } as const;

const AI_LABEL = 'Editar instruções com IA';

/** How many references to missing parts this instruction holds; their names are the tooltip. */
function BrokenReferences({ names }: { names: string[] }): React.ReactElement {
  return (
    <Typography
      component="span"
      data-testid="row-tag-broken"
      title={`Referência quebrada: ${names.map((n) => `${n}.md`).join(', ')}`}
      sx={{ ...TAG_SX, color: 'error.main' }}
    >
      {names.length === 1 ? '1 referência' : `${names.length} referências`}
    </Typography>
  );
}

/**
 * A pinned tree-node row for the personal/workspace instruction —
 * sits at the top of a file list (FolderTree, or Início's management list), styled identically to a folder/file row (same icon size,
 * same trailing action-icon treatment) so it reads as one more node rather
 * than a distinct UI concept.
 */
export function InstructionTreeRow({ kind, instruction, seed, onOpen, onOpenDetected, onNewAction, testId, label, depth = 0, detected, item, partsToggle, onAskAi }: InstructionTreeRowProps): React.ReactElement {
  const copy = ROW_COPY[kind];
  const rowTestId = testId ?? `${kind}-instruction-row`;
  const invalidate = useInvalidateInstructions();
  const requestDelete = useRequestDelete();
  const setEnabled = useSetEntityEnabled();
  const installOver = useInstallOver(item);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const importer = useImportDetected();
  const offered = instruction == null ? detected : undefined;
  const apply = (item: DetectedEntity): void =>
    importer.mutate(
      { id: item.id },
      {
        onSuccess: (result) => {
          const imported = (result as { entity?: Instruction } | undefined)?.entity;
          if (imported) onOpen(imported, false);
        },
        onError: (err) => setToast({ variant: 'error', message: err instanceof IpcCallError ? err.message : String(err) }),
      },
    );
  const canDelete = instruction != null && copy.removeLabel !== undefined;
  const enabled = instruction?.enabled !== false;
  const toggle = (): void => {
    if (instruction) setEnabled.mutate({ urn: instruction.urn, enabled: !enabled });
  };
  // While the level has no instruction, the file found there is offered: its menu imports it.
  const actions = (): RowContextMenuAction[] => {
    if (instruction) {
      return toRowActions(
        customizationMenu({
          entity: instruction,
          enabled,
          readOnly: false,
          detected: false,
          canInstallOver: installOver.available,
          hasUndo: false,
          newAction: onNewAction !== undefined,
        }),
        {
          toggle,
          ...(canDelete ? { delete: () => handleDelete() } : {}),
          installOver: installOver.run,
          ...(onNewAction ? { 'new-action': () => onNewAction(instruction) } : {}),
        },
      );
    }
    if (!offered) return [];
    return toRowActions(
      customizationMenu({ entity: { kind: 'instruction', name: offered.name, scopes: ['personal'] }, enabled: true, readOnly: false, detected: true, canInstallOver: false, hasUndo: false, newAction: false }),
      { import: () => apply(offered) },
    ).map((a) => (a.key === 'import' ? { ...a, glyph: Download, label: `Importar ${String(offered.preview['file'] ?? 'arquivo detectado')}` } : a));
  };

  const handleDelete = (): void => {
    if (!instruction || !copy.removeLabel) return;
    const { name } = instruction;
    const level = instruction.scopes[0] === 'workspace'
      ? { scope: 'workspace' as const, ...(instruction.folder !== undefined ? { folder: instruction.folder } : {}) }
      : { scope: 'personal' as const };
    const key = entityTabId(instruction);
    requestDelete({
      key,
      // The instruction's part files go with it.
      closes: [key, `part:${partId(level, '')}`],
      message: `"${name}" excluído`,
      commit: async () => {
        await callIpc('instruction.delete', { name, removeSymlinks: true });
        emitPartsRemoved((part) => partId(part.level, '') === partId(level, ''));
        await invalidate();
      },
    });
  };

  return (
    <>
      <CustomizationRow
        item={item}
        testId={rowTestId}
        {...(instruction ? { identity: entityTabId(instruction) } : {})}
        depth={depth}
        glyph={kind === 'folder' && label === undefined ? Folder : ScrollText}
        label={
          item === undefined ? (
            (label ?? copy.label)
          ) : kind === 'folder' ? (
            (label ?? item.name)
          ) : (
            <RowLabel item={item} {...(label !== undefined ? { label } : {})} />
          )
        }
        description={instruction?.description}
        {...(instruction == null ? { muted: true } : {})}
        {...(partsToggle
          ? {
              chevron: partsToggle.expanded ? ('expanded' as const) : ('collapsed' as const),
              onChevronClick: partsToggle.onToggle,
              chevronLabel: partsToggle.expanded ? 'Recolher partes' : 'Expandir partes',
            }
          : {})}
        onOpen={() => {
          // A level that only has a file of a channel opens that file; Importar is its own button.
          if (offered && onOpenDetected) onOpenDetected(offered);
          else onOpen(instruction ?? seed(), !instruction);
        }}
        menu={actions}
        {...(onAskAi ? { quickAction: { kind: 'ai' as const, label: AI_LABEL, testId: `row-ai-${rowTestId}`, onClick: onAskAi } } : {})}
        {...(instruction ? { onActivate: toggle } : {})}
        badge={
          <>
            {partsToggle && !partsToggle.expanded && (
              <Typography component="span" sx={{ ...TAG_SX, color: 'text.secondary' }}>
                {partsToggle.count === 1 ? '1 parte' : `${partsToggle.count} partes`}
              </Typography>
            )}
            {item?.status?.brokenParts?.length ? <BrokenReferences names={item.status.brokenParts} /> : null}
            {instruction ? (
              item ? <RowSignal item={item} anchorUrn={instruction.urn} /> : <SessionStatusBadge anchor={{ kind: 'entity', urn: instruction.urn }} />
            ) : offered ? (
              <DetectedFile detected={offered} onImport={() => apply(offered)} />
            ) : null}
          </>
        }
      />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
      {installOver.toast}
    </>
  );
}
