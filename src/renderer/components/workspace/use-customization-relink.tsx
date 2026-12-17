import { useState } from 'react';
import { callIpc } from '../../lib/ipc.js';
import { RenamePartDialog } from './RenamePartDialog.js';
import type { PartUsage } from '../../../shared/parts.js';
import type { CustomizationRef } from '../../lib/customization-ref.js';

interface Pending {
  from: CustomizationRef;
  to: CustomizationRef;
  usage: PartUsage;
  resolve: () => void;
  reject: (err: unknown) => void;
}

/**
 * After a skill or agent was renamed or moved: asks only when other texts point to it. Its own links to its parts
 * follow either way. `relink` resolves once the files hold their final text.
 */
export function useCustomizationRelink(): { relink: (from: CustomizationRef, to: CustomizationRef) => Promise<void>; dialog: React.ReactElement | null } {
  const [pending, setPending] = useState<Pending | null>(null);
  const run = (from: CustomizationRef, to: CustomizationRef, updateLinks: boolean): Promise<unknown> =>
    callIpc('part.relink', { from, to, updateLinks });

  const relink = async (from: CustomizationRef, to: CustomizationRef): Promise<void> => {
    const usage = await callIpc<PartUsage>('part.linkUsage', { from, to });
    if (usage.users.length === 0 && usage.unreachable.length === 0) return void (await run(from, to, true));
    await new Promise<void>((resolve, reject) => setPending({ from, to, usage, resolve, reject }));
  };

  const answer = (updateLinks: boolean): void => {
    if (pending === null) return;
    const { from, to, resolve, reject } = pending;
    setPending(null);
    run(from, to, updateLinks).then(() => resolve(), reject);
  };

  return {
    relink,
    dialog: pending && (
      <RenamePartDialog
        name={pending.from.name}
        newName={pending.to.name}
        users={pending.usage.users}
        unreachable={pending.usage.unreachable}
        onUpdate={() => answer(true)}
        onRenameOnly={() => answer(false)}
        // Already saved under the new name, so there is nothing to cancel: only the other texts are left as they are.
        cancellable={false}
        suffix=""
        onCancel={() => answer(false)}
      />
    ),
  };
}
