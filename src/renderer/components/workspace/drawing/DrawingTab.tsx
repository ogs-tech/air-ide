import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Box } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useQuery } from '@tanstack/react-query';
import { FileX } from 'lucide-react';
import { EmptyState } from '../../ds/EmptyState.js';
import { Toast, type ToastMessage } from '../../Toast.js';
import { useAutosave } from '../../../hooks/use-autosave.js';
import { useRegisterSave } from '../../../hooks/use-register-save.js';
import { useSaveDrawing } from '../../../hooks/use-notes.js';
import { useActiveWorkspace } from '../../../hooks/use-workspaces.js';
import { callIpc } from '../../../lib/ipc.js';
import { describeFailure } from '../../../lib/operation-error.js';
import type { DrawingFiles } from './DrawingCanvas.js';

// Excalidraw is heavy: nothing of it loads before the first drawing opens. It also needs its fonts
// next to the page (scripts/postinstall.mjs copies them), or it downloads them from esm.sh.
const DrawingCanvas = lazy(() => {
  (window as unknown as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = new URL('./excalidraw/', document.baseURI).href;
  return import('./DrawingCanvas.js');
});

const fileName = (path: string): string => path.split('/').pop() || path;

/** `data:image/svg+xml;base64,…` → its text. */
function decodeDataUrl(dataUrl: string): string {
  const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

interface DrawingTabProps {
  /** Notes-root-relative path of the `.excalidraw.svg`; may change while the tab is open (rename). */
  path: string;
  onDirtyChange: (dirty: boolean) => void;
  /** See `useRegisterSave`. */
  registerSave?: (save: (() => Promise<boolean>) | null) => void;
}

/** One drawing: Excalidraw on the left-over space, saved on its own about a second after the last stroke. */
export function DrawingTab({ path, onDirtyChange, registerSave }: DrawingTabProps): React.ReactElement {
  const { palette } = useTheme();
  const { data: active } = useActiveWorkspace();
  const saveDrawing = useSaveDrawing();
  const [loadFailed, setLoadFailed] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const exportRef = useRef<(() => Promise<DrawingFiles>) | null>(null);
  const pathRef = useRef(path);
  useEffect(() => {
    pathRef.current = path;
  });

  // Read once, by the path the tab opened with: later saves are ours, and a rename must not re-read the file
  // (that would rebuild the canvas under the pen and drop what was drawn since the last save).
  const [openedPath] = useState(path);
  const source = useQuery({
    queryKey: ['drawing-source', active?.id ?? 'home', openedPath.split('/').slice(0, -1).join('/'), fileName(openedPath)] as const,
    queryFn: async () =>
      decodeDataUrl((await callIpc<{ dataUrl: string }>('notes.readAsset', { notePath: openedPath, src: fileName(openedPath) })).dataUrl),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });

  const autosave = useAutosave({
    save: async () => {
      const exportFiles = exportRef.current;
      if (exportFiles === null) return;
      const { svg, png } = await exportFiles();
      await saveDrawing.mutateAsync({ path: pathRef.current, svg, png });
    },
    onDirtyChange,
    onError: (err) => {
      const failure = describeFailure(err, `Não foi possível salvar ${fileName(pathRef.current)}`);
      setToast({
        variant: 'error',
        message: failure.message,
        details: failure.details,
        action: { label: 'Tentar de novo', onClick: () => void autosave.flush() },
      });
    },
  });
  const { markDirty } = autosave;

  useRegisterSave(registerSave, () => (loadFailed ? Promise.resolve(true) : autosave.flush()));

  const handleChange = useCallback(
    (exportFiles: () => Promise<DrawingFiles>) => {
      exportRef.current = exportFiles;
      markDirty();
    },
    [markDirty],
  );

  let body: React.ReactNode;
  if (source.isError || loadFailed) {
    body = (
      <Box sx={{ p: 2 }}>
        <EmptyState
          glyph={FileX}
          title="Não foi possível abrir o desenho"
          description="O arquivo não tem uma cena do Excalidraw legível. Ele não foi alterado."
          testId="drawing-load-error"
        />
      </Box>
    );
  } else if (source.data === undefined) {
    body = <Box data-testid="drawing-loading" />;
  } else {
    body = (
      <Suspense fallback={<Box data-testid="drawing-loading" />}>
        <DrawingCanvas
          svg={source.data}
          theme={palette.mode === 'dark' ? 'dark' : 'light'}
          onChange={handleChange}
          onLoadError={() => setLoadFailed(true)}
        />
      </Suspense>
    );
  }

  return (
    <Box data-testid="drawing-tab" sx={{ height: '100%', minHeight: 0 }}>
      {body}
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </Box>
  );
}
