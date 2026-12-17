import { useState } from 'react';
import { callIpc } from '../../lib/ipc.js';
import { useInvalidateInstructions } from '../../hooks/use-instructions.js';
import { emitPartRenamed } from '../../lib/part-links/index.js';
import { describeFailure } from '../../lib/operation-error.js';
import { Toast, type ToastMessage } from '../Toast.js';
import { RenamePartDialog } from './RenamePartDialog.js';
import { partFileName, partId, partSlug, type Part, type PartUsage } from '../../../shared/parts.js';

export interface PartRename {
  /** The part whose name is being typed in its row. */
  editingId: string | null;
  error: string | null;
  start: (part: Part) => void;
  cancel: () => void;
  submit: (part: Part, typed: string) => void;
  /** Dialog and toast; rendered by the list, so they outlive the renamed row. */
  ui: React.ReactElement;
}

interface Pending {
  part: Part;
  newName: string;
  usage: PartUsage;
}

/** Renaming a part: the name in the row, then a question only when something points to it. */
export function usePartRename(parts: readonly Part[]): PartRename {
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

  const rename = async (part: Part, newName: string, updateLinks: boolean): Promise<void> => {
    setPending(null);
    try {
      const result = await callIpc<{ part: Part; updated: number }>('part.rename', {
        level: part.level,
        owner: part.owner,
        name: part.name,
        newName,
        updateLinks,
      });
      emitPartRenamed({
        oldId: part.id,
        part: result.part,
        oldName: partFileName(part.name),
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

  const submit = (part: Part, typed: string): void => {
    const newName = partSlug(typed);
    const current = partFileName(part.name);
    const folder = part.name.slice(0, part.name.length - current.length);
    if (newName === current) return cancel();
    if (newName === '') return setError('Dê um nome à parte');
    if (parts.some((p) => p.id === partId(part.level, `${folder}${newName}`, part.owner))) return setError('Já existe uma parte com esse nome');
    cancel();
    void (async () => {
      try {
        const usage = await callIpc<PartUsage>('part.usage', { level: part.level, owner: part.owner, name: part.name });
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
            name={partFileName(pending.part.name)}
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
