import { useEffect, useRef, useState } from 'react';
import { Box, InputBase, Tooltip, Typography } from '@mui/material';
import { Link2, Pencil, TextAlignStart, TextCursorInput, Trash2 } from 'lucide-react';
import { Icon } from '../ds/Icon.js';
import { TreeRow } from '../ds/TreeRow.js';
import { treeIndent } from './TreeGroup.js';
import { RowContextMenu, useRowContextMenu, type RowContextMenuAction } from './RowContextMenu.js';
import { RowMenuButton } from './RowMenuButton.js';
import { useRequestDelete } from '../../hooks/use-undoable-delete.js';
import { useInvalidateInstructions } from '../../hooks/use-instructions.js';
import { emitPartsRemoved } from '../../lib/instruction-links/index.js';
import { callIpc } from '../../lib/ipc.js';
import type { PartRename } from './use-part-rename.js';
import type { InstructionPart } from '../../../shared/instruction-parts.js';

const SIGNAL_SX = { display: 'inline-flex', alignItems: 'center', gap: 0.25, flexShrink: 0, mr: 0.5, fontSize: '0.75rem', color: 'text.secondary', whiteSpace: 'nowrap' } as const;

/** How many other texts point to the part; "sem uso" when not even its own instruction mentions it. */
function PartSignal({ part }: { part: InstructionPart }): React.ReactElement | null {
  if (part.usedByOthers > 0) {
    const label =
      part.usedByOthers === 1 ? 'Usada em 1 outra instrução' : `Usada em ${part.usedByOthers} outras instruções`;
    return (
      <Tooltip title={label}>
        <Box component="span" role="img" aria-label={label} sx={SIGNAL_SX}>
          <Icon glyph={Link2} size={12} />
          {part.usedByOthers}
        </Box>
      </Tooltip>
    );
  }
  if (part.order !== null) return null;
  return (
    <Typography component="span" sx={SIGNAL_SX}>
      sem uso
    </Typography>
  );
}

/** The name, edited in place. */
function NameField({ part, rename }: { part: InstructionPart; rename: PartRename }): React.ReactElement {
  const [value, setValue] = useState(part.name);
  const input = useRef<HTMLInputElement>(null);
  // Not `autoFocus`: the menu that asked for the rename still traps focus in the commit that mounts this field.
  useEffect(() => {
    const timer = setTimeout(() => input.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Box component="span" sx={{ display: 'block' }} onClick={(e) => e.stopPropagation()}>
      <InputBase
        inputRef={input}
        fullWidth
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={rename.cancel}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') rename.submit(part, value);
          else if (e.key === 'Escape') rename.cancel();
        }}
        inputProps={{ 'aria-label': 'Novo nome da parte', 'aria-invalid': rename.error !== null }}
        sx={(theme) => ({ fontSize: '0.8125rem', bgcolor: theme.ogs.surfaces.input, px: 0.5, '& input': { py: 0 } })}
      />
      {rename.error !== null && (
        <Typography component="span" role="alert" sx={{ display: 'block', fontSize: '0.75rem', color: 'error.main' }}>
          {rename.error}
        </Typography>
      )}
    </Box>
  );
}

interface InstructionPartRowProps {
  part: InstructionPart;
  depth: number;
  onOpen: (part: InstructionPart) => void;
  rename: PartRename;
}

/** One part file, listed under the instruction of its level. */
export function InstructionPartRow({ part, depth, onOpen, rename }: InstructionPartRowProps): React.ReactElement {
  const requestDelete = useRequestDelete();
  const invalidate = useInvalidateInstructions();
  const menu = useRowContextMenu<InstructionPart>();
  const editing = rename.editingId === part.id;
  const testId = `instruction-part-row-${part.id}`;

  const remove = (): void =>
    requestDelete({
      key: part.id,
      message: `"${part.name}" excluído`,
      commit: async () => {
        await callIpc('instructionPart.delete', { level: part.level, name: part.name });
        emitPartsRemoved((other) => other.id === part.id);
        await invalidate();
      },
    });
  const actions: RowContextMenuAction[] = [
    { key: 'edit', label: 'Editar', glyph: Pencil, onSelect: () => onOpen(part) },
    { key: 'rename', label: 'Renomear', glyph: TextCursorInput, onSelect: () => rename.start(part) },
    { key: 'delete', label: 'Excluir', glyph: Trash2, onSelect: remove },
  ];

  return (
    <>
      <TreeRow
        testId={testId}
        pl={treeIndent(depth)}
        chevron="spacer"
        glyph={TextAlignStart}
        primary={editing ? <NameField part={part} rename={rename} /> : part.name}
        labelVariant="item"
        density="comfortable"
        muted={part.order === null && part.usedByOthers === 0}
        mutedStyle="quiet"
        {...(editing
          ? {}
          : {
              badge: <PartSignal part={part} />,
              onClick: () => onOpen(part),
              onContextMenu: (e: React.MouseEvent) => menu.openMenu(e, part),
              actions: <RowMenuButton testId={`row-actions-${testId}-btn`} label="Ações" onOpen={(e) => menu.openMenu(e, part)} />,
            })}
      />
      <RowContextMenu state={menu.state} onClose={menu.closeMenu} actions={actions} disableRestoreFocus />
    </>
  );
}
