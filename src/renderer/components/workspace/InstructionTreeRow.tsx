import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import { useState } from 'react';
import { Download, Folder, ScrollText, Sparkles } from 'lucide-react';
import { Icon } from '../ds/Icon.js';
import { TreeRow } from '../ds/TreeRow.js';
import { RowMenuButton } from './RowMenuButton.js';
import { treeIndent } from './TreeGroup.js';
import { RowLabel, RowSignal, useInstallOver } from './RowBadgeSlot.js';
import type { TreeItem } from '../../lib/customization-tree.js';
import { Toast, type ToastMessage } from '../Toast.js';
import { RowContextMenu, useRowContextMenu, type RowContextMenuAction } from './RowContextMenu.js';
import { customizationMenu, toRowActions } from './customization-menu.js';
import { useSetEntityEnabled } from '../../hooks/use-set-entity-enabled.js';
import { callIpc, IpcCallError } from '../../lib/ipc.js';
import { useInvalidateInstructions } from '../../hooks/use-instructions.js';
import { useRequestDelete } from '../../hooks/use-undoable-delete.js';
import { SessionStatusBadge } from '../SessionStatusBadge.js';
import { emitPartsRemoved } from '../../lib/instruction-links/index.js';
import { partId } from '../../../shared/instruction-parts.js';
import { useImportDetected } from '../../hooks/use-detected.js';
import type { DetectedEntity } from '../../../shared/detected.js';
import type { Instruction } from '../../../shared/entity.js';

type InstructionRowKind = 'personal' | 'workspace' | 'folder';

const ROW_COPY: Record<InstructionRowKind, { label: string; removeLabel?: (name: string) => string }> = {
  personal: { label: 'Instruções globais' },
  workspace: {
    label: 'Instruções',
    removeLabel: (name) => `Remover as instruções deste workspace (${name})?`,
  },
  folder: {
    label: 'Instruções',
    removeLabel: (name) => `Remover as instruções desta pasta (${name})?`,
  },
};

