import { useState } from 'react';
import { callIpc } from '../../lib/ipc.js';
import { useInvalidateInstructions } from '../../hooks/use-instructions.js';
import { emitPartRenamed } from '../../lib/instruction-links/index.js';
import { describeFailure } from '../../lib/operation-error.js';
import { Toast, type ToastMessage } from '../Toast.js';
import { RenamePartDialog } from './RenamePartDialog.js';
import { partId, partSlug, type InstructionPart, type PartUsage } from '../../../shared/instruction-parts.js';

export interface PartRename {
  /** The part whose name is being typed in its row. */
  editingId: string | null;
  error: string | null;
  start: (part: InstructionPart) => void;
  cancel: () => void;
  submit: (part: InstructionPart, typed: string) => void;
  /** Dialog and toast; rendered by the list, so they outlive the renamed row. */
  ui: React.ReactElement;
}

interface Pending {
  part: InstructionPart;
  newName: string;
  usage: PartUsage;
}

/** Renaming a part: the name in the row, then a question only when something points to it. */
export function usePartRename(parts: readonly InstructionPart[]): PartRename {
  const invalidate = useInvalidateInstructions();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const fail = (err: unknown): void => {
    const failure = describeFailure(err, 'Não foi possível renomear a parte');
    setToast({ variant: 'error', message: failure.message, details: failure.details });
  };

  const cancel = (): void => {
    setEditingId(null);
    setError(null);
  };

  const rename = async (part: InstructionPart, newName: string, updateLinks: boolean): Promise<void> => {
    setPending(null);
    try {
      const result = await callIpc<{ part: InstructionPart; updated: number }>('instructionPart.rename', {
        level: part.level,
        name: part.name,
        newName,
        updateLinks,
      });
      emitPartRenamed({
        oldId: part.id,
        part: result.part,
        oldName: part.name,
        newName,
        oldTarget: part.target,
        newTarget: result.part.target,
        level: part.level,
        updateLinks,
      });
      await invalidate();
      const { updated } = result;
      const links = updated === 1 ? '1 link atualizado' : `${updated} links atualizados`;
      setToast({ variant: 'success', message: updated === 0 ? 'Parte renomeada' : `Parte renomeada, ${links}` });
    } catch (err) {
      fail(err);
    }
  };

  const submit = (part: InstructionPart, typed: string): void => {
    const newName = partSlug(typed);
    if (newName === part.name) return cancel();
    if (newName === '') return setError('Dê um nome à parte');
    if (parts.some((p) => p.id === partId(part.level, newName))) return setError('Já existe uma parte com esse nome');
    cancel();
    void (async () => {
      try {
        const usage = await callIpc<PartUsage>('instructionPart.usage', { level: part.level, name: part.name });
        if (usage.users.length === 0 && usage.unreachable.length === 0) await rename(part, newName, true);
        else setPending({ part, newName, usage });
      } catch (err) {
        fail(err);
      }
    })();
  };

  return {
    editingId,
    error,
    start: (part) => {
      setError(null);
      setEditingId(part.id);
    },
    cancel,
    submit,
    ui: (
      <>
        {pending && (
          <RenamePartDialog
            name={pending.part.name}
            newName={pending.newName}
            users={pending.usage.users}
            unreachable={pending.usage.unreachable}
            onUpdate={() => void rename(pending.part, pending.newName, true)}
            onRenameOnly={() => void rename(pending.part, pending.newName, false)}
            onCancel={() => setPending(null)}
          />
        )}
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </>
    ),
  };
}
