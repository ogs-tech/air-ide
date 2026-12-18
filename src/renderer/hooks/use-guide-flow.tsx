import { useState } from 'react';
import { GuideImportDialog, GuideLevelDialog } from '../components/workspace/GuideLevelDialog.js';
import type { PartDraft } from '../components/workspace/PartPage.js';
import { Toast, type ToastMessage } from '../components/Toast.js';
import { brand } from '../../shared/brand.js';
import type { DetectedEntity } from '../../shared/detected.js';
import type { Instruction } from '../../shared/entity.js';
import { guidePartName } from '../../shared/guidance.js';
import { INSTRUCTION_OWNER, levelKey, partId, type Part, type PartLevel } from '../../shared/parts.js';
import type { Workspace } from '../../shared/workspace.js';
import { blankCustomization } from '../lib/blank-customization.js';
import type { TreeItem } from '../lib/customization-tree.js';
import { seedWorkspaceInstruction } from '../lib/instruction-seed.js';
import { IpcCallError } from '../lib/ipc.js';
import { useDetected, useImportDetected } from './use-detected.js';
import { useInstructionsList } from './use-instructions.js';
import { useParts } from './use-parts.js';

type Scope = 'personal' | 'workspace';

type Step =
  | { kind: 'level'; item: TreeItem }
  /** The level holds a channel's file the app has not imported: creating the instruction would replace it. */
  | { kind: 'import'; item: TreeItem; scope: Scope; file: DetectedEntity };

interface GuideFlowDeps {
  /** `null` at Início, where Global is the only level. */
  workspace: Workspace | null;
  openPart: (part: Part) => void;
  openDraft: (part: Part, draft: PartDraft) => void;
}

const levelOf = (scope: Scope): PartLevel => (scope === 'personal' ? { scope: 'personal' } : { scope: 'workspace' });

/**
 * "Adicionar instruções" on a plugin, skill or agent row: where it applies (not asked at Início), what is in the
 * way (a channel's file at that level, imported first), then a draft page. A guide that exists is opened instead.
 */
export function useGuideFlow({ workspace, openPart, openDraft }: GuideFlowDeps): { start: (item: TreeItem) => void; dialogs: React.ReactElement } {
  const parts = useParts().data;
  const detected = useDetected(['instruction']).data;
  const instructions = useInstructionsList().data;
  const importer = useImportDetected();
  const [step, setStep] = useState<Step | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const draftFor = (item: TreeItem, scope: Scope): void => {
    const level = levelOf(scope);
    const name = guidePartName(item.name);
    const seed: Instruction | undefined =
      scope === 'personal' ? (blankCustomization('instruction') as Instruction) : workspace === null ? undefined : seedWorkspaceInstruction(workspace);
    if (seed === undefined) return;
    const dir = scope === 'personal' ? `~/${brand.workspaceDirName}` : brand.workspaceDirName;
    const part: Part = {
      id: partId(level, name),
      type: 'part',
      level,
      owner: INSTRUCTION_OWNER,
      name,
      content: `# Como usar ${item.name}\n\n`,
      absPath: '',
      target: `${dir}/instructions/${name}.md`,
      ownerUrn: null,
      order: null,
      usedByOthers: 0,
    };
    openDraft(part, { label: item.name, seed });
  };

  const proceed = (item: TreeItem, scope: Scope): void => {
    const level = levelOf(scope);
    const name = guidePartName(item.name);
    const existing = parts?.find((p) => p.owner.kind === 'instruction' && p.name === name && levelKey(p.level) === levelKey(level));
    if (existing !== undefined) return openPart(existing);
    const hasInstruction = (instructions ?? []).some((i) =>
      scope === 'personal' ? i.scopes[0] === 'personal' : i.scopes[0] === 'workspace' && i.folder === undefined,
    );
    const file = hasInstruction ? undefined : detected?.find((d) => d.kind === 'instruction' && d.scope === scope && d.folder === undefined);
    if (file !== undefined) return setStep({ kind: 'import', item, scope, file });
    draftFor(item, scope);
  };

  const start = (item: TreeItem): void => {
    if (item.guide !== undefined) return openPart(item.guide);
    if (workspace === null) return proceed(item, 'personal');
    setStep({ kind: 'level', item });
  };

  const importFirst = (current: Extract<Step, { kind: 'import' }>): void => {
    importer.mutate(
      { id: current.file.id, kind: 'instruction' },
      {
        onSuccess: () => {
          setStep(null);
          draftFor(current.item, current.scope);
        },
        onError: (err) => {
          setStep(null);
          setToast({ variant: 'error', message: err instanceof IpcCallError ? err.message : String(err) });
        },
      },
    );
  };

  const dialogs = (
    <>
      {step?.kind === 'level' && (
        <GuideLevelDialog
          name={step.item.name}
          onCancel={() => setStep(null)}
          onPick={(scope) => {
            setStep(null);
            proceed(step.item, scope);
          }}
        />
      )}
      {step?.kind === 'import' && (
        <GuideImportDialog file={String(step.file.preview['file'] ?? step.file.path)} onCancel={() => setStep(null)} onImport={() => importFirst(step)} />
      )}
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
  return { start, dialogs };
}
