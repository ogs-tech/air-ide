import '@excalidraw/excalidraw/index.css';
import { useEffect, useRef, useState } from 'react';
import {
  Excalidraw,
  MainMenu,
  exportToBlob,
  exportToSvg,
  getNonDeletedElements,
  hashElementsVersion,
  loadFromBlob,
} from '@excalidraw/excalidraw';
import type { ExcalidrawInitialDataState } from '@excalidraw/excalidraw/types';
import { Box } from '@mui/material';

export interface DrawingFiles {
  /** The drawing as an SVG with its scene embedded — the source of truth. */
  svg: string;
  /** The same drawing as a PNG, for whoever cannot read SVG. */
  png: Uint8Array;
}

interface DrawingCanvasProps {
  /** The saved file's text; read once, when the canvas mounts. */
  svg: string;
  theme: 'light' | 'dark';
  /** A real edit happened; call `exportFiles` to get the drawing as it is *then*. */
  onChange: (exportFiles: () => Promise<DrawingFiles>) => void;
  /** The file holds no scene Excalidraw can restore. */
  onLoadError: () => void;
}

type Scene = Parameters<NonNullable<React.ComponentProps<typeof Excalidraw>['onChange']>>;

// Only this file imports the library, and only `import()` reaches this file (see DrawingTab).
export default function DrawingCanvas({ svg, theme, onChange, onLoadError }: DrawingCanvasProps): React.ReactElement | null {
  const [initialData, setInitialData] = useState<ExcalidrawInitialDataState | null>(null);
  const latest = useRef<Scene | null>(null);
  const baseline = useRef<string | null>(null);
  const notifyLoadError = useRef(onLoadError);
  useEffect(() => {
    notifyLoadError.current = onLoadError;
  });

  useEffect(() => {
    let cancelled = false;
    loadFromBlob(new Blob([svg], { type: 'image/svg+xml' }), null, null).then(
      (data) => {
        if (cancelled) return;
        setInitialData({
          elements: data.elements,
          appState: { viewBackgroundColor: data.appState.viewBackgroundColor },
          files: data.files,
          scrollToContent: true,
        });
      },
      () => {
        if (!cancelled) notifyLoadError.current();
      },
    );
    return () => {
      cancelled = true;
    };
  }, [svg]);

  if (initialData === null) return null;

  const exportFiles = async (): Promise<DrawingFiles> => {
    const [elements, appState, files] = latest.current ?? [[], {}, {}];
    const visible = getNonDeletedElements(elements);
    const base = { exportBackground: true, exportWithDarkMode: false, viewBackgroundColor: appState.viewBackgroundColor };
    const svgElement = await exportToSvg({ elements: visible, appState: { ...base, exportEmbedScene: true }, files });
    const blob = await exportToBlob({ elements: visible, appState: base, files, mimeType: 'image/png' });
    return { svg: new XMLSerializer().serializeToString(svgElement), png: new Uint8Array(await blob.arrayBuffer()) };
  };

  const handleChange = (...scene: Scene): void => {
    latest.current = scene;
    // Excalidraw reports once after loading, and again for zoom, scroll and selection:
    // only the first (the baseline) and changes to what is drawn are not edits.
    const signature = `${hashElementsVersion(scene[0])}:${scene[1].viewBackgroundColor}`;
    if (baseline.current === null) {
      baseline.current = signature;
      return;
    }
    if (signature === baseline.current) return;
    baseline.current = signature;
    onChange(exportFiles);
  };

  return (
    <Box sx={{ height: '100%', '& .sidebar-trigger': { display: 'none' } }}>
      <Excalidraw
        initialData={initialData}
        onChange={handleChange}
        langCode="pt-BR"
        theme={theme}
        UIOptions={{
          canvasActions: { export: false, loadScene: false, saveAsImage: false, saveToActiveFile: false, toggleTheme: false },
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
      </Excalidraw>
    </Box>
  );
}
