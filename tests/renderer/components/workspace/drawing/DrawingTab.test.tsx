import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useEffect, type ReactNode } from 'react';
import { mockApi, ok, fail, renderWithQuery, type CallSpy } from '../../../test-utils.js';

type CanvasProps = {
  svg: string;
  theme: string;
  onChange: (exportFiles: () => Promise<{ svg: string; png: Uint8Array }>) => void;
  onLoadError: () => void;
};
let canvas: CanvasProps | null = null;
let canvasMounts = 0;

vi.mock('../../../../../src/renderer/components/workspace/drawing/DrawingCanvas.js', () => ({
  default: (props: CanvasProps): ReactNode => {
    canvas = props;
    useEffect(() => {
      canvasMounts += 1;
    }, []);
    return <div data-testid="canvas" data-svg={props.svg} />;
  },
}));

import { DrawingTab } from '../../../../../src/renderer/components/workspace/drawing/DrawingTab.js';

let call: CallSpy;
const toDataUrl = (text: string) => `data:image/svg+xml;base64,${btoa(String.fromCharCode(...new TextEncoder().encode(text)))}`;
const files = { svg: '<svg>new</svg>', png: new Uint8Array([1]) };

beforeEach(() => {
  canvas = null;
  canvasMounts = 0;
  call = mockApi();
  call.mockImplementation(async (method: string) => {
    if (method === 'workspace.getActive') return ok(null);
    if (method === 'notes.readAsset') return ok({ dataUrl: toDataUrl('<svg>café</svg>') });
    return ok(undefined);
  });
});
afterEach(() => vi.useRealTimers());

const saves = () => call.mock.calls.filter(([method]) => method === 'notes.saveDrawing');

describe('DrawingTab', () => {
  it('keeps the same canvas mounted when the drawing is renamed under it', async () => {
    const { rerender } = renderWithQuery(<DrawingTab path="a.excalidraw.svg" onDirtyChange={vi.fn()} />);
    await screen.findByTestId('canvas');
    rerender(<DrawingTab path="b.excalidraw.svg" onDirtyChange={vi.fn()} />);
    await act(async () => {});
    expect(screen.getByTestId('canvas')).toBeInTheDocument();
    expect(canvasMounts).toBe(1);
    expect(call.mock.calls.filter(([m]) => m === 'notes.readAsset')).toHaveLength(1);
  });

  it('reads the drawing from the notes root and hands the decoded SVG to the canvas', async () => {
    renderWithQuery(<DrawingTab path="daily/a.excalidraw.svg" onDirtyChange={vi.fn()} />);
    await screen.findByTestId('canvas');
    expect(screen.getByTestId('canvas')).toHaveAttribute('data-svg', '<svg>café</svg>');
    expect(call).toHaveBeenCalledWith('notes.readAsset', { notePath: 'daily/a.excalidraw.svg', src: 'a.excalidraw.svg' });
  });

  it('shows an empty state and never saves when the file cannot be read', async () => {
    call.mockImplementation(async (method: string) =>
      method === 'notes.readAsset' ? fail('not_found', 'sumiu') : ok(null),
    );
    renderWithQuery(<DrawingTab path="a.excalidraw.svg" onDirtyChange={vi.fn()} />);
    expect(await screen.findByText('Não foi possível abrir o desenho')).toBeInTheDocument();
    expect(saves()).toHaveLength(0);
  });

  it('shows the same empty state when the canvas cannot restore the scene', async () => {
    renderWithQuery(<DrawingTab path="a.excalidraw.svg" onDirtyChange={vi.fn()} />);
    await screen.findByTestId('canvas');
    act(() => canvas!.onLoadError());
    expect(await screen.findByText('Não foi possível abrir o desenho')).toBeInTheDocument();
    expect(saves()).toHaveLength(0);
  });

  it('saves SVG and PNG after the autosave delay', async () => {
    const onDirtyChange = vi.fn();
    renderWithQuery(<DrawingTab path="a.excalidraw.svg" onDirtyChange={onDirtyChange} />);
    await screen.findByTestId('canvas');
    act(() => canvas!.onChange(async () => files));
    await waitFor(() => expect(onDirtyChange).toHaveBeenCalledWith(true));
    await waitFor(() => expect(saves()).toHaveLength(1), { timeout: 3000 });
    expect(saves()[0]![1]).toEqual({ path: 'a.excalidraw.svg', svg: files.svg, png: files.png });
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(false));
  });

  it('saves to the new path when the drawing was renamed before the autosave fired', async () => {
    const { rerender } = renderWithQuery(<DrawingTab path="old/a.excalidraw.svg" onDirtyChange={vi.fn()} />);
    await screen.findByTestId('canvas');
    act(() => canvas!.onChange(async () => files));
    rerender(<DrawingTab path="new/a.excalidraw.svg" onDirtyChange={vi.fn()} />);
    await waitFor(() => expect(saves()).toHaveLength(1), { timeout: 3000 });
    expect(saves()[0]![1]).toMatchObject({ path: 'new/a.excalidraw.svg' });
  });

  it('shows a failed save with Tentar de novo, which saves again', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'notes.readAsset') return ok({ dataUrl: toDataUrl('<svg/>') });
      if (method === 'notes.saveDrawing') return fail('internal', 'disco cheio');
      return ok(null);
    });
    renderWithQuery(<DrawingTab path="d/a.excalidraw.svg" onDirtyChange={vi.fn()} />);
    await screen.findByTestId('canvas');
    act(() => canvas!.onChange(async () => files));
    expect(await screen.findByText(/Não foi possível salvar a\.excalidraw\.svg/, {}, { timeout: 3000 })).toBeInTheDocument();
    const before = saves().length;
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(saves().length).toBeGreaterThan(before));
  });

  it('registers a save that flushes the pending change', async () => {
    let registered: (() => Promise<boolean>) | null = null;
    renderWithQuery(
      <DrawingTab path="a.excalidraw.svg" onDirtyChange={vi.fn()} registerSave={(save) => { registered = save; }} />,
    );
    await screen.findByTestId('canvas');
    act(() => canvas!.onChange(async () => files));
    await act(async () => {
      await expect(registered!()).resolves.toBe(true);
    });
    expect(saves()).toHaveLength(1);
  });
});
