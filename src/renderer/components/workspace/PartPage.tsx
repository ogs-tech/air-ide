import { useEffect, useEffectEvent, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Box } from '@mui/material';
import { useRegisterSave } from '../../hooks/use-register-save.js';
import { useUiPreferences } from '../../hooks/use-ui-settings.js';
import { useInstructionLinks } from '../../hooks/use-instruction-links.js';
import { instructionLinkSx } from '../../lib/instruction-links/styles.js';
import { invalidateHealth } from '../../hooks/use-health-report.js';
import { INSTRUCTION_PARTS_QUERY_KEY } from '../../hooks/use-instruction-parts.js';
import { callIpc } from '../../lib/ipc.js';
import { onPartRenamed, rewriteDraft } from '../../lib/instruction-links/index.js';
import { describeFailure } from '../../lib/operation-error.js';
import { MarkdownBody } from '../ds/MarkdownBodyView.js';
import { Toast, type ToastMessage } from '../Toast.js';
import { PageFooter } from './customization-page/PageFooter.js';
import { PageHeader, type PageMode } from './customization-page/PageHeader.js';
import { PathLine } from './customization-page/PathLine.js';
import type { InstructionPart } from '../../../shared/instruction-parts.js';

export interface InstructionPartPageProps {
  part: InstructionPart;
  onSaved: (saved: InstructionPart) => void;
  onDirtyChange: (dirty: boolean) => void;
  /** See `useRegisterSave`. */
  registerSave?: ((save: (() => Promise<boolean>) | null) => void) | undefined;
  active?: boolean | undefined;
}

/** One part file as a page: plain Markdown, saved as it is. */
export function InstructionPartPage({ part, onSaved, onDirtyChange, registerSave, active }: InstructionPartPageProps): React.ReactElement {
  const queryClient = useQueryClient();
  const { wordWrap } = useUiPreferences();
  const [text, setText] = useState(part.content);
  const [baseline, setBaseline] = useState(part.content);
  const [mode, setMode] = useState<PageMode>('file');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const dirty = text !== baseline;
  const { extensions } = useInstructionLinks({
    level: part.level,
    selfId: part.id,
    canCreate: false,
    onError: (message) => setToast({ variant: 'error', message }),
  });
  const file = `${part.name}.md`;

  const notifyDirtyChange = useEffectEvent((next: boolean) => onDirtyChange(next));
  useEffect(() => notifyDirtyChange(dirty), [dirty]);

  const follow = useEffectEvent((event: Parameters<typeof rewriteDraft>[2]) => {
    setText((current) => rewriteDraft(current, part.level, event));
    setBaseline((current) => rewriteDraft(current, part.level, event));
  });
  useEffect(() => onPartRenamed((event) => follow(event)), []);

  const save = async (): Promise<boolean> => {
    setSaving(true);
    const sent = text;
    try {
      const saved = await callIpc<InstructionPart>('instructionPart.save', {
        level: part.level,
        name: part.name,
        content: sent,
        isCreate: false,
      });
      setBaseline(sent);
      void queryClient.invalidateQueries({ queryKey: INSTRUCTION_PARTS_QUERY_KEY });
      void invalidateHealth(queryClient);
      setToast({ variant: 'success', message: `${file} salvo` });
      onSaved(saved);
      return true;
    } catch (err) {
      const failure = describeFailure(err, `Não foi possível salvar ${file}`);
      setToast({ variant: 'error', message: failure.message, details: failure.details });
      return false;
    } finally {
      setSaving(false);
    }
  };

  useRegisterSave(registerSave, async () => (saving || !dirty ? true : save()));

  return (
    <Box data-testid="editor-panel" sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Box sx={{ px: 2, pt: 1.5, pb: 1, display: 'flex', flexDirection: 'column', gap: 1, borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}>
        <PageHeader title={file} kindLabel="parte" mode={mode} onModeChange={setMode} />
        <PathLine scope={part.level.scope} path={decodeURI(part.target)} />
      </Box>
      <Box sx={(theme) => ({ flex: 1, minHeight: 0, overflow: 'auto', ...instructionLinkSx(theme) })}>
        {/* Stays mounted while previewing, so the cursor and undo history survive the toggle. */}
        <Box sx={{ display: mode === 'file' ? 'block' : 'none' }}>
          <MarkdownBody mode="edit" body={text} onChangeBody={setText} active={active} wordWrap={wordWrap} extensions={extensions} />
        </Box>
        {mode === 'preview' && (
          <Box sx={{ px: 2 }}>
            <MarkdownBody mode="preview" body={text} onChangeBody={setText} />
          </Box>
        )}
      </Box>
      <PageFooter
        status={dirty ? 'Alterações não salvas' : 'Salvo'}
        action={{ label: 'Salvar', disabled: saving || !dirty, onClick: () => void save() }}
      />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </Box>
  );
}
