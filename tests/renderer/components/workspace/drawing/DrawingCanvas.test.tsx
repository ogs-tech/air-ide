import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';

type ChangeFn = (elements: unknown[], appState: Record<string, unknown>, files: unknown) => void;
let emit: ChangeFn = () => undefined;
let renderedProps: Record<string, unknown> = {};

const loadFromBlob = vi.fn();
const exportToSvg = vi.fn();
const exportToBlob = vi.fn();

vi.mock('@excalidraw/excalidraw/index.css', () => ({}));
vi.mock('@excalidraw/excalidraw', () => {
  const MainMenu = ({ children }: { children?: ReactNode }) => <div data-testid="main-menu">{children}</div>;
  MainMenu.DefaultItems = { ClearCanvas: () => <i data-testid="item-clear" />, ChangeCanvasBackground: () => <i data-testid="item-bg" /> };
  return {
    Excalidraw: (props: Record<string, unknown> & { onChange: ChangeFn; children?: ReactNode }) => {
      emit = props.onChange;
      renderedProps = props;
      return <div data-testid="excalidraw">{props.children}</div>;
    },
    MainMenu,
    loadFromBlob: (...args: unknown[]) => loadFromBlob(...args),
    exportToSvg: (...args: unknown[]) => exportToSvg(...args),
    exportToBlob: (...args: unknown[]) => exportToBlob(...args),
    hashElementsVersion: (elements: Array<{ version: number }>) => elements.reduce((n, e) => n + e.version, 0),
    getNonDeletedElements: (elements: Array<{ isDeleted?: boolean }>) => elements.filter((e) => !e.isDeleted),
  };
});

import DrawingCanvas from '../../../../../src/renderer/components/workspace/drawing/DrawingCanvas.js';

const el = (version: number, isDeleted = false) => ({ id: `e${version}`, version, isDeleted });

beforeEach(() => {
  loadFromBlob.mockReset().mockResolvedValue({ elements: [el(1)], appState: { viewBackgroundColor: '#fff' }, files: {} });
  exportToSvg.mockReset().mockResolvedValue(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
  exportToBlob.mockReset().mockResolvedValue(new Blob([new Uint8Array([137, 80])], { type: 'image/png' }));
  renderedProps = {};
});

const mount = (overrides: Partial<{ onChange: () => void; onLoadError: () => void }> = {}) => {
  const onChange = vi.fn();
  const onLoadError = vi.fn();
  render(<DrawingCanvas svg="<svg/>" theme="light" onChange={overrides.onChange ?? onChange} onLoadError={overrides.onLoadError ?? onLoadError} />);
  return { onChange, onLoadError };
};

describe('DrawingCanvas', () => {
  it('treats the first change as the baseline and reports only real edits afterwards', async () => {
    const { onChange } = mount();
    await waitFor(() => expect(renderedProps['onChange']).toBeDefined());
    act(() => emit([el(1)], { viewBackgroundColor: '#fff', zoom: 1 }, {}));
    expect(onChange).not.toHaveBeenCalled();
    act(() => emit([el(1)], { viewBackgroundColor: '#fff', zoom: 2 }, {})); // zoom/selection only
    expect(onChange).not.toHaveBeenCalled();
    act(() => emit([el(2)], { viewBackgroundColor: '#fff' }, {}));
    expect(onChange).toHaveBeenCalledTimes(1);
    act(() => emit([el(2)], { viewBackgroundColor: '#000' }, {}));
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('exports an SVG with the scene embedded and a PNG, from the same non-deleted elements and files', async () => {
    const { onChange } = mount();
    await waitFor(() => expect(renderedProps['onChange']).toBeDefined());
    const files = { f1: { id: 'f1' } };
    act(() => emit([el(1)], { viewBackgroundColor: '#fff' }, files));
    act(() => emit([el(2), el(3, true)], { viewBackgroundColor: '#fff' }, files));
    const exportFiles = onChange.mock.calls[0]![0] as () => Promise<{ svg: string; png: Uint8Array }>;
    const out = await exportFiles();
    expect(out.svg).toContain('<svg');
    expect(Array.from(out.png)).toEqual([137, 80]);
    const svgArgs = exportToSvg.mock.calls[0]![0];
    const pngArgs = exportToBlob.mock.calls[0]![0];
    expect(svgArgs.appState).toMatchObject({ exportEmbedScene: true, exportBackground: true, exportWithDarkMode: false });
    expect(pngArgs).toMatchObject({ mimeType: 'image/png' });
    expect(pngArgs.appState).toMatchObject({ exportBackground: true, exportWithDarkMode: false });
    expect(svgArgs.elements).toEqual([el(2)]);
    expect(pngArgs.elements).toEqual([el(2)]);
    expect(svgArgs.files).toBe(files);
    expect(pngArgs.files).toBe(files);
  });

  it('asks for the file loaded through loadFromBlob, and offers only the clear and background menu items', async () => {
    mount();
    await waitFor(() => expect(renderedProps['onChange']).toBeDefined());
    expect(loadFromBlob).toHaveBeenCalledWith(expect.any(Blob), null, null);
    expect(renderedProps['langCode']).toBe('pt-BR');
    expect(renderedProps['theme']).toBe('light');
    expect(renderedProps['UIOptions']).toMatchObject({
      canvasActions: { export: false, loadScene: false, saveAsImage: false, saveToActiveFile: false, toggleTheme: false },
    });
  });

  it('reports a load failure and never renders Excalidraw', async () => {
    loadFromBlob.mockRejectedValue(new Error('no scene'));
    const { onLoadError } = mount();
    await waitFor(() => expect(onLoadError).toHaveBeenCalled());
    expect(renderedProps['onChange']).toBeUndefined();
  });
});