/** An "Importar" chip at the end of the row; the detected file's name is its tooltip, and importing it is also the row menu's first item. */
function DetectedFile({ detected }: { detected: DetectedEntity }): React.ReactElement {
  return (
    <Box
      component="span"
      data-testid="detected-file"
      title={String(detected.preview['file'] ?? detected.description)}
      sx={(theme) => ({ flexShrink: 0, px: 0.75, borderRadius: 0.5, border: 1, borderColor: 'divider', fontSize: '0.6875rem', lineHeight: 1.6, color: 'text.secondary', whiteSpace: 'nowrap', fontFamily: theme.typography.fontFamily })}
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
  /** Right-click → "Preview". Omitted entirely (no context menu) while `instruction` is null/undefined — nothing saved yet to preview. */
  onPreview?: (entity: Instruction) => void;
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

/** The "✦" a tree row reveals on hover, beside its "⋯". */
function AskAiButton({ testId, onClick }: { testId: string; onClick: () => void }): React.ReactElement {
  return (
    <Tooltip title={AI_LABEL}>
      <IconButton
        size="small"
        data-testid={testId}
        aria-label={AI_LABEL}
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        sx={{ p: 0.25 }}
      >
        <Icon glyph={Sparkles} size={14} />
      </IconButton>
    </Tooltip>
  );
}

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
export function InstructionTreeRow({ kind, instruction, seed, onOpen, onPreview, onNewAction, testId, label, depth = 0, detected, item, partsToggle, onAskAi }: InstructionTreeRowProps): React.ReactElement {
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
  const rowMenu = useRowContextMenu<Instruction>();
  // While the level has no instruction, the file found there is offered: the row recedes and its menu imports it.
  const offeredMenu = useRowContextMenu<DetectedEntity>();
  const offeredActions: RowContextMenuAction[] =
    offeredMenu.state && offered
      ? toRowActions(
          customizationMenu({ entity: { kind: 'instruction', name: offered.name, scopes: ['personal'] }, enabled: true, readOnly: false, detected: true, canInstallOver: false, hasUndo: false, newAction: false }),
          { import: () => apply(offered) },
        ).map((a) => (a.key === 'import' ? { ...a, glyph: Download, label: `Importar ${String(offered.preview['file'] ?? 'arquivo detectado')}` } : a))
      : [];
  const rowMenuTarget = rowMenu.state?.target;
  const rowMenuActions = rowMenuTarget
    ? toRowActions(
        customizationMenu({
          entity: rowMenuTarget,
          enabled: rowMenuTarget.enabled !== false,
          readOnly: false,
          detected: false,
          canInstallOver: installOver.available,
          hasUndo: false,
          newAction: onNewAction !== undefined,
        }),
        {
          ...(onPreview ? { open: () => onPreview(rowMenuTarget) } : {}),
          edit: () => onOpen(rowMenuTarget, false),
          toggle: () => setEnabled.mutate({ urn: rowMenuTarget.urn, enabled: rowMenuTarget.enabled === false }),
          ...(canDelete ? { delete: () => handleDelete() } : {}),
          installOver: installOver.run,
          ...(onNewAction ? { 'new-action': () => onNewAction(rowMenuTarget) } : {}),
        },
      )
    : [];

  const handleDelete = (): void => {
    if (!instruction || !copy.removeLabel) return;
    const { name, urn } = instruction;
    requestDelete({
      key: urn,
      message: `"${name}" excluído`,
      commit: async () => {
        await callIpc('instruction.delete', { name, removeSymlinks: true });
        // The instruction's part files go with it.
        const level = partId(
          instruction.scopes[0] === 'workspace'
            ? { scope: 'workspace', ...(instruction.folder !== undefined ? { folder: instruction.folder } : {}) }
            : { scope: 'personal' },
          '',
        );
        emitPartsRemoved((part) => partId(part.level, '') === level);
        await invalidate();
      },
    });
  };

  return (
    <>
      <TreeRow
        testId={rowTestId}
        pl={treeIndent(depth)}
        glyph={kind === 'folder' && label === undefined ? Folder : ScrollText}
        primary={
          item === undefined ? (
            (label ?? copy.label)
          ) : kind === 'folder' ? (
            (label ?? item.name)
          ) : (
            <RowLabel item={item} {...(label !== undefined ? { label } : {})} />
          )
        }
        labelVariant="item"
        density="comfortable"
        mutedStyle={offered ? 'recede' : 'quiet'}
        muted={instruction == null || (item?.entity.kind === 'instruction' && item.entity.context === true)}
        {...(partsToggle
          ? {
              chevron: partsToggle.expanded ? ('expanded' as const) : ('collapsed' as const),
              onChevronClick: partsToggle.onToggle,
              chevronLabel: partsToggle.expanded ? 'Recolher partes' : 'Expandir partes',
            }
          : {})}
        onClick={() => onOpen(instruction ?? seed(), !instruction)}
        onContextMenu={(e) => {
          if (instruction) rowMenu.openMenu(e, instruction);
          else if (offered) offeredMenu.openMenu(e, offered);
        }}
        {...(onAskAi || instruction || offered
          ? {
              actions: (
                <>
                  {onAskAi && <AskAiButton testId={`row-ai-${rowTestId}`} onClick={onAskAi} />}
                  {instruction ? (
                    <RowMenuButton testId={`row-actions-${rowTestId}-btn`} label="Ações" onOpen={(e) => rowMenu.openMenu(e, instruction)} />
                  ) : offered ? (
                    <RowMenuButton testId={`row-actions-${rowTestId}-btn`} label="Ações" onOpen={(e) => offeredMenu.openMenu(e, offered)} />
                  ) : null}
                </>
              ),
            }
          : {})}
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
              <DetectedFile detected={offered} />
            ) : null}
          </>
        }
      />
      <RowContextMenu state={rowMenu.state} onClose={rowMenu.closeMenu} actions={rowMenuActions} />
      <RowContextMenu state={offeredMenu.state} onClose={offeredMenu.closeMenu} actions={offeredActions} />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
      {installOver.toast}
    </>
  );
}
