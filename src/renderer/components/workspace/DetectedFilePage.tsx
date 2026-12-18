import { useState } from 'react';
import { Box } from '@mui/material';
import { useImportDetected } from '../../hooks/use-detected.js';
import { IpcCallError } from '../../lib/ipc.js';
import { MarkdownBody } from '../ds/MarkdownBodyView.js';
import { Toast, type ToastMessage } from '../Toast.js';
import { PageFooter } from './customization-page/PageFooter.js';
import { PageHeader, type PageMode } from './customization-page/PageHeader.js';
import { PathLine } from './customization-page/PathLine.js';
import type { DetectedEntity } from '../../../shared/detected.js';
import type { Instruction } from '../../../shared/entity.js';

export interface DetectedFilePageProps {
  item: DetectedEntity;
  /** The instruction the file became: its page replaces this one. */
  onImported: (entity: Instruction) => void;
}

/** A file a channel keeps its instructions in, shown as it is, until it is imported. */
export function DetectedFilePage({ item, onImported }: DetectedFilePageProps): React.ReactElement {
  const importer = useImportDetected();
  const [mode, setMode] = useState<PageMode>('file');
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const file = String(item.preview['file'] ?? item.path);
  const content = String(item.preview['content'] ?? '');

  const runImport = (): void =>
    void importer.mutateAsync({ id: item.id }).then(
      (result) => {
        const entity = (result as { entity?: Instruction } | undefined)?.entity;
        if (entity) onImported(entity);
      },
      (err: unknown) => setToast({ variant: 'error', message: err instanceof IpcCallError ? err.message : String(err) }),
    );

  return (
    <Box data-testid="editor-panel" sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Box sx={{ px: 2, pt: 1.5, pb: 1, display: 'flex', flexDirection: 'column', gap: 1, borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}>
        <PageHeader title={file} kindLabel="arquivo detectado" mode={mode} onModeChange={setMode} />
        <PathLine scope={item.scope} path={item.path} origin={item.harness === 'cursor' ? 'Cursor' : 'Claude'} readOnly />
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <Box sx={{ display: mode === 'file' ? 'block' : 'none' }}>
          <MarkdownBody mode="edit" body={content} onChangeBody={() => undefined} disabled language="markdown" />
        </Box>
        {mode === 'preview' && (
          <Box sx={{ px: 2 }}>
            <MarkdownBody mode="preview" body={content} onChangeBody={() => undefined} />
          </Box>
        )}
      </Box>
      <PageFooter
        status={item.importable ? 'Detectado no canal' : (item.reason ?? 'Não pode ser importado')}
        action={item.importable ? { label: 'Importar', disabled: importer.isPending, onClick: runImport } : undefined}
      />
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </Box>
  );
}
