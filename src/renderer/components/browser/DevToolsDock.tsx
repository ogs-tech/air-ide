import { useRef } from 'react';
import { Box } from '@mui/material';
import { clampDevToolsWidth } from '../../lib/devtools-width-store.js';

interface DevToolsDockProps {
  width: number;
  /** Live width while dragging (already clamped). */
  onResize: (px: number) => void;
  /** Drag finished — persist. */
  onCommit: (px: number) => void;
  /** Width of the row the dock sits in, for the clamp. */
  getContainerWidth: () => number;
  regionRef: React.Ref<HTMLDivElement>;
}

/**
 * The right dock: a drag divider and an empty region whose rect is reported to main, which positions the real
 * DevTools `WebContentsView` over it (like the page region).
 */
export function DevToolsDock({ width, onResize, onCommit, getContainerWidth, regionRef }: DevToolsDockProps): React.ReactElement {
  const drag = useRef<{ startX: number; startWidth: number; last: number } | null>(null);

  const start = (e: React.MouseEvent): void => {
    e.preventDefault();
    drag.current = { startX: e.clientX, startWidth: width, last: width };
    const move = (ev: MouseEvent): void => {
      const d = drag.current;
      if (!d) return;
      d.last = clampDevToolsWidth(d.startWidth + (d.startX - ev.clientX), getContainerWidth());
      onResize(d.last);
    };
    const end = (): void => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', end);
      const d = drag.current;
      drag.current = null;
      if (d) onCommit(d.last);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
  };

  return (
    <>
      <Box
        data-testid="browser-devtools-divider"
        role="separator"
        aria-orientation="vertical"
        aria-label="Redimensionar DevTools"
        onMouseDown={start}
        sx={{ width: 10, flexShrink: 0, cursor: 'col-resize', borderLeft: 1, borderRight: 1, borderColor: 'divider', bgcolor: 'action.hover', '&:hover': { bgcolor: 'action.selected' } }}
      />
      <Box ref={regionRef} data-testid="browser-devtools-region" sx={{ width, flexShrink: 0, minHeight: 0 }} style={{ width }} />
    </>
  );
}
