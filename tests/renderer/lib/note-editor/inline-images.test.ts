import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import * as ipc from '../../../../src/renderer/lib/ipc.js';
import { markDeletePending } from '../../../../src/renderer/lib/pending-delete-store.js';
import { drawingKey } from '../../../../src/renderer/components/workspace/workbench-tab.js';
import { inlineImages } from '../../../../src/renderer/lib/note-editor/inline-images.js';

const views: EditorView[] = [];
let client: QueryClient;

function mount(doc: string, notePath = 'a.md') {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const parent = document.body.appendChild(document.createElement('div'));
  const view = new EditorView({
    parent,
    state: EditorState.create({ doc, extensions: [inlineImages({ client, scopeId: null, notePath })] }),
  });
  views.push(view);
  return view;
}

afterEach(() => {
  views.splice(0).forEach((v) => {
    v.destroy();
    v.dom.parentElement?.remove();
  });
  vi.restoreAllMocks();
});

const img = (v: EditorView) => v.dom.querySelector<HTMLImageElement>('[data-testid="note-image"]');
const missing = (v: EditorView) => v.dom.querySelector('[data-testid="note-image-missing"]');

describe('inlineImages', () => {
  it('draws the image under its link and leaves the text alone', async () => {
    vi.spyOn(ipc, 'callIpc').mockResolvedValue({ dataUrl: 'data:image/png;base64,AA==' });
    const view = mount('![](_assets/a.png)');
    await waitFor(() => expect(img(view)?.getAttribute('src')).toBe('data:image/png;base64,AA=='));
    expect(view.state.doc.toString()).toBe('![](_assets/a.png)');
    expect(ipc.callIpc).toHaveBeenCalledWith('notes.readAsset', { notePath: 'a.md', src: '_assets/a.png' });
  });

  it('uses a remote src as is, with no IPC call', async () => {
    const spy = vi.spyOn(ipc, 'callIpc');
    const view = mount('![](https://x.dev/a.png)');
    await waitFor(() => expect(img(view)?.getAttribute('src')).toBe('https://x.dev/a.png'));
    expect(spy).not.toHaveBeenCalled();
  });

  it('shows the placeholder when the read is rejected', async () => {
    vi.spyOn(ipc, 'callIpc').mockRejectedValue(new Error('nope'));
    const view = mount('![](gone.png)');
    await waitFor(() => expect(missing(view)?.textContent).toBe('Imagem não encontrada'));
  });

  it('shows the placeholder when the src leaves the notes root', async () => {
    const spy = vi.spyOn(ipc, 'callIpc');
    const view = mount('![](../x.png)');
    await waitFor(() => expect(missing(view)?.textContent).toBe('Imagem não encontrada'));
    expect(spy).not.toHaveBeenCalled();
  });

  it('shows the placeholder when the <img> fails to load', async () => {
    const view = mount('![](https://x.dev/a.png)');
    await waitFor(() => expect(img(view)).not.toBeNull());
    img(view)!.dispatchEvent(new Event('error'));
    await waitFor(() => expect(missing(view)?.textContent).toBe('Imagem não encontrada'));
  });

  it('keeps the same <img> node while typing on another line', async () => {
    const view = mount('![](https://x.dev/a.png)\nhello');
    await waitFor(() => expect(img(view)).not.toBeNull());
    const before = img(view);
    view.dispatch({ changes: { from: view.state.doc.length, insert: '!' } });
    expect(img(view)).toBe(before);
  });

  it('updates the image when its query is invalidated with a new answer', async () => {
    const read = vi.spyOn(ipc, 'callIpc').mockResolvedValue({ dataUrl: 'data:image/png;base64,AA==' });
    const view = mount('![](_assets/a.png)');
    await waitFor(() => expect(img(view)?.getAttribute('src')).toBe('data:image/png;base64,AA=='));
    read.mockResolvedValue({ dataUrl: 'data:image/png;base64,BB==' });
    await client.invalidateQueries({ queryKey: ['note-asset'] });
    await waitFor(() => expect(img(view)?.getAttribute('src')).toBe('data:image/png;base64,BB=='));
  });

  it('stops observing the query once the view is destroyed', async () => {
    vi.spyOn(ipc, 'callIpc').mockResolvedValue({ dataUrl: 'data:image/png;base64,AA==' });
    const view = mount('![](_assets/a.png)');
    await waitFor(() => expect(img(view)).not.toBeNull());
    const query = client.getQueryCache().find({ queryKey: ['note-asset'], exact: false })!;
    expect(query.getObserversCount()).toBe(1);
    view.destroy();
    expect(query.getObserversCount()).toBe(0);
  });
  describe('a drawing waiting for Desfazer', () => {
    afterEach(() => {
      act(() => markDeletePending([drawingKey('a-1.excalidraw.svg'), 'drawing:daily/'], false));
    });

    it('shows the placeholder meanwhile, and the image again when the delete is undone', async () => {
      vi.spyOn(ipc, 'callIpc').mockResolvedValue({ dataUrl: 'data:image/svg+xml;base64,AA==' });
      const view = mount('![](a-1.excalidraw.svg)');
      await waitFor(() => expect(img(view)).not.toBeNull());
      act(() => markDeletePending([drawingKey('a-1.excalidraw.svg')], true));
      await waitFor(() => expect(missing(view)?.textContent).toBe('Imagem não encontrada'));
      act(() => markDeletePending([drawingKey('a-1.excalidraw.svg')], false));
      await waitFor(() => expect(img(view)?.getAttribute('src')).toBe('data:image/svg+xml;base64,AA=='));
    });

    it('a pending folder covers the drawings inside it', async () => {
      vi.spyOn(ipc, 'callIpc').mockResolvedValue({ dataUrl: 'data:image/svg+xml;base64,AA==' });
      const view = mount('![](a-1.excalidraw.svg)', 'daily/a.md');
      await waitFor(() => expect(img(view)).not.toBeNull());
      act(() => markDeletePending(['drawing:daily/'], true));
      await waitFor(() => expect(missing(view)).not.toBeNull());
    });
  });
});
